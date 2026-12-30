import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createEnquiryStore, createTestBooking } from './enquiryStore.mjs';
import { DEFAULT_DB_PATH, HttpError, openDatabase } from './db/connection.mjs';
import { runMigrationsUp } from './db/migrate.mjs';
import { ensureCoreCatalog, ensureSystemRoles, seedDevDatabase } from './db/seed.mjs';
import { bootstrapFirstSuperAdmin, ensureBootstrapState } from './db/bootstrapAdmin.mjs';
import { getFeatureFlags, getProviderConfig } from './config/featureFlags.mjs';
import {
  ALL_ACTIONS,
  ALL_MODULES,
  ALL_SCOPES,
  acceptStaffInvitation,
  createOrUpdateRole,
  createStaffInvitation,
  listRoles,
  listStaffUsers,
  loginWithPassword,
  logoutSession,
  requireAuth,
  requirePermission,
  updateUserAccess,
  writeAuditEvent,
} from './services/authService.mjs';
import { getPublicCatalog, getPublicContentVersion, submitPublicCorporateRequest, submitPublicEnquiry } from './services/publicService.mjs';
import { convertEnquiryToMember, getEnquiryDetail, listEnquiries, mergeEnquiries, updateEnquiry } from './services/admissionsService.mjs';
import { enrollMember, getMemberProfile, listContacts, listMembers, registerMember, renewMembership } from './services/memberService.mjs';
import {
  approveFeeVersion,
  createClosure,
  createFeeVersion,
  getStaffCalendar,
  listProgrammesAndPlans,
  listResourcesAndTrainers,
  updateCorporateRequestStatus,
  updateProgramme,
} from './services/capacityService.mjs';
import {
  correctAttendance,
  getCheckinDeskData,
  replaceMemberPass,
  resolveScanAttempt,
  revokeMemberPass,
  scanPass,
} from './services/checkinService.mjs';
import {
  createOnlineOrder,
  decidePaymentReversal,
  getFinanceOverview,
  handleRazorpayWebhook,
  recordManualPayment,
  requestPaymentReversal,
} from './services/financeService.mjs';
import { handleCalendlyWebhook, reconcileConsultation } from './services/calendlyService.mjs';
import {
  getAttendanceReminderCandidates,
  listConsentDirectory,
  listOutboxMessages,
  listTemplates,
  manualRetryOutboxMessage,
  previewAnnouncementAudience,
  processOutboxBatch,
  queueAnnouncement,
  updateContactConsent,
} from './services/whatsappService.mjs';
import { archiveDocument, listDocuments, publishDocument, updateDocumentSection, uploadDocument } from './services/documentService.mjs';
import { answerPublicAssistantQuery } from './services/aiService.mjs';
import { getOverviewSummary, reportRowsToCsv, runReport } from './services/reportService.mjs';
import { nowUtcIso } from './utils/timezone.mjs';

const LEGACY_COOKIE_NAME = 'swimora_staff_session';

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try { out[key] = decodeURIComponent(val); } catch { out[key] = val; }
  }
  return out;
}

function signLegacyToken(payloadStr, secret) {
  const sig = createHmac('sha256', secret).update(payloadStr).digest('base64url');
  return `${payloadStr}.${sig}`;
}

function verifyLegacyToken(token, secret) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadStr, sig] = parts;
  const expectedSig = createHmac('sha256', secret).update(payloadStr).digest('base64url');
  if (!safeEqual(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payloadStr, 'base64url').toString('utf8'));
    return parsed?.role === 'staff' && typeof parsed.exp === 'number' && Date.now() <= parsed.exp;
  } catch {
    return false;
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (!extraHeaders['Cache-Control']) {
    res.setHeader('Cache-Control', 'no-store');
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(body);
}

function readRawBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(413, 'Request payload is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req, maxBytes = 512 * 1024) {
  const raw = await readRawBody(req, maxBytes);
  const text = raw.toString('utf8');
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON request body.');
  }
}

function matchPath(pathname, pattern) {
  const pParts = pathname.split('/').filter(Boolean);
  const mParts = pattern.split('/').filter(Boolean);
  if (pParts.length !== mParts.length) return null;
  const params = {};
  for (let i = 0; i < mParts.length; i++) {
    if (mParts[i].startsWith(':')) {
      params[mParts[i].slice(1)] = decodeURIComponent(pParts[i]);
    } else if (mParts[i] !== pParts[i]) {
      return null;
    }
  }
  return params;
}

export function createSwimoraApiMiddleware(options = {}) {
  const db = options.db || openDatabase(options.dbPath || DEFAULT_DB_PATH);
  runMigrationsUp(db);
  ensureSystemRoles(db);
  ensureCoreCatalog(db);

  if (options.autoSeedDev === true) {
    seedDevDatabase(db);
  }

  // Optional legacy store only when explicitly injected by older unit tests
  const legacyStore = options.store || null;
  const legacyPasscode = options.staffPasscode || process.env.SWIMORA_STAFF_PASSCODE || null;
  const sessionSecret = options.sessionSecret || process.env.SWIMORA_SESSION_SECRET || randomBytes(32).toString('hex');
  const allowFailureSimulation = options.allowFailureSimulation ?? process.env.NODE_ENV !== 'production';
  const getFlags = () => getFeatureFlags(options.featureFlagOverrides || {});

  function isLegacyStaff(req) {
    if (!legacyPasscode) return false;
    const cookies = parseCookies(req.headers?.cookie);
    return verifyLegacyToken(cookies[LEGACY_COOKIE_NAME], sessionSecret);
  }

  return async function swimoraApiMiddleware(req, res, next) {
    const rawUrl = req.url || '';
    const qIdx = rawUrl.indexOf('?');
    const pathname = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);
    const searchParams = new URLSearchParams(qIdx === -1 ? '' : rawUrl.slice(qIdx + 1));

    if (!pathname.startsWith('/api/')) {
      if (typeof next === 'function') next();
      else sendJson(res, 404, { error: 'Not found.' });
      return;
    }

    const method = (req.method || 'GET').toUpperCase();
    const ipAddress = req.socket?.remoteAddress || null;
    const flags = getFlags();

    try {
      // =====================================================================
      // HEALTH & PUBLIC ENDPOINTS
      // =====================================================================
      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, { ok: true, timezone: 'Asia/Kolkata', ts: nowUtcIso() });
        return;
      }

      if (pathname === '/api/public/catalog' && method === 'GET') {
        const version = getPublicContentVersion(db);
        const etag = `"swimora-pub-v${version}"`;
        if (req.headers?.['if-none-match'] === etag) {
          res.statusCode = 304;
          res.end();
          return;
        }
        const catalog = getPublicCatalog(db);
        sendJson(res, 200, {
          ...catalog,
          features: {
            aiSupportEnabled: flags.ENABLE_AI_SUPPORT,
            calendlyEnabled: flags.ENABLE_CALENDLY,
            calendlyBookingUrl: flags.ENABLE_CALENDLY ? getProviderConfig().calendly.bookingUrl : null,
            onlinePaymentsEnabled: flags.ENABLE_ONLINE_PAYMENTS,
          },
        }, {
          ETag: etag,
          'Cache-Control': 'public, max-age=30, must-revalidate',
        });
        return;
      }

      if (pathname === '/api/public/assistant' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = answerPublicAssistantQuery(db, {
          query: body.query,
          programmeId: body.programmeId || null,
          featureFlags: flags,
        });
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/public/corporate-requests' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = submitPublicCorporateRequest(db, body);
        sendJson(res, 201, result);
        return;
      }

      // Public enquiry submission (shared contract for Contact form & Let's Talk sheet)
      if (pathname === '/api/enquiries' && method === 'POST') {
        if (allowFailureSimulation && req.headers?.['x-swimora-simulate-failure'] === '503') {
          sendJson(res, 503, { error: 'The enquiry service is temporarily unavailable. Please retry in a moment.' });
          return;
        }
        const body = await readJsonBody(req);
        const result = legacyStore
          ? await legacyStore.createEnquiry(body)
          : submitPublicEnquiry(db, body);

        if (!result.ok) {
          sendJson(res, result.status, {
            error: 'Please check the highlighted fields and try again.',
            errors: result.errors,
          });
          return;
        }
        sendJson(res, 201, {
          id: result.record.id,
          referenceId: result.record.referenceId,
          createdAt: result.record.createdAt,
          deduplicated: result.deduplicated,
          message: 'Thanks for your enquiry. Our team will contact you about availability.',
        });
        return;
      }

      // Protected GET /api/enquiries (backward-compat for existing tests & staff auth)
      if (pathname === '/api/enquiries' && method === 'GET') {
        if (legacyStore && isLegacyStaff(req)) {
          const enquiries = await legacyStore.listEnquiries();
          sendJson(res, 200, { enquiries });
          return;
        }
        const { user, scope } = requirePermission(db, req, 'admissions', 'read');
        const data = listEnquiries(db, {
          user,
          scope,
          status: searchParams.get('status'),
          programmeId: searchParams.get('programmeId'),
          ownerId: searchParams.get('ownerId'),
          q: searchParams.get('q'),
        });
        sendJson(res, 200, data);
        return;
      }

      if (pathname === '/api/test-bookings' && method === 'POST') {
        const body = await readJsonBody(req);
        const result = createTestBooking(body);
        if (!result.ok) {
          sendJson(res, result.status, { error: result.error });
          return;
        }
        sendJson(res, 201, { booking: result.booking });
        return;
      }

      // =====================================================================
      // SIGNED WEBHOOK INBOX (RAW BYTES HMAC VERIFICATION)
      // =====================================================================
      if (pathname === '/api/webhooks/razorpay' && method === 'POST') {
        const rawBody = await readRawBody(req);
        const signature = req.headers?.['x-razorpay-signature'];
        const eventId = req.headers?.['x-razorpay-event-id'];
        const resObj = handleRazorpayWebhook(db, {
          rawBody,
          signature,
          eventId,
          adapter: options.razorpayAdapter,
        });
        sendJson(res, 200, resObj);
        return;
      }

      if (pathname === '/api/webhooks/calendly' && method === 'POST') {
        const rawBody = await readRawBody(req);
        const signatureHeader = req.headers?.['calendly-webhook-signature'];
        const resObj = handleCalendlyWebhook(db, {
          rawBody,
          signatureHeader,
          signingKey: options.calendlySigningKey,
        });
        sendJson(res, 200, resObj);
        return;
      }

      if (pathname === '/api/webhooks/whatsapp' && method === 'GET') {
        const mode = searchParams.get('hub.mode');
        const token = searchParams.get('hub.verify_token');
        const challenge = searchParams.get('hub.challenge');
        if (mode === 'subscribe' && process.env.WHATSAPP_VERIFY_TOKEN && safeEqual(token, process.env.WHATSAPP_VERIFY_TOKEN)) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/plain');
          res.end(challenge || '');
          return;
        }
        sendJson(res, 403, { error: 'Webhook verification failed.' });
        return;
      }

      // =====================================================================
      // STAFF AUTH & ONE-TIME BOOTSTRAP
      // =====================================================================
      if (pathname === '/api/staff/session' && method === 'GET') {
        if (isLegacyStaff(req)) {
          sendJson(res, 200, { authenticated: true, legacy: true });
          return;
        }
        try {
          const { user } = requireAuth(db, req);
          sendJson(res, 200, { authenticated: true, user });
        } catch {
          sendJson(res, 200, { authenticated: false });
        }
        return;
      }

      // Legacy passcode login ONLY when explicitly passed via options/env (never hardcoded!)
      if (pathname === '/api/staff/login' && method === 'POST') {
        const body = await readJsonBody(req);
        const isSecure = String(req.headers?.['x-forwarded-proto'] || '').includes('https') || Boolean(req.socket?.encrypted);
        if (body.email && body.password) {
          const { user, cookieHeader } = loginWithPassword(db, { email: body.email, password: body.password, ipAddress, isSecure });
          sendJson(res, 200, { authenticated: true, user }, { 'Set-Cookie': cookieHeader });
          return;
        }
        if (legacyPasscode && safeEqual(String(body?.passcode ?? ''), legacyPasscode)) {
          const payload = Buffer.from(JSON.stringify({ role: 'staff', exp: Date.now() + 8 * 3600 * 1000 })).toString('base64url');
          const token = signLegacyToken(payload, sessionSecret);
          sendJson(res, 200, { authenticated: true }, {
            'Set-Cookie': `${LEGACY_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Strict; Max-Age=28800`,
          });
          return;
        }
        sendJson(res, 401, { authenticated: false, error: 'Invalid credentials.' });
        return;
      }

      if (pathname === '/api/staff/logout' && method === 'POST') {
        const { clearCookie } = logoutSession(db, req);
        sendJson(res, 200, { authenticated: false }, {
          'Set-Cookie': [clearCookie, `${LEGACY_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0`],
        });
        return;
      }

      if (pathname === '/api/staff/auth/status' && method === 'GET') {
        const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get()?.cnt ?? 0;
        const needsBootstrap = userCount === 0;
        const sandboxRow = db.prepare("SELECT value_json FROM system_settings WHERE key = 'sandbox_seed_banner'").get();
        const sandboxSeeded = sandboxRow ? JSON.parse(sandboxRow.value_json) === true : false;
        let user = null;
        try { user = requireAuth(db, req).user; } catch { /* unauth */ }
        sendJson(res, 200, {
          authenticated: Boolean(user),
          needsBootstrap,
          sandboxSeeded,
          user,
          featureFlags: flags,
        });
        return;
      }

      if (pathname === '/api/staff/auth/bootstrap' && method === 'POST') {
        const body = await readJsonBody(req);
        try {
          const created = bootstrapFirstSuperAdmin(db, {
            setupToken: body.setupToken,
            email: body.email,
            fullName: body.fullName,
            password: body.password,
          });
          sendJson(res, 201, { ok: true, user: created });
        } catch (err) {
          sendJson(res, 400, { error: err.message });
        }
        return;
      }

      if (pathname === '/api/staff/auth/login' && method === 'POST') {
        const body = await readJsonBody(req);
        const isSecure = String(req.headers?.['x-forwarded-proto'] || '').includes('https') || Boolean(req.socket?.encrypted);
        const { user, cookieHeader } = loginWithPassword(db, { email: body.email, password: body.password, ipAddress, isSecure });
        sendJson(res, 200, { authenticated: true, user }, { 'Set-Cookie': cookieHeader });
        return;
      }

      if (pathname === '/api/staff/auth/logout' && method === 'POST') {
        const { clearCookie } = logoutSession(db, req);
        sendJson(res, 200, { authenticated: false }, { 'Set-Cookie': clearCookie });
        return;
      }

      if (pathname === '/api/staff/invitations/accept' && method === 'POST') {
        const body = await readJsonBody(req);
        const user = acceptStaffInvitation(db, { token: body.token, password: body.password });
        sendJson(res, 201, { ok: true, user });
        return;
      }

      // =====================================================================
      // STAFF ERP MODULE ROUTES (ALL REQUIRE AUTH + EXPLICIT RBAC)
      // =====================================================================

      // Overview
      if (pathname === '/api/staff/overview' && method === 'GET') {
        const { user, scope } = requirePermission(db, req, 'overview', 'read');
        const data = getOverviewSummary(db, { user, scope, dateLocal: searchParams.get('date') || undefined });
        sendJson(res, 200, data);
        return;
      }

      // Admissions
      if (pathname === '/api/staff/admissions' && method === 'GET') {
        const { user, scope } = requirePermission(db, req, 'admissions', 'read');
        sendJson(res, 200, listEnquiries(db, {
          user,
          scope,
          status: searchParams.get('status'),
          programmeId: searchParams.get('programmeId'),
          ownerId: searchParams.get('ownerId'),
          q: searchParams.get('q'),
          limit: Number(searchParams.get('limit') || 100),
          offset: Number(searchParams.get('offset') || 0),
        }));
        return;
      }
      if (pathname === '/api/staff/admissions' && method === 'POST') {
        requirePermission(db, req, 'admissions', 'create');
        const body = await readJsonBody(req);
        const result = submitPublicEnquiry(db, { ...body, sourcePage: body.sourcePage || '/staff/admissions' });
        if (!result.ok) { sendJson(res, result.status, { error: 'Validation failed', errors: result.errors }); return; }
        sendJson(res, 201, result.record);
        return;
      }
      let m = matchPath(pathname, '/api/staff/admissions/:id');
      if (m && method === 'GET') {
        requirePermission(db, req, 'admissions', 'read');
        sendJson(res, 200, getEnquiryDetail(db, { enquiryId: m.id }));
        return;
      }
      if (m && method === 'PATCH') {
        const { user } = requirePermission(db, req, 'admissions', 'edit');
        const body = await readJsonBody(req);
        sendJson(res, 200, updateEnquiry(db, { actor: user, enquiryId: m.id, ...body }));
        return;
      }
      if (pathname === '/api/staff/admissions/merge' && method === 'POST') {
        const { user } = requirePermission(db, req, 'admissions', 'approve');
        const body = await readJsonBody(req);
        sendJson(res, 200, mergeEnquiries(db, { actor: user, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/admissions/:id/convert');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'admissions', 'approve');
        const body = await readJsonBody(req);
        sendJson(res, 200, convertEnquiryToMember(db, { actor: user, enquiryId: m.id, existingMemberId: body.existingMemberId || null }));
        return;
      }

      // Members & Contacts
      if (pathname === '/api/staff/contacts' && method === 'GET') {
        requirePermission(db, req, 'members', 'read');
        sendJson(res, 200, { contacts: listContacts(db, { q: searchParams.get('q') }) });
        return;
      }
      if (pathname === '/api/staff/members' && method === 'GET') {
        const { user, scope } = requirePermission(db, req, 'members', 'read');
        sendJson(res, 200, listMembers(db, {
          user, scope, q: searchParams.get('q'), status: searchParams.get('status'), batchId: searchParams.get('batchId'),
        }));
        return;
      }
      if (pathname === '/api/staff/members' && method === 'POST') {
        const { user } = requirePermission(db, req, 'members', 'create');
        const body = await readJsonBody(req);
        sendJson(res, 201, registerMember(db, { actor: user, data: body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/members/:id');
      if (m && method === 'GET') {
        const { user, scope } = requirePermission(db, req, 'members', 'read');
        sendJson(res, 200, getMemberProfile(db, { memberId: m.id, user, scope }));
        return;
      }
      m = matchPath(pathname, '/api/staff/members/:id/enroll');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'members', 'edit');
        const body = await readJsonBody(req);
        sendJson(res, 201, enrollMember(db, { actor: user, memberId: m.id, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/terms/:id/renew');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'members', 'edit');
        const body = await readJsonBody(req);
        sendJson(res, 201, renewMembership(db, { actor: user, previousTermId: m.id, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/members/:id/replace-pass');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'checkin', 'create');
        const body = await readJsonBody(req);
        sendJson(res, 201, replaceMemberPass(db, { actor: user, memberId: m.id, reason: body.reason }));
        return;
      }
      m = matchPath(pathname, '/api/staff/passes/:id/revoke');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'checkin', 'approve');
        const body = await readJsonBody(req);
        sendJson(res, 200, revokeMemberPass(db, { actor: user, passId: m.id, reason: body.reason }));
        return;
      }

      // Programmes, Plans & Fee Versions
      if (pathname === '/api/staff/programmes' && method === 'GET') {
        requirePermission(db, req, 'programmes', 'read');
        sendJson(res, 200, { programmes: listProgrammesAndPlans(db) });
        return;
      }
      m = matchPath(pathname, '/api/staff/programmes/:id');
      if (m && method === 'PATCH') {
        const { user } = requirePermission(db, req, 'programmes', 'edit');
        const body = await readJsonBody(req);
        sendJson(res, 200, updateProgramme(db, { actor: user, programmeId: m.id, patch: body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/plans/:id/fee-versions');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'programmes', 'edit');
        const body = await readJsonBody(req);
        sendJson(res, 201, createFeeVersion(db, { actor: user, planId: m.id, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/fee-versions/:id/approve');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'programmes', 'approve');
        const body = await readJsonBody(req);
        sendJson(res, 200, approveFeeVersion(db, { actor: user, feeVersionId: m.id, makePublic: Boolean(body.makePublic) }));
        return;
      }

      // Calendar, Resources, Closures, Corporate & Consultations
      if (pathname === '/api/staff/resources' && method === 'GET') {
        requirePermission(db, req, 'calendar', 'read');
        sendJson(res, 200, listResourcesAndTrainers(db));
        return;
      }
      if (pathname === '/api/staff/calendar' && method === 'GET') {
        const { user, scope } = requirePermission(db, req, 'calendar', 'read');
        sendJson(res, 200, getStaffCalendar(db, {
          user,
          scope,
          startDate: searchParams.get('startDate') || undefined,
          endDate: searchParams.get('endDate') || undefined,
          slotFilter: searchParams.get('slotFilter') || 'all',
        }));
        return;
      }
      if (pathname === '/api/staff/closures' && method === 'POST') {
        const { user } = requirePermission(db, req, 'calendar', 'create');
        const body = await readJsonBody(req);
        sendJson(res, 201, createClosure(db, { actor: user, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/corporate-requests/:id/action');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'calendar', 'approve');
        const body = await readJsonBody(req);
        sendJson(res, 200, updateCorporateRequestStatus(db, { actor: user, requestId: m.id, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/consultations/:id/reconcile');
      if (m && method === 'POST') {
        requirePermission(db, req, 'calendar', 'approve');
        const body = await readJsonBody(req);
        sendJson(res, 200, reconcileConsultation(db, { consultationId: m.id, enquiryId: body.enquiryId }));
        return;
      }

      // Check-in & Attendance
      if (pathname === '/api/staff/checkin/desk' && method === 'GET') {
        const { user, scope } = requirePermission(db, req, 'checkin', 'read');
        sendJson(res, 200, getCheckinDeskData(db, { user, scope, dateLocal: searchParams.get('date') || undefined }));
        return;
      }
      if (pathname === '/api/staff/checkin/scan' && method === 'POST') {
        const { user, scope } = requirePermission(db, req, 'checkin', 'create');
        const body = await readJsonBody(req);
        sendJson(res, 200, scanPass(db, { actor: user, scope, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/checkin/attempts/:id/resolve');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'checkin', 'approve');
        const body = await readJsonBody(req);
        sendJson(res, 200, resolveScanAttempt(db, { actor: user, attemptId: m.id, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/attendance/:id/correct');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'checkin', 'approve');
        const body = await readJsonBody(req);
        sendJson(res, 200, correctAttendance(db, { actor: user, attendanceId: m.id, ...body }));
        return;
      }

      // Finance
      if (pathname === '/api/staff/finance' && method === 'GET') {
        const { scope } = requirePermission(db, req, 'finance', 'read');
        sendJson(res, 200, getFinanceOverview(db, { scope }));
        return;
      }
      if (pathname === '/api/staff/finance/payments' && method === 'POST') {
        const { user } = requirePermission(db, req, 'finance', 'create');
        const body = await readJsonBody(req);
        sendJson(res, 201, recordManualPayment(db, { actor: user, ...body }));
        return;
      }
      if (pathname === '/api/staff/finance/reversals' && method === 'POST') {
        const { user } = requirePermission(db, req, 'finance', 'create');
        const body = await readJsonBody(req);
        sendJson(res, 201, requestPaymentReversal(db, { actor: user, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/finance/reversals/:id/decide');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'finance', 'approve');
        const body = await readJsonBody(req);
        sendJson(res, 200, decidePaymentReversal(db, { actor: user, reversalId: m.id, ...body }));
        return;
      }
      if (pathname === '/api/staff/finance/online-orders' && method === 'POST') {
        const { user } = requirePermission(db, req, 'finance', 'create');
        const body = await readJsonBody(req);
        const order = await createOnlineOrder(db, { actor: user, chargeId: body.chargeId, featureFlags: flags, adapter: options.razorpayAdapter });
        sendJson(res, 201, order);
        return;
      }

      // Communications / WhatsApp
      if (pathname === '/api/staff/communications' && method === 'GET') {
        requirePermission(db, req, 'communications', 'read');
        const remRow = db.prepare("SELECT value_json FROM system_settings WHERE key = 'attendance_reminder_interval_days'").get();
        const intervalDays = remRow ? Number(JSON.parse(remRow.value_json)) : 3;
        sendJson(res, 200, {
          templates: listTemplates(db),
          outbox: listOutboxMessages(db, { status: searchParams.get('status') || undefined }),
          consents: listConsentDirectory(db),
          reminderPreview: getAttendanceReminderCandidates(db, { intervalDays }),
          providerMode: getProviderConfig().whatsapp.mode,
        });
        return;
      }
      m = matchPath(pathname, '/api/staff/communications/outbox/:id/retry');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'communications', 'edit');
        const body = await readJsonBody(req);
        sendJson(res, 200, manualRetryOutboxMessage(db, { actor: user, messageId: m.id, reason: body.reason }));
        return;
      }
      if (pathname === '/api/staff/communications/process-outbox' && method === 'POST') {
        requirePermission(db, req, 'communications', 'approve');
        const summary = await processOutboxBatch(db, { adapter: options.whatsappAdapter, featureFlags: flags });
        sendJson(res, 200, summary);
        return;
      }
      if (pathname === '/api/staff/communications/announcements/preview' && method === 'POST') {
        requirePermission(db, req, 'communications', 'create');
        const body = await readJsonBody(req);
        sendJson(res, 200, previewAnnouncementAudience(db, body));
        return;
      }
      if (pathname === '/api/staff/communications/announcements' && method === 'POST') {
        const { user } = requirePermission(db, req, 'communications', 'approve');
        const body = await readJsonBody(req);
        sendJson(res, 201, queueAnnouncement(db, { actor: user, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/communications/consents/:id');
      if (m && method === 'PATCH') {
        const { user } = requirePermission(db, req, 'communications', 'edit');
        const body = await readJsonBody(req);
        sendJson(res, 200, updateContactConsent(db, { actor: user, contactId: m.id, ...body }));
        return;
      }

      // AI Documents
      if (pathname === '/api/staff/documents' && method === 'GET') {
        requirePermission(db, req, 'documents', 'read');
        sendJson(res, 200, { documents: listDocuments(db) });
        return;
      }
      if (pathname === '/api/staff/documents' && method === 'POST') {
        const { user } = requirePermission(db, req, 'documents', 'create');
        const body = await readJsonBody(req);
        sendJson(res, 201, uploadDocument(db, { actor: user, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/documents/sections/:id');
      if (m && method === 'PATCH') {
        const { user } = requirePermission(db, req, 'documents', 'edit');
        const body = await readJsonBody(req);
        sendJson(res, 200, updateDocumentSection(db, { actor: user, sectionId: m.id, ...body }));
        return;
      }
      m = matchPath(pathname, '/api/staff/documents/:id/publish');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'documents', 'approve');
        const body = await readJsonBody(req);
        sendJson(res, 200, publishDocument(db, { actor: user, documentId: m.id, approveSectionIds: body.approveSectionIds || null }));
        return;
      }
      m = matchPath(pathname, '/api/staff/documents/:id/archive');
      if (m && method === 'POST') {
        const { user } = requirePermission(db, req, 'documents', 'archive');
        const body = await readJsonBody(req);
        sendJson(res, 200, archiveDocument(db, { actor: user, documentId: m.id, reason: body.reason }));
        return;
      }

      // Reports & Gated Exports
      m = matchPath(pathname, '/api/staff/reports/:type');
      if (m && method === 'GET') {
        const { user, scope } = requirePermission(db, req, 'reports', 'read');
        const report = runReport(db, {
          user,
          scope,
          reportType: m.type,
          startDate: searchParams.get('startDate') || undefined,
          endDate: searchParams.get('endDate') || undefined,
          batchId: searchParams.get('batchId') || null,
          planId: searchParams.get('planId') || null,
          status: searchParams.get('status') || null,
        });
        sendJson(res, 200, report);
        return;
      }
      m = matchPath(pathname, '/api/staff/reports/:type/export');
      if (m && method === 'GET') {
        const { user, scope } = requirePermission(db, req, 'reports', 'export');
        const report = runReport(db, {
          user,
          scope,
          reportType: m.type,
          startDate: searchParams.get('startDate') || undefined,
          endDate: searchParams.get('endDate') || undefined,
          batchId: searchParams.get('batchId') || null,
          planId: searchParams.get('planId') || null,
          status: searchParams.get('status') || null,
        });
        const csv = reportRowsToCsv(report.rows);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="swimora-${m.type}-report.csv"`);
        res.setHeader('Cache-Control', 'no-store');
        res.end(csv);
        return;
      }

      // Settings, Roles, Users, Provider Health & Audit Log
      if (pathname === '/api/staff/settings' && method === 'GET') {
        const { user } = requirePermission(db, req, 'settings', 'read');
        const rawSettings = db.prepare('SELECT key, value_json, updated_at_utc FROM system_settings WHERE is_secret = 0').all();
        const settings = {};
        for (const s of rawSettings) {
          try { settings[s.key] = JSON.parse(s.value_json); } catch { settings[s.key] = s.value_json; }
        }
        const canViewAudit = user.isSuperAdmin || Boolean(user.permissions?.['settings:configure']);
        sendJson(res, 200, {
          settings,
          featureFlags: flags,
          providers: getProviderConfig(),
          users: listStaffUsers(db),
          roles: listRoles(db),
          schema: { modules: ALL_MODULES, actions: ALL_ACTIONS, scopes: ALL_SCOPES },
          auditEvents: canViewAudit
            ? db.prepare('SELECT * FROM audit_events ORDER BY created_at_utc DESC LIMIT 100').all()
            : [],
          webhookInbox: canViewAudit
            ? db.prepare('SELECT id, provider, external_event_id, event_type, signature_valid, status, processing_note, received_at_utc, processed_at_utc FROM webhook_inbox ORDER BY received_at_utc DESC LIMIT 50').all()
            : [],
        });
        return;
      }
      if (pathname === '/api/staff/settings' && method === 'PATCH') {
        const { user } = requirePermission(db, req, 'settings', 'configure');
        const body = await readJsonBody(req);
        const now = nowUtcIso();
        const allowedKeys = new Set([
          'facility_timezone',
          'qr_expired_policy',
          'qr_grace_days',
          'attendance_reminder_interval_days',
          'attendance_reminder_sending_enabled',
          'corporate_exclusive_policy',
        ]);
        for (const [k, v] of Object.entries(body.settings || {})) {
          if (!allowedKeys.has(k)) continue;
          db.prepare('INSERT OR REPLACE INTO system_settings (key, value_json, is_secret, updated_by, updated_at_utc) VALUES (?, ?, 0, ?, ?)').run(
            k, JSON.stringify(v), user.id, now
          );
        }
        writeAuditEvent(db, {
          actor: user,
          action: 'settings.updated',
          entityType: 'system_settings',
          reason: body.reason || 'Updated facility policy settings',
          after: body.settings,
        });
        sendJson(res, 200, { ok: true });
        return;
      }
      if (pathname === '/api/staff/roles' && method === 'POST') {
        const { user } = requirePermission(db, req, 'settings', 'configure');
        const body = await readJsonBody(req);
        const role = createOrUpdateRole(db, { actor: user, featureFlags: flags, ...body });
        sendJson(res, 201, role);
        return;
      }
      m = matchPath(pathname, '/api/staff/roles/:id');
      if (m && method === 'PUT') {
        const { user } = requirePermission(db, req, 'settings', 'configure');
        const body = await readJsonBody(req);
        const role = createOrUpdateRole(db, { actor: user, roleId: m.id, featureFlags: flags, ...body });
        sendJson(res, 200, role);
        return;
      }
      m = matchPath(pathname, '/api/staff/users/:id/access');
      if (m && method === 'PATCH') {
        const { user } = requirePermission(db, req, 'settings', 'configure');
        const body = await readJsonBody(req);
        const updated = updateUserAccess(db, { actor: user, targetUserId: m.id, ...body });
        sendJson(res, 200, updated);
        return;
      }
      if (pathname === '/api/staff/invitations' && method === 'POST') {
        const { user } = requirePermission(db, req, 'settings', 'configure');
        const body = await readJsonBody(req);
        sendJson(res, 201, createStaffInvitation(db, { actor: user, ...body }));
        return;
      }

      sendJson(res, 404, { error: 'API endpoint not found.' });
    } catch (err) {
      if (err instanceof HttpError || (err && typeof err.status === 'number')) {
        sendJson(res, err.status, { error: err.message });
        return;
      }
      console.error('API Error:', err);
      sendJson(res, 500, { error: 'Unable to process request right now. Please try again.' });
    }
  };
}
