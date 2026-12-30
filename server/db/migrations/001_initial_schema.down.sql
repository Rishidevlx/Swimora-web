-- Rollback migration 001 (SwimoraERP)
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS document_sections;
DROP TABLE IF EXISTS document_versions;
DROP TABLE IF EXISTS documents;

DROP TABLE IF EXISTS scheduled_jobs;
DROP TABLE IF EXISTS webhook_inbox;
DROP TABLE IF EXISTS delivery_attempts;
DROP TABLE IF EXISTS outbox_messages;
DROP TABLE IF EXISTS whatsapp_templates;

DROP TABLE IF EXISTS payment_reversals;
DROP TABLE IF EXISTS payment_allocations;
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS provider_orders;
DROP TABLE IF EXISTS charges;

DROP TABLE IF EXISTS attendance_records;
DROP TABLE IF EXISTS scan_attempts;
DROP TABLE IF EXISTS member_passes;
DROP TABLE IF EXISTS member_allocations;
DROP TABLE IF EXISTS membership_terms;

DROP TABLE IF EXISTS resource_reservations;
DROP TABLE IF EXISTS corporate_requests;
DROP TABLE IF EXISTS closures;
DROP TABLE IF EXISTS dated_sessions;
DROP TABLE IF EXISTS batches;
DROP TABLE IF EXISTS pool_resources;
DROP TABLE IF EXISTS trainers;
DROP TABLE IF EXISTS fee_versions;
DROP TABLE IF EXISTS plans;

DROP TABLE IF EXISTS consultations;
DROP TABLE IF EXISTS enquiry_history;
DROP TABLE IF EXISTS enquiries;
DROP TABLE IF EXISTS programmes;
DROP TABLE IF EXISTS contact_member_relationships;
DROP TABLE IF EXISTS members;
DROP TABLE IF EXISTS contacts;

DROP TABLE IF EXISTS audit_events;
DROP TABLE IF EXISTS system_settings;
DROP TABLE IF EXISTS setup_tokens;
DROP TABLE IF EXISTS staff_invitations;
DROP TABLE IF EXISTS staff_sessions;
DROP TABLE IF EXISTS user_roles;
DROP TABLE IF EXISTS role_permissions;
DROP TABLE IF EXISTS roles;
DROP TABLE IF EXISTS users;

DELETE FROM schema_migrations WHERE version = '001_initial_schema';

PRAGMA foreign_keys = ON;
