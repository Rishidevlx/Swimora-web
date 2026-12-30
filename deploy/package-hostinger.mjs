import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = process.cwd();
const OUT_ROOT = resolve(ROOT, 'dist-hostinger');
const STAGE_DIR = join(OUT_ROOT, 'stage');
const ZIP_PATH = join(OUT_ROOT, 'swimora-hostinger-deploy.zip');

const CONFIDENTIAL_RE = /SWM\/2026\/001|Swimora-Quotation|LykSpire|37,000|40,000|14,800|11,100|2,546|4,013/;

function scanDirForLeaks(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      scanDirForLeaks(full);
    } else if (/\.(html|js|mjs|css|json|svg|md|txt)$/i.test(entry)) {
      // Allow the server's outbound AI guardrail blocklist regex itself (never shipped to clients)
      if (full.endsWith(join('server', 'services', 'aiService.mjs'))) continue;
      const content = readFileSync(full, 'utf8');
      if (CONFIDENTIAL_RE.test(content)) {
        throw new Error(`Confidential text check failed in ${full}`);
      }
    }
  }
}

console.log('[1/4] Building production frontend (tsc -b && vite build)...');
execSync('npm run build', { stdio: 'inherit', cwd: ROOT });

console.log('[2/4] Staging clean Hostinger deployment bundle...');
rmSync(STAGE_DIR, { recursive: true, force: true });
mkdirSync(STAGE_DIR, { recursive: true });

for (const item of [
  'package.json',
  'package-lock.json',
  'ecosystem.config.cjs',
  'Dockerfile',
  '.dockerignore',
  'docker-compose.yml',
  '.env.example',
  'dist',
  'server',
]) {
  const src = join(ROOT, item);
  if (!existsSync(src)) {
    throw new Error(`Required deployment item missing: ${item}`);
  }
  cpSync(src, join(STAGE_DIR, item), { recursive: true });
}

if (existsSync(join(ROOT, 'deploy', 'nginx.swimora.conf'))) {
  mkdirSync(join(STAGE_DIR, 'deploy'), { recursive: true });
  cpSync(join(ROOT, 'deploy', 'nginx.swimora.conf'), join(STAGE_DIR, 'deploy', 'nginx.swimora.conf'));
}

if (existsSync(join(ROOT, 'docs', 'HOSTINGER_DEPLOY.md'))) {
  mkdirSync(join(STAGE_DIR, 'docs'), { recursive: true });
  cpSync(join(ROOT, 'docs', 'HOSTINGER_DEPLOY.md'), join(STAGE_DIR, 'docs', 'HOSTINGER_DEPLOY.md'));
}

console.log('[3/4] Running confidentiality scan on staged bundle...');
scanDirForLeaks(join(STAGE_DIR, 'dist'));
scanDirForLeaks(join(STAGE_DIR, 'server'));

console.log('[4/4] Creating zip archive...');
rmSync(ZIP_PATH, { force: true });
if (process.platform === 'win32') {
  execSync(
    `powershell -NoProfile -Command "Compress-Archive -Path '${STAGE_DIR}\\*' -DestinationPath '${ZIP_PATH}' -Force"`,
    { stdio: 'inherit' }
  );
} else {
  execSync(`zip -r "${ZIP_PATH}" .`, { stdio: 'inherit', cwd: STAGE_DIR });
}

const sizeMb = (statSync(ZIP_PATH).size / (1024 * 1024)).toFixed(2);
console.log(`DONE: ${ZIP_PATH} (${sizeMb} MB)`);
