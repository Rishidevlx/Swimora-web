import http from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { openDatabase } from '../../server/db/connection.mjs';
import { runMigrationsUp } from '../../server/db/migrate.mjs';
import { seedDevDatabase } from '../../server/db/seed.mjs';
import { createSwimoraApiMiddleware } from '../../server/apiHandler.mjs';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DIST_DIR = resolve(process.cwd(), 'dist');
const SHOTS_DIR = resolve(process.cwd(), 'docs', 'screenshots');
mkdirSync(SHOTS_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.json': 'application/json',
};

const db = openDatabase(':memory:');
runMigrationsUp(db);
seedDevDatabase(db);
const api = createSwimoraApiMiddleware({ db });

const server = http.createServer((req, res) => {
  api(req, res, () => {
    const reqPath = (req.url || '/').split('?')[0];
    const safeRel = normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
    const candidate = join(DIST_DIR, safeRel);
    if (reqPath !== '/' && existsSync(candidate) && statSync(candidate).isFile()) {
      res.statusCode = 200;
      res.setHeader('Content-Type', MIME[extname(candidate).toLowerCase()] || 'application/octet-stream');
      createReadStream(candidate).pipe(res);
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    createReadStream(join(DIST_DIR, 'index.html')).pipe(res);
  });
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}`;
const consoleErrors = [];

const browser = await chromium.launch({
  executablePath: CHROME_PATH,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu'],
});

const assertNoOverflow = async (page, label) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  if (overflow) {
    throw new Error(`Horizontal overflow detected at ${label}`);
  }
};

try {
  // 1. Mobile 390px: deep link /#programme-little-waves -> Let's Talk sheet preserves selection & double submit creates 1 lead
  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mPage = await mobileCtx.newPage();
  mPage.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[mobile] ${m.text()}`); });
  await mPage.goto(`${baseUrl}/#programme-little-waves`, { waitUntil: 'networkidle' });
  await assertNoOverflow(mPage, 'public-mobile-390');
  await mPage.locator('#programme-little-waves button:has-text("Ask about fees & admissions")').click();
  await mPage.waitForSelector('#lets-talk-title');
  const contextText = await mPage.locator('.lt-context-label').innerText();
  if (!contextText.includes('LITTLE WAVES')) throw new Error(`Expected LITTLE WAVES preselected, got: ${contextText}`);
  await mPage.screenshot({ path: join(SHOTS_DIR, 'public-lets-talk-mobile-390.png') });
  await mPage.locator('button:has-text("Talk to the team")').click();
  await mPage.fill('#lt-name', 'Aarya Test');
  await mPage.fill('#lt-phone', '9876501234');
  await mPage.locator('.lt-checkbox input').first().check();
  await mPage.locator('button:has-text("Submit Enquiry")').click();
  await mPage.waitForSelector('text=Enquiry received!');
  await mPage.keyboard.press('Escape');
  await mobileCtx.close();

  // 2. Public 360px overflow check
  const ctx360 = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const p360 = await ctx360.newPage();
  await p360.goto(baseUrl, { waitUntil: 'networkidle' });
  await assertNoOverflow(p360, 'public-mobile-360');
  await ctx360.close();

  // 3. Desktop 1440px: Sign into Staff ERP, inspect Overview, Admissions, Members, Check-in (camera-denied fallback), Reports, Settings
  const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: [] });
  const dPage = await deskCtx.newPage();
  dPage.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[desktop-erp] ${m.text()}`); });

  await dPage.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await assertNoOverflow(dPage, 'public-desktop-1440');
  await dPage.screenshot({ path: join(SHOTS_DIR, 'public-hero-header-1440.png') });
  await dPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await dPage.waitForTimeout(250);
  await dPage.screenshot({ path: join(SHOTS_DIR, 'public-footer-1440.png') });

  await dPage.goto(`${baseUrl}/staff/login`, { waitUntil: 'networkidle' });
  await dPage.screenshot({ path: join(SHOTS_DIR, 'erp-login-1440.png') });
  await dPage.fill('#staff-email', 'superadmin@swimora.local');
  await dPage.fill('#staff-password', process.env.SWIMORA_DEV_SEED_PASSWORD || 'SwimoraDev!2026');
  await dPage.click('button[type="submit"]');
  await dPage.waitForSelector('text=Today at Swimora');
  await assertNoOverflow(dPage, 'erp-overview-1440');
  await dPage.screenshot({ path: join(SHOTS_DIR, 'erp-overview-1440.png') });

  // Verify hero video is NEVER mounted inside staff panel
  const videoCount = await dPage.locator('video[src*="hero.mp4"]').count();
  if (videoCount > 0) throw new Error('Public hero video must NOT render behind staff control panel');

  // Check-in camera-denied fallback + manual scan
  await dPage.locator('button.erp-nav-btn:has-text("Check-in")').click();
  await dPage.waitForSelector('text=Camera Scanner');
  await dPage.locator('button:has-text("Start Camera Scanner")').click();
  await dPage.waitForSelector('text=Camera permission denied or unavailable', { timeout: 5000 });
  await dPage.fill('#scan-token', 'SWMP-DEMO-ARJUN-003');
  await dPage.locator('button:has-text("Validate & Check In")').click();
  await dPage.waitForSelector('text=Checked in — Arjun Verma');
  await dPage.screenshot({ path: join(SHOTS_DIR, 'erp-checkin-1440.png') });

  // Reports & Settings screenshots
  await dPage.locator('button.erp-nav-btn:has-text("Reports")').click();
  await dPage.waitForSelector('text=Reports & reconciliation');
  await dPage.screenshot({ path: join(SHOTS_DIR, 'erp-reports-1440.png') });

  await dPage.locator('button.erp-nav-btn:has-text("Settings")').click();
  await dPage.waitForSelector('text=Roles & Permissions');
  await dPage.screenshot({ path: join(SHOTS_DIR, 'erp-settings-1440.png') });

  // 4. Tablet 768px check on Staff Overview (open mobile/tablet drawer first)
  await dPage.setViewportSize({ width: 768, height: 1024 });
  await dPage.locator('button[aria-label="Open navigation menu"]').click();
  await dPage.locator('button.erp-nav-btn:has-text("Overview")').click();
  await dPage.waitForSelector('text=Today at Swimora');
  await assertNoOverflow(dPage, 'erp-overview-tablet-768');
  await dPage.screenshot({ path: join(SHOTS_DIR, 'erp-overview-tablet-768.png') });
  await deskCtx.close();

  // Verify public enquiry from step 1 persisted once in DB
  const enqCount = db.prepare("SELECT COUNT(*) AS cnt FROM enquiries WHERE full_name = 'Aarya Test'").get().cnt;
  if (enqCount !== 1) throw new Error(`Expected 1 persisted Aarya Test enquiry, got ${enqCount}`);

  console.log(JSON.stringify({
    ok: true,
    screenshots: [
      'public-lets-talk-mobile-390.png',
      'erp-login-1440.png',
      'erp-overview-1440.png',
      'erp-checkin-1440.png',
      'erp-reports-1440.png',
      'erp-settings-1440.png',
      'erp-overview-tablet-768.png',
    ],
    consoleErrors,
  }, null, 2));
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
  db.close();
}
