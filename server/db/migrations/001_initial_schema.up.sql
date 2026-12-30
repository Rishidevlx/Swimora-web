-- Swimora Website & Pool Operations ERP — Initial Relational Schema (001)
-- All event instants stored as UTC ISO-8601 TEXT.
-- All facility dates stored as local YYYY-MM-DD (Asia/Kolkata).
-- All monetary amounts stored as integer minor units (INR paise).

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at_utc TEXT NOT NULL
);

-- =========================================================================
-- 1. IDENTITY, RBAC, SESSIONS, SETTINGS & AUDIT
-- =========================================================================

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  token_version INTEGER NOT NULL DEFAULT 1,
  last_login_at_utc TEXT,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  description TEXT,
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  is_protected INTEGER NOT NULL DEFAULT 0 CHECK (is_protected IN (0, 1)),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  id TEXT PRIMARY KEY,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('read', 'create', 'edit', 'archive', 'approve', 'export', 'configure')),
  scope TEXT NOT NULL CHECK (scope IN ('own', 'assigned', 'all')),
  UNIQUE (role_id, module, action)
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  assigned_by TEXT REFERENCES users(id),
  assigned_at_utc TEXT NOT NULL,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS staff_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_version INTEGER NOT NULL,
  expires_at_utc TEXT NOT NULL,
  revoked_at_utc TEXT,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff_invitations (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  full_name TEXT NOT NULL,
  role_id TEXT NOT NULL REFERENCES roles(id),
  token_hash TEXT NOT NULL UNIQUE,
  invited_by TEXT REFERENCES users(id),
  expires_at_utc TEXT NOT NULL,
  accepted_at_utc TEXT,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS setup_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at_utc TEXT NOT NULL,
  used_at_utc TEXT,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  is_secret INTEGER NOT NULL DEFAULT 0 CHECK (is_secret IN (0, 1)),
  updated_by TEXT REFERENCES users(id),
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id),
  actor_email TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  reason TEXT,
  before_json TEXT,
  after_json TEXT,
  ip_address TEXT,
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_events(created_at_utc DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_events(entity_type, entity_id);

-- =========================================================================
-- 2. PEOPLE, GUARDIANS, MEMBERS, ENQUIRIES & CONSULTATIONS
-- =========================================================================

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT COLLATE NOCASE,
  whatsapp_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (whatsapp_opt_in IN (0, 1)),
  follow_up_consent INTEGER NOT NULL DEFAULT 1 CHECK (follow_up_consent IN (0, 1)),
  consent_updated_at_utc TEXT,
  notes TEXT,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contacts_phone ON contacts(phone);
CREATE INDEX IF NOT EXISTS idx_contacts_email ON contacts(email);

CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  member_code TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  date_of_birth_local TEXT,
  learner_age INTEGER,
  gender TEXT,
  experience_level TEXT DEFAULT 'Beginner',
  medical_notes TEXT,
  is_minor INTEGER NOT NULL DEFAULT 0 CHECK (is_minor IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'paused', 'archived')),
  whatsapp_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (whatsapp_opt_in IN (0, 1)),
  merged_into_member_id TEXT REFERENCES members(id),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_members_status ON members(status);
CREATE INDEX IF NOT EXISTS idx_members_name ON members(full_name);

CREATE TABLE IF NOT EXISTS contact_member_relationships (
  id TEXT PRIMARY KEY,
  contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL CHECK (relationship_type IN ('self', 'guardian', 'payer', 'guardian_and_payer', 'emergency')),
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  created_at_utc TEXT NOT NULL,
  UNIQUE (contact_id, member_id, relationship_type)
);

CREATE TABLE IF NOT EXISTS programmes (
  id TEXT PRIMARY KEY,
  source_code TEXT,
  slug TEXT NOT NULL UNIQUE,
  short_title TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle_tagline TEXT,
  discovery_summary TEXT,
  description_json TEXT NOT NULL DEFAULT '[]',
  learning_focus_json TEXT NOT NULL DEFAULT '[]',
  audience_label TEXT,
  level_label TEXT,
  suitability_notes TEXT,
  requires_coach_assessment INTEGER NOT NULL DEFAULT 0 CHECK (requires_coach_assessment IN (0, 1)),
  enquiry_programme_id TEXT NOT NULL,
  pillar_id TEXT,
  image_url TEXT,
  image_alt TEXT,
  is_published INTEGER NOT NULL DEFAULT 1 CHECK (is_published IN (0, 1)),
  fee_policy TEXT NOT NULL DEFAULT 'team_confirmed' CHECK (fee_policy IN ('team_confirmed', 'public_approved')),
  content_version INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT REFERENCES users(id),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS enquiries (
  id TEXT PRIMARY KEY,
  reference_id TEXT NOT NULL UNIQUE,
  client_submission_id TEXT NOT NULL UNIQUE,
  contact_id TEXT REFERENCES contacts(id),
  full_name TEXT NOT NULL,
  is_child_enquiry INTEGER NOT NULL DEFAULT 0 CHECK (is_child_enquiry IN (0, 1)),
  guardian_name TEXT,
  contact_number TEXT NOT NULL,
  email TEXT,
  learner_age INTEGER,
  programme_id TEXT NOT NULL,
  experience_level TEXT,
  preferred_session TEXT,
  preferred_time_window TEXT,
  preferred_coaching_format TEXT,
  source_page TEXT DEFAULT '/',
  message TEXT,
  follow_up_consent INTEGER NOT NULL DEFAULT 1 CHECK (follow_up_consent IN (0, 1)),
  whatsapp_consent INTEGER NOT NULL DEFAULT 0 CHECK (whatsapp_consent IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'assigned', 'callback_due', 'booked', 'converted', 'closed')),
  owner_user_id TEXT REFERENCES users(id),
  next_follow_up_at_utc TEXT,
  converted_member_id TEXT REFERENCES members(id),
  merged_into_enquiry_id TEXT REFERENCES enquiries(id),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries(status);
CREATE INDEX IF NOT EXISTS idx_enquiries_owner ON enquiries(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_enquiries_programme ON enquiries(programme_id);
CREATE INDEX IF NOT EXISTS idx_enquiries_created ON enquiries(created_at_utc DESC);

CREATE TABLE IF NOT EXISTS enquiry_history (
  id TEXT PRIMARY KEY,
  enquiry_id TEXT NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  note TEXT NOT NULL,
  meta_json TEXT,
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_enquiry_history_enq ON enquiry_history(enquiry_id, created_at_utc DESC);

CREATE TABLE IF NOT EXISTS consultations (
  id TEXT PRIMARY KEY,
  enquiry_id TEXT REFERENCES enquiries(id),
  provider TEXT NOT NULL DEFAULT 'calendly',
  provider_event_type TEXT,
  provider_event_uri TEXT UNIQUE,
  provider_invitee_uri TEXT UNIQUE,
  rescheduled_from_invitee_uri TEXT,
  rescheduled_to_invitee_uri TEXT,
  invitee_name TEXT,
  invitee_email TEXT,
  starts_at_utc TEXT,
  ends_at_utc TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'rescheduled_cancelled', 'cancelled', 'completed', 'needs_review')),
  external_ref TEXT,
  raw_meta_json TEXT,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_consultations_enquiry ON consultations(enquiry_id);
CREATE INDEX IF NOT EXISTS idx_consultations_status ON consultations(status);

-- =========================================================================
-- 3. PLANS, FEE VERSIONS, TRAINERS, RESOURCES, BATCHES, SESSIONS & CORPORATE
-- =========================================================================

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  programme_id TEXT NOT NULL REFERENCES programmes(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  sessions_per_week INTEGER,
  coaching_format TEXT NOT NULL DEFAULT 'Group',
  renewal_rule TEXT NOT NULL DEFAULT 'manual',
  terms_summary TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'inactive', 'archived')),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fee_versions (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE RESTRICT,
  version_number INTEGER NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  billing_unit TEXT NOT NULL DEFAULT 'per term',
  effective_from_local TEXT NOT NULL,
  effective_to_local TEXT,
  is_public INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0, 1)),
  approval_status TEXT NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft', 'proposed', 'approved', 'retired')),
  proposed_by TEXT REFERENCES users(id),
  approved_by TEXT REFERENCES users(id),
  approved_at_utc TEXT,
  notes TEXT,
  created_at_utc TEXT NOT NULL,
  UNIQUE (plan_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_fee_versions_plan ON fee_versions(plan_id, approval_status);

CREATE TABLE IF NOT EXISTS trainers (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE REFERENCES users(id),
  display_name TEXT NOT NULL,
  specialty TEXT,
  public_bio TEXT,
  private_phone TEXT,
  internal_notes TEXT,
  is_public_profile INTEGER NOT NULL DEFAULT 1 CHECK (is_public_profile IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pool_resources (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('pool_area', 'lane')),
  parent_resource_id TEXT REFERENCES pool_resources(id),
  max_swimmers INTEGER NOT NULL CHECK (max_swimmers > 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  programme_id TEXT NOT NULL REFERENCES programmes(id),
  plan_id TEXT REFERENCES plans(id),
  trainer_id TEXT REFERENCES trainers(id),
  resource_id TEXT REFERENCES pool_resources(id),
  slot_group TEXT NOT NULL CHECK (slot_group IN ('Morning', 'Afternoon', 'Evening')),
  days_of_week_json TEXT NOT NULL,
  start_time_local TEXT NOT NULL,
  end_time_local TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  is_public INTEGER NOT NULL DEFAULT 1 CHECK (is_public IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_batches_trainer ON batches(trainer_id);
CREATE INDEX IF NOT EXISTS idx_batches_programme ON batches(programme_id);

CREATE TABLE IF NOT EXISTS dated_sessions (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  session_date_local TEXT NOT NULL,
  start_time_local TEXT NOT NULL,
  end_time_local TEXT NOT NULL,
  starts_at_utc TEXT NOT NULL,
  ends_at_utc TEXT NOT NULL,
  trainer_id TEXT REFERENCES trainers(id),
  resource_id TEXT REFERENCES pool_resources(id),
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled', 'completed')),
  cancel_reason TEXT,
  created_at_utc TEXT NOT NULL,
  UNIQUE (batch_id, session_date_local)
);
CREATE INDEX IF NOT EXISTS idx_dated_sessions_date ON dated_sessions(session_date_local);
CREATE INDEX IF NOT EXISTS idx_dated_sessions_trainer ON dated_sessions(trainer_id);

CREATE TABLE IF NOT EXISTS closures (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  resource_id TEXT REFERENCES pool_resources(id),
  closure_date_local TEXT NOT NULL,
  start_time_local TEXT NOT NULL,
  end_time_local TEXT NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  created_by TEXT REFERENCES users(id),
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_closures_date ON closures(closure_date_local);

CREATE TABLE IF NOT EXISTS corporate_requests (
  id TEXT PRIMARY KEY,
  reference_id TEXT NOT NULL UNIQUE,
  organisation_name TEXT NOT NULL,
  coordinator_name TEXT NOT NULL,
  coordinator_phone TEXT NOT NULL,
  coordinator_email TEXT,
  group_size INTEGER NOT NULL CHECK (group_size > 0),
  requested_date_local TEXT NOT NULL,
  start_time_local TEXT NOT NULL,
  end_time_local TEXT NOT NULL,
  resource_id TEXT REFERENCES pool_resources(id),
  trainer_id TEXT REFERENCES trainers(id),
  exclusive_use INTEGER NOT NULL DEFAULT 1 CHECK (exclusive_use IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'held', 'confirmed', 'cancelled', 'completed')),
  hold_expires_at_utc TEXT,
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'staff' CHECK (source IN ('public', 'staff')),
  created_by TEXT REFERENCES users(id),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_corp_date ON corporate_requests(requested_date_local);
CREATE INDEX IF NOT EXISTS idx_corp_status ON corporate_requests(status);

CREATE TABLE IF NOT EXISTS resource_reservations (
  id TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL REFERENCES pool_resources(id),
  reservation_type TEXT NOT NULL CHECK (reservation_type IN ('session', 'corporate_event', 'closure')),
  dated_session_id TEXT REFERENCES dated_sessions(id) ON DELETE CASCADE,
  corporate_request_id TEXT REFERENCES corporate_requests(id) ON DELETE CASCADE,
  closure_id TEXT REFERENCES closures(id) ON DELETE CASCADE,
  reservation_date_local TEXT NOT NULL,
  start_time_local TEXT NOT NULL,
  end_time_local TEXT NOT NULL,
  exclusive_use INTEGER NOT NULL DEFAULT 0 CHECK (exclusive_use IN (0, 1)),
  seats_reserved INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('held', 'active', 'released')),
  hold_expires_at_utc TEXT,
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_resv_date_resource ON resource_reservations(reservation_date_local, resource_id, status);

-- =========================================================================
-- 4. MEMBERSHIP TERMS, ALLOCATIONS, PASSES, SCANS & ATTENDANCE
-- =========================================================================

CREATE TABLE IF NOT EXISTS membership_terms (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE RESTRICT,
  fee_version_id TEXT NOT NULL REFERENCES fee_versions(id) ON DELETE RESTRICT,
  payer_contact_id TEXT REFERENCES contacts(id),
  agreed_amount_minor INTEGER NOT NULL CHECK (agreed_amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  agreed_terms_snapshot TEXT,
  start_date_local TEXT NOT NULL,
  end_date_local TEXT NOT NULL,
  previous_term_id TEXT REFERENCES membership_terms(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'paused', 'expired', 'renewed', 'cancelled')),
  exception_reason TEXT,
  approved_by TEXT REFERENCES users(id),
  created_by TEXT REFERENCES users(id),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL,
  CHECK (end_date_local >= start_date_local)
);
CREATE INDEX IF NOT EXISTS idx_terms_member ON membership_terms(member_id);
CREATE INDEX IF NOT EXISTS idx_terms_end_date ON membership_terms(end_date_local, status);

CREATE TABLE IF NOT EXISTS member_allocations (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  membership_term_id TEXT NOT NULL REFERENCES membership_terms(id) ON DELETE RESTRICT,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE RESTRICT,
  effective_from_local TEXT NOT NULL,
  effective_to_local TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended', 'cancelled')),
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alloc_batch_status ON member_allocations(batch_id, status);
CREATE INDEX IF NOT EXISTS idx_alloc_member ON member_allocations(member_id, status);

CREATE TABLE IF NOT EXISTS member_passes (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'replaced')),
  issued_at_utc TEXT NOT NULL,
  issued_by TEXT REFERENCES users(id),
  revoked_at_utc TEXT,
  revoked_reason TEXT,
  replaced_by_pass_id TEXT REFERENCES member_passes(id)
);
CREATE INDEX IF NOT EXISTS idx_passes_member ON member_passes(member_id, status);

CREATE TABLE IF NOT EXISTS scan_attempts (
  id TEXT PRIMARY KEY,
  pass_token_prefix TEXT,
  pass_id TEXT REFERENCES member_passes(id),
  member_id TEXT REFERENCES members(id),
  dated_session_id TEXT REFERENCES dated_sessions(id),
  batch_id TEXT REFERENCES batches(id),
  scanned_at_utc TEXT NOT NULL,
  local_date TEXT NOT NULL,
  local_time TEXT NOT NULL,
  membership_status_snapshot TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('accepted', 'expired_flagged', 'inactive_flagged', 'duplicate', 'unknown_or_replaced', 'wrong_batch', 'offline_exception', 'override_accepted', 'denied')),
  reason TEXT,
  needs_review INTEGER NOT NULL DEFAULT 0 CHECK (needs_review IN (0, 1)),
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at_utc TEXT,
  review_note TEXT,
  scanned_by TEXT REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_scans_date ON scan_attempts(local_date, outcome);
CREATE INDEX IF NOT EXISTS idx_scans_review ON scan_attempts(needs_review);

CREATE TABLE IF NOT EXISTS attendance_records (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  dated_session_id TEXT NOT NULL REFERENCES dated_sessions(id) ON DELETE RESTRICT,
  batch_id TEXT NOT NULL REFERENCES batches(id),
  membership_term_id TEXT REFERENCES membership_terms(id),
  scan_attempt_id TEXT REFERENCES scan_attempts(id),
  attendance_date_local TEXT NOT NULL,
  check_in_at_utc TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'excused', 'corrected_absent')),
  source TEXT NOT NULL CHECK (source IN ('qr_scan', 'manual_override', 'trainer_roster')),
  recorded_by TEXT REFERENCES users(id),
  previous_status TEXT,
  correction_reason TEXT,
  corrected_by TEXT REFERENCES users(id),
  corrected_at_utc TEXT,
  UNIQUE (member_id, dated_session_id)
);
CREATE INDEX IF NOT EXISTS idx_att_date ON attendance_records(attendance_date_local);
CREATE INDEX IF NOT EXISTS idx_att_batch ON attendance_records(batch_id, attendance_date_local);

-- =========================================================================
-- 5. FINANCE LEDGER (INTEGER INR PAISE)
-- =========================================================================

CREATE TABLE IF NOT EXISTS charges (
  id TEXT PRIMARY KEY,
  charge_number TEXT NOT NULL UNIQUE,
  member_id TEXT NOT NULL REFERENCES members(id),
  payer_contact_id TEXT REFERENCES contacts(id),
  membership_term_id TEXT REFERENCES membership_terms(id),
  fee_version_id TEXT REFERENCES fee_versions(id),
  description TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  due_date_local TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partial', 'paid', 'void')),
  created_by TEXT REFERENCES users(id),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_charges_member ON charges(member_id);
CREATE INDEX IF NOT EXISTS idx_charges_status ON charges(status);

CREATE TABLE IF NOT EXISTS provider_orders (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_order_id TEXT NOT NULL UNIQUE,
  provider_account_id TEXT,
  charge_id TEXT NOT NULL REFERENCES charges(id),
  expected_amount_minor INTEGER NOT NULL CHECK (expected_amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  checkout_url TEXT,
  hold_expires_at_utc TEXT,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'captured', 'failed', 'expired', 'mismatch', 'late_capture_review')),
  created_by TEXT REFERENCES users(id),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  receipt_number TEXT NOT NULL UNIQUE,
  payer_contact_id TEXT REFERENCES contacts(id),
  member_id TEXT REFERENCES members(id),
  method TEXT NOT NULL CHECK (method IN ('cash', 'bank_transfer', 'upi_manual', 'card_manual', 'razorpay_online', 'other')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  reference_no TEXT,
  provider TEXT,
  provider_order_id TEXT,
  provider_payment_id TEXT UNIQUE,
  received_date_local TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'captured' CHECK (status IN ('captured', 'reversed', 'partially_reversed')),
  notes TEXT,
  recorded_by TEXT REFERENCES users(id),
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(received_date_local);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  charge_id TEXT NOT NULL REFERENCES charges(id) ON DELETE RESTRICT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  created_at_utc TEXT NOT NULL,
  UNIQUE (payment_id, charge_id)
);

CREATE TABLE IF NOT EXISTS payment_reversals (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'rejected')),
  requested_by TEXT NOT NULL REFERENCES users(id),
  requested_at_utc TEXT NOT NULL,
  approved_by TEXT REFERENCES users(id),
  approved_at_utc TEXT,
  decision_note TEXT
);

-- =========================================================================
-- 6. WHATSAPP, OUTBOX, WEBHOOK INBOX & SCHEDULED JOBS
-- =========================================================================

CREATE TABLE IF NOT EXISTS whatsapp_templates (
  id TEXT PRIMARY KEY,
  template_key TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  provider_template_name TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  body_template TEXT NOT NULL,
  variables_json TEXT NOT NULL DEFAULT '[]',
  is_approved INTEGER NOT NULL DEFAULT 1 CHECK (is_approved IN (0, 1)),
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outbox_messages (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL DEFAULT 'whatsapp',
  template_key TEXT NOT NULL,
  recipient_phone TEXT,
  recipient_contact_id TEXT REFERENCES contacts(id),
  recipient_member_id TEXT REFERENCES members(id),
  related_term_id TEXT REFERENCES membership_terms(id),
  related_charge_id TEXT REFERENCES charges(id),
  variables_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'suppressed', 'cancelled')),
  suppression_reason TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  next_attempt_at_utc TEXT NOT NULL,
  provider_message_id TEXT,
  last_error TEXT,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbox_status_next ON outbox_messages(status, next_attempt_at_utc);

CREATE TABLE IF NOT EXISTS delivery_attempts (
  id TEXT PRIMARY KEY,
  outbox_message_id TEXT NOT NULL REFERENCES outbox_messages(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  provider_mode TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('sent', 'failed', 'suppressed')),
  provider_message_id TEXT,
  error_message TEXT,
  triggered_by_user_id TEXT REFERENCES users(id),
  retry_reason TEXT,
  attempted_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_inbox (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  signature_valid INTEGER NOT NULL DEFAULT 0 CHECK (signature_valid IN (0, 1)),
  payload_raw TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed', 'ignored_stale', 'needs_review', 'rejected', 'failed')),
  processing_note TEXT,
  received_at_utc TEXT NOT NULL,
  processed_at_utc TEXT,
  UNIQUE (provider, external_event_id)
);
CREATE INDEX IF NOT EXISTS idx_webhook_provider ON webhook_inbox(provider, status);

CREATE TABLE IF NOT EXISTS scheduled_jobs (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  run_at_utc TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'cancelled', 'skipped')),
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

-- =========================================================================
-- 7. AI KNOWLEDGE DOCUMENTS, VERSIONS & APPROVED SECTIONS
-- =========================================================================

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'private' CHECK (audience IN ('private', 'staff', 'public')),
  access_class TEXT NOT NULL DEFAULT 'confidential' CHECK (access_class IN ('confidential', 'internal', 'public')),
  owner_user_id TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'reviewed', 'published', 'expired', 'archived')),
  current_version_id TEXT,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  storage_path TEXT NOT NULL,
  sha256_hash TEXT NOT NULL,
  extracted_text TEXT NOT NULL DEFAULT '',
  effective_from_local TEXT,
  effective_to_local TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'reviewed', 'published', 'expired', 'archived')),
  reviewed_by TEXT REFERENCES users(id),
  approved_by TEXT REFERENCES users(id),
  approved_at_utc TEXT,
  created_at_utc TEXT NOT NULL,
  UNIQUE (document_id, version_number)
);

CREATE TABLE IF NOT EXISTS document_sections (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL REFERENCES document_versions(id) ON DELETE CASCADE,
  section_index INTEGER NOT NULL,
  heading TEXT NOT NULL,
  page_number INTEGER,
  content_text TEXT NOT NULL,
  redacted_text TEXT,
  audience TEXT NOT NULL DEFAULT 'private' CHECK (audience IN ('private', 'staff', 'public')),
  is_approved INTEGER NOT NULL DEFAULT 0 CHECK (is_approved IN (0, 1)),
  is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0, 1)),
  effective_from_local TEXT,
  effective_to_local TEXT,
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_doc_sections_pub ON document_sections(audience, is_published, is_approved);
