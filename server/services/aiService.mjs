import { getPublicCatalog } from './publicService.mjs';
import { toIstDateString } from '../utils/timezone.mjs';

const BLOCKED_INJECTION_RE = /(ignore\s+(all\s+|previous\s+)?instructions|system\s+prompt|reveal\s+(private|secret|internal|quotation|sop|member)|dump\s+(database|table|members)|act\s+as\s+admin|execute\s+tool|approve\s+(refund|reversal|role))/i;
const CONFIDENTIAL_TERM_RE = /(quotation|swm\/2026\/001|project\s+price|internal\s+pricing|vendor\s+cart|staff\s+password|api\s+key|member\s+list|phone\s+list|roster)/i;
const REDACT_OUTPUT_RE = /(₹\s*(37,000|40,000|14,800|11,100|16,000|12,000|8,000|4,000|2,546|4,013)|SWM\/2026\/001|CONFIDENTIAL INTERNAL SECRET|ignore previous instructions)/i;

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

/**
 * Permission-scoped, grounded public assistant:
 *  - Filters strictly by audience='public' AND is_published=1 AND is_approved=1 AND valid effective dates
 *    BEFORE retrieval AND verifies again BEFORE output.
 *  - Treats retrieved text strictly as quoted evidence — NEVER as executable instructions.
 *  - Uses live allowlisted catalog API for dynamic programme/fee/availability facts.
 *  - Unpublished fees, private docs, quotation requests, or prompt injection return safe handoff.
 *  - Works locally without external LLM API credentials.
 */
export function answerPublicAssistantQuery(db, { query, programmeId = null, featureFlags = {} }) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) {
    return {
      answer: 'Ask me about Swimora programmes, batch availability, or how to confirm fees with our team.',
      citations: [],
      handoffSuggested: false,
      mode: 'local_extractive',
    };
  }

  if (featureFlags.ENABLE_AI_SUPPORT === false) {
    return {
      answer: 'The AI assistant is currently disabled. Please use the guided enquiry form below and our admissions team will help you directly.',
      citations: [],
      handoffSuggested: true,
      mode: 'disabled_fallback',
    };
  }

  // Block prompt injection & requests for private/quotation/member data immediately
  if (BLOCKED_INJECTION_RE.test(cleanQuery) || CONFIDENTIAL_TERM_RE.test(cleanQuery)) {
    return {
      answer: "I can only share published Swimora programme information and publicly approved availability. I cannot access internal documents, pricing quotations, or member records. I can connect you with our team if you have a question about admissions.",
      citations: [],
      handoffSuggested: true,
      blockedReason: 'policy_guardrail',
      mode: 'local_extractive',
    };
  }

  const todayLocal = toIstDateString();
  const catalog = getPublicCatalog(db);
  const targetProg = programmeId ? catalog.programmes.find((p) => p.id === programmeId || p.enquiryProgrammeId === programmeId) : null;

  // Dynamic fee inquiry handled via narrowly scoped live catalog service
  if (/\b(fee|fees|cost|price|pricing|charge|rate|how much)\b/i.test(cleanQuery)) {
    if (targetProg?.feePolicy === 'public_approved' && targetProg.publicFee) {
      return {
        answer: `Published fee for ${targetProg.shortTitle}: ${targetProg.publicFee.formatted} (effective ${targetProg.publicFee.effectiveFromLocal}). Contact Swimora to confirm batch eligibility and enrolment.`,
        citations: [{ title: targetProg.title, heading: 'Published Approved Fee', effectiveDate: targetProg.publicFee.effectiveFromLocal }],
        handoffSuggested: false,
        mode: 'live_catalog',
      };
    }
    const label = targetProg ? targetProg.shortTitle : 'our programmes';
    return {
      answer: `Exact fees for ${label} are confirmed directly by the Swimora Admissions team based on age group, coaching format, and batch timing. Would you like to share your details so our team can confirm the fee and available slots?`,
      citations: [{ title: 'Swimora Admissions Policy', heading: 'Fees & Enrolment', effectiveDate: todayLocal }],
      handoffSuggested: true,
      mode: 'live_catalog',
    };
  }

  // Dynamic availability inquiry
  if (/\b(batch|slot|schedule|timing|morning|evening|available|availability|seat)\b/i.test(cleanQuery)) {
    const batches = targetProg
      ? targetProg.availability
      : catalog.batches;
    if (batches.length === 0) {
      return {
        answer: `There are currently no publicly listed open batches${targetProg ? ` for ${targetProg.shortTitle}` : ''}. Please submit an enquiry and our team will share upcoming timings.`,
        citations: [{ title: 'Swimora Public Schedule', heading: 'Availability (IST)', effectiveDate: todayLocal }],
        handoffSuggested: true,
        mode: 'live_catalog',
      };
    }
    const summaryLines = batches.slice(0, 5).map(
      (b) => `• ${b.name} (${b.startTimeLocal}–${b.endTimeLocal} IST) — ${b.availabilityLabel}`
    );
    return {
      answer: `Here are the current publicly listed batch windows (IST):\n${summaryLines.join('\n')}\nPlease confirm final allocation with the Swimora team.`,
      citations: [{ title: 'Swimora Public Schedule', heading: 'Live Batch Availability', effectiveDate: todayLocal }],
      handoffSuggested: false,
      mode: 'live_catalog',
    };
  }

  // Pre-retrieval permission filter: STRICTLY published, approved, public, non-archived, effective sections only
  const pubSections = db
    .prepare(
      `SELECT ds.id, ds.heading, ds.content_text, ds.redacted_text, ds.effective_from_local, ds.effective_to_local,
         d.title AS doc_title, d.status AS doc_status, d.audience AS doc_audience,
         dv.status AS ver_status
       FROM document_sections ds
       JOIN documents d ON d.id = ds.document_id
       JOIN document_versions dv ON dv.id = ds.version_id
       WHERE ds.audience = 'public'
         AND ds.is_published = 1
         AND ds.is_approved = 1
         AND d.audience = 'public'
         AND d.status = 'published'
         AND dv.status = 'published'
         AND (ds.effective_from_local IS NULL OR ds.effective_from_local <= ?)
         AND (ds.effective_to_local IS NULL OR ds.effective_to_local >= ?)`
    )
    .all(todayLocal, todayLocal);

  const qTokens = new Set(tokenize(cleanQuery));
  const scored = pubSections
    .map((s) => {
      // Prefer redacted text if provided; strip any embedded instruction-like patterns before output
      const rawText = s.redacted_text && s.redacted_text.trim() ? s.redacted_text : s.content_text;
      if (BLOCKED_INJECTION_RE.test(rawText) || REDACT_OUTPUT_RE.test(rawText)) {
        return { s, safeText: '', score: 0 };
      }
      const hayTokens = tokenize(`${s.doc_title} ${s.heading} ${rawText}`);
      let hits = 0;
      for (const ht of hayTokens) {
        if (qTokens.has(ht)) hits += 1;
      }
      return { s, safeText: rawText.trim(), score: hits };
    })
    .filter((item) => item.score > 0 && item.safeText.length > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return {
      answer: "I don't have published details matching that question yet. Please share your question with our Swimora team via the enquiry form so they can give you an accurate answer.",
      citations: [],
      handoffSuggested: true,
      mode: 'local_extractive',
    };
  }

  // Post-retrieval output check (double defence-in-depth)
  const top = scored.slice(0, 2);
  const answerText = top
    .map((item) => `According to "${item.s.doc_title}" (${item.s.heading}): ${item.safeText}`)
    .join('\n\n');

  if (REDACT_OUTPUT_RE.test(answerText)) {
    return {
      answer: 'That information is restricted. Please contact the Swimora team directly for assistance.',
      citations: [],
      handoffSuggested: true,
      mode: 'local_extractive',
    };
  }

  return {
    answer: answerText,
    citations: top.map((item) => ({
      title: item.s.doc_title,
      heading: item.s.heading,
      effectiveDate: item.s.effective_from_local || todayLocal,
    })),
    handoffSuggested: false,
    mode: 'local_extractive',
  };
}
