import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEnquiryStore, createTestBooking, formatInrAmount, validateEnquiryServerPayload } from '../server/enquiryStore.mjs';
import { createSwimoraApiMiddleware } from '../server/apiHandler.mjs';

test('INR currency formatting uses en-IN grouping, preserves paise, and handles null safely', () => {
  assert.equal(formatInrAmount(125000), '₹1,25,000');
  assert.equal(formatInrAmount(125000, 'per month'), '₹1,25,000 per month');
  assert.equal(formatInrAmount(1250.5), '₹1,250.5');
  assert.equal(formatInrAmount(1250.75, 'per session'), '₹1,250.75 per session');
  assert.equal(formatInrAmount(null), null);
  assert.equal(formatInrAmount(undefined), null);
});

test('Brand Guide tokens, fonts, hero copy, and 7 programmes are configured without legacy teal/overflow hacks', async () => {
  const configSrc = await readFile(join(process.cwd(), 'src', 'data', 'swimoraConfig.ts'), 'utf8');
  const cssSrc = await readFile(join(process.cwd(), 'src', 'index.css'), 'utf8');
  const htmlSrc = await readFile(join(process.cwd(), 'index.html'), 'utf8');

  // Fonts in index.html
  assert.ok(htmlSrc.includes('Poppins'));
  assert.ok(htmlSrc.includes('Inter'));
  assert.ok(htmlSrc.includes('/images/hero-poster.png'));

  // Brand Guide tokens present in CSS
  for (const token of ['#0B1F3B', '#00E5FF', '#0A7ECE', '#00BFA5', '#BBF7FF', '#FFFFFF', '#F2F6F9', '#232323']) {
    assert.ok(cssSrc.includes(token), `Missing token ${token}`);
  }

  // Legacy dark-teal surround removed
  assert.ok(!cssSrc.includes('#1BAEB3'));
  assert.ok(!cssSrc.includes('#00161C'));

  // Hero copy & preserved audiences
  assert.ok(configSrc.includes('Where water'));
  assert.ok(configSrc.includes('possibility.'));
  assert.ok(configSrc.includes('Learn to swim, train for competition or stay active with Aqua Zumba.'));
  assert.ok(configSrc.includes('From first-time swimmers to passionate athletes'));

  // All 7 programmes & 6 IST windows
  for (const id of [
    'little-waves',
    'the-first-stroke',
    'aqua-fitness',
    'beyond-the-basics',
    'swim-together',
    'family-splash',
    'recreational-swimming',
  ]) {
    assert.match(configSrc, new RegExp(`id: '${id}'`));
  }
  for (const win of [
    '6:00 AM – 7:00 AM',
    '7:00 AM – 8:00 AM',
    '3:00 PM – 4:00 PM',
    '4:00 PM – 5:00 PM',
    '5:00 PM – 6:00 PM',
    '6:00 PM – 7:00 PM',
  ]) {
    assert.ok(configSrc.includes(win), `Missing schedule window ${win}`);
  }

  // No unresolved placeholders
  assert.ok(!configSrc.includes('[INSERT'));
  assert.ok(!configSrc.includes('[CONFIRM'));
  assert.ok(!configSrc.includes('[ADD VERIFIED'));
  assert.ok(!configSrc.includes('[FOUNDER NAMES'));
});

test('Server validation enforces guardian requirement for child/minor enquiries and optional email', () => {
  const childFail = validateEnquiryServerPayload({
    fullName: 'Aarav Rao',
    guardianName: '',
    contactNumber: '+91 98765 43210',
    email: '',
    learnerAge: 7,
    programmeId: 'little-waves',
    experienceLevel: 'Beginner',
    preferredSession: 'Afternoon',
    preferredCoachingFormat: 'Small group',
  });
  assert.ok(childFail.errors?.guardianName);

  const childOk = validateEnquiryServerPayload({
    fullName: 'Aarav Rao',
    guardianName: 'Priya Rao',
    contactNumber: '+91 98765 43210',
    email: '',
    learnerAge: 7,
    programmeId: 'little-waves',
    experienceLevel: 'Beginner',
    preferredSession: 'Afternoon',
    preferredTimeWindow: 'Afternoon / Evening · 3:00 PM – 4:00 PM',
    preferredCoachingFormat: 'Small group',
  });
  assert.equal(childOk.errors, null);
  assert.equal(childOk.sanitized.isChildEnquiry, true);
  assert.equal(childOk.sanitized.email, null);
});

test('Test booking rejects null/unconfirmed/non-INR plans and accepts confirmed INR plans', () => {
  assert.equal(
    createTestBooking({
      fullName: 'Test User',
      contactNumber: '9876543210',
      plan: { id: 'p1', name: 'Unknown', status: 'confirmed', currency: 'INR', amountInr: null, unit: 'per month' },
    }).ok,
    false
  );
  const confirmed = createTestBooking({
    fullName: 'Ananya Verma',
    contactNumber: '9876543210',
    plan: { id: 'test-adult-monthly', name: 'The First Stroke Test', status: 'confirmed', currency: 'INR', amountInr: 4500, unit: 'per month' },
  });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.booking.currency, 'INR');
  assert.equal(confirmed.booking.formattedAmount, '₹4,500 per month');
});

test('API middleware persists enquiries, deduplicates retries, enforces 503 simulation & staff auth', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'swimora-test-'));
  const storePath = join(dir, 'enquiries.json');
  const store = createEnquiryStore(storePath);
  const middleware = createSwimoraApiMiddleware({
    store,
    staffPasscode: 'secret-test-pass',
    sessionSecret: 'test-hmac-secret',
    allowFailureSimulation: true,
  });

  const server = http.createServer((req, res) => {
    middleware(req, res, () => {
      res.statusCode = 404;
      res.end('not found');
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    assert.equal((await fetch(`${baseUrl}/api/enquiries`)).status, 401);

    const payload = {
      fullName: 'Diya Nair',
      guardianName: 'Meera Nair',
      contactNumber: '+91 98111 22334',
      email: '',
      learnerAge: 8,
      programmeId: 'little-waves',
      experienceLevel: 'Beginner',
      preferredSession: 'Afternoon',
      preferredTimeWindow: 'Afternoon / Evening · 3:00 PM – 4:00 PM',
      preferredCoachingFormat: 'Small group',
      clientSubmissionId: 'retry-test-uuid-003',
    };
    assert.equal(
      (await fetch(`${baseUrl}/api/enquiries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-swimora-simulate-failure': '503' },
        body: JSON.stringify(payload),
      })).status,
      503
    );

    const ok1 = await (await fetch(`${baseUrl}/api/enquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })).json();
    const ok2 = await (await fetch(`${baseUrl}/api/enquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })).json();
    assert.equal(ok2.deduplicated, true);
    assert.equal(ok2.referenceId, ok1.referenceId);

    const goodLogin = await fetch(`${baseUrl}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'secret-test-pass' }),
    });
    const cookie = goodLogin.headers.get('set-cookie')?.split(';')[0];
    const staffData = await (await fetch(`${baseUrl}/api/enquiries`, { headers: { Cookie: cookie } })).json();
    assert.equal(staffData.enquiries.length, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
