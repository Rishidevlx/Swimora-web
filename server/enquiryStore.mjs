import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const ALLOWED_PROGRAMME_IDS = new Set([
  'little-waves',
  'the-first-stroke',
  'beyond-the-basics',
  'aqua-zumba',
  'aquatic-fitness',
  'swim-together',
  'family-splash',
  'recreational-swimming',
  'not-sure',
]);

export const ALLOWED_EXPERIENCE = new Set([
  'Beginner',
  'Some experience',
  'Confident swimmer',
  'Advanced',
]);

export const ALLOWED_SESSIONS = new Set(['Morning', 'Afternoon', 'Evening', 'Flexible']);

export const ALLOWED_COACHING = new Set(['Individual', 'Small group', 'Group', 'Need guidance']);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const INR_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatInrAmount(amountInr, unit) {
  if (typeof amountInr !== 'number' || !Number.isFinite(amountInr)) return null;
  const base = INR_FORMATTER.format(amountInr);
  return unit ? `${base} ${unit}` : base;
}

export function requiresGuardian(programmeId, learnerAge, isChildEnquiry) {
  if (isChildEnquiry) return true;
  if (programmeId === 'little-waves') return true;
  const parsed = Number(learnerAge);
  return Number.isFinite(parsed) && parsed > 0 && parsed < 18;
}

export function validateEnquiryServerPayload(body) {
  const errors = {};
  if (!body || typeof body !== 'object') {
    return { errors: { form: 'Invalid request body.' }, sanitized: null };
  }

  const fullName = String(body.fullName ?? '').trim();
  if (fullName.length < 2 || fullName.length > 120) {
    errors.fullName = 'Please enter a full name between 2 and 120 characters.';
  }

  const ageRaw = String(body.learnerAge ?? '').trim();
  const learnerAge = Number(ageRaw);
  const ageValid = ageRaw !== '' && Number.isInteger(learnerAge) && learnerAge >= 1 && learnerAge <= 100;
  if (!ageValid) {
    errors.learnerAge = 'Please enter the learner age as a whole number between 1 and 100.';
  }

  const programmeId = String(body.programmeId ?? '').trim();
  if (!ALLOWED_PROGRAMME_IDS.has(programmeId)) {
    errors.programmeId = 'Please choose a valid programme of interest.';
  }

  const isChildEnquiry = Boolean(body.isChildEnquiry) || programmeId === 'little-waves' || (ageValid && learnerAge < 18);
  const guardianName = String(body.guardianName ?? '').trim();
  if (requiresGuardian(programmeId, ageValid ? learnerAge : null, body.isChildEnquiry)) {
    if (guardianName.length < 2 || guardianName.length > 120) {
      errors.guardianName = 'Please enter the parent or guardian name (2 to 120 characters) for a child enquiry.';
    }
  }

  const contactNumber = String(body.contactNumber ?? '').trim();
  const digits = contactNumber.replace(/[\s\-()+]/g, '');
  if (!/^\d{10,15}$/.test(digits)) {
    errors.contactNumber = 'Please enter a valid contact number (10 to 15 digits).';
  }

  const email = String(body.email ?? '').trim();
  if (email.length > 0 && (email.length > 200 || !EMAIL_REGEX.test(email))) {
    errors.email = 'Please enter a valid email address or leave this field blank.';
  }

  const experienceLevel = String(body.experienceLevel ?? '').trim();
  if (!ALLOWED_EXPERIENCE.has(experienceLevel)) {
    errors.experienceLevel = 'Please select the current swimming experience.';
  }

  const preferredSession = String(body.preferredSession ?? '').trim();
  if (!ALLOWED_SESSIONS.has(preferredSession)) {
    errors.preferredSession = 'Please choose a preferred session (Morning, Afternoon, Evening, or Flexible).';
  }

  const preferredTimeWindow = String(body.preferredTimeWindow ?? '').trim().slice(0, 80);

  const preferredCoachingFormat = String(body.preferredCoachingFormat ?? '').trim();
  if (!ALLOWED_COACHING.has(preferredCoachingFormat)) {
    errors.preferredCoachingFormat = 'Please choose a preferred coaching format.';
  }

  const message = String(body.message ?? '').trim();
  if (message.length > 1500) {
    errors.message = 'Message must be 1,500 characters or fewer.';
  }

  const rawSubmissionId = String(body.clientSubmissionId ?? '').trim();
  const clientSubmissionId = rawSubmissionId.slice(0, 100) || randomUUID();

  if (Object.keys(errors).length > 0) {
    return { errors, sanitized: null };
  }

  return {
    errors: null,
    sanitized: {
      fullName,
      isChildEnquiry,
      guardianName: guardianName || null,
      contactNumber,
      email: email || null,
      learnerAge,
      programmeId,
      experienceLevel,
      preferredSession,
      preferredTimeWindow: preferredTimeWindow || null,
      preferredCoachingFormat,
      message: message || null,
      clientSubmissionId,
    },
  };
}

export function createEnquiryStore(filePath = join(process.cwd(), 'data', 'enquiries.json')) {
  let writeChain = Promise.resolve();

  async function readAll() {
    try {
      const content = await readFile(filePath, 'utf8');
      const parsed = JSON.parse(content);
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        return [];
      }
      throw err;
    }
  }

  async function writeAll(records) {
    await mkdir(dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${randomUUID()}.tmp`;
    await writeFile(tmpPath, JSON.stringify(records, null, 2), 'utf8');
    await rename(tmpPath, filePath);
  }

  async function createEnquiry(rawBody) {
    const { errors, sanitized } = validateEnquiryServerPayload(rawBody);
    if (errors || !sanitized) {
      return { ok: false, status: 400, errors };
    }

    let result;
    writeChain = writeChain.then(async () => {
      const records = await readAll();
      const existing = records.find((r) => r.clientSubmissionId === sanitized.clientSubmissionId);
      if (existing) {
        result = {
          ok: true,
          status: 201,
          deduplicated: true,
          record: existing,
        };
        return;
      }

      const id = randomUUID();
      const referenceId = `SWM-${id.slice(0, 6).toUpperCase()}`;
      const record = {
        id,
        referenceId,
        ...sanitized,
        status: 'new',
        createdAt: new Date().toISOString(),
        timezone: 'Asia/Kolkata',
      };
      records.push(record);
      await writeAll(records);

      result = {
        ok: true,
        status: 201,
        deduplicated: false,
        record,
      };
    });

    await writeChain;
    return result;
  }

  async function listEnquiries() {
    const records = await readAll();
    return [...records].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  return {
    filePath,
    createEnquiry,
    listEnquiries,
  };
}

/**
 * Validates and builds a test-mode booking confirmation.
 * Rejects any plan that is not confirmed or does not carry a verified positive INR amount.
 */
export function createTestBooking(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, status: 400, error: 'Invalid booking request payload.' };
  }

  const plan = body.plan;
  const fullName = String(body.fullName ?? '').trim();
  const contactNumber = String(body.contactNumber ?? '').trim();
  const digits = contactNumber.replace(/[\s\-()+]/g, '');

  if (fullName.length < 2) {
    return { ok: false, status: 400, error: 'Please enter a full name for the test booking.' };
  }
  if (!/^\d{10,15}$/.test(digits)) {
    return { ok: false, status: 400, error: 'Please enter a valid contact number (10 to 15 digits).' };
  }
  if (!plan || plan.status !== 'confirmed') {
    return { ok: false, status: 400, error: 'Only confirmed plans may proceed to booking.' };
  }
  if (plan.currency !== 'INR') {
    return { ok: false, status: 400, error: 'New paid bookings must be denominated in INR.' };
  }
  if (typeof plan.amountInr !== 'number' || !Number.isFinite(plan.amountInr) || plan.amountInr <= 0) {
    return { ok: false, status: 400, error: 'A verified INR amount is required before enabling checkout.' };
  }

  const bookingRef = `TEST-INR-${randomUUID().slice(0, 6).toUpperCase()}`;
  return {
    ok: true,
    status: 201,
    booking: {
      bookingRef,
      mode: 'test',
      planId: String(plan.id || ''),
      planName: String(plan.name || ''),
      currency: 'INR',
      amountInr: plan.amountInr,
      unit: String(plan.unit || ''),
      formattedAmount: formatInrAmount(plan.amountInr, plan.unit),
      customerName: fullName,
      createdAt: new Date().toISOString(),
    },
  };
}
