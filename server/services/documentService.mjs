import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HttpError, withImmediateTransaction } from '../db/connection.mjs';
import { writeAuditEvent } from './authService.mjs';
import { nowUtcIso, toIstDateString } from '../utils/timezone.mjs';

const ALLOWED_EXTENSIONS = new Set(['.txt', '.md', '.pdf', '.docx']);
const PRIVATE_STORAGE_DIR = resolve(process.env.SWIMORA_STORAGE_DIR || join(process.cwd(), 'storage', 'private'));

/**
 * Simple deterministic section splitter preserving headings/pages for provenance.
 * Treats all uploaded document text purely as untrusted reference text.
 */
function extractSectionsFromText(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) return [{ heading: 'Document Content', pageNumber: 1, contentText: '(No text extracted)' }];

  const blocks = text.split(/\n(?=#{1,3}\s|---\s*Page\s+\d+)/i);
  const sections = [];
  let idx = 1;
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const lines = trimmed.split('\n');
    const headingLine = lines[0].replace(/^#{1,3}\s*/, '').trim();
    const isHeading = lines[0].startsWith('#') || /^---\s*Page\s+\d+/i.test(lines[0]);
    const body = isHeading ? lines.slice(1).join('\n').trim() : trimmed;
    if (!body && !headingLine) continue;
    sections.push({
      sectionIndex: idx++,
      heading: isHeading ? headingLine.slice(0, 120) : `Section ${idx - 1}`,
      pageNumber: Math.ceil(idx / 3),
      contentText: body || headingLine,
    });
  }
  return sections.length ? sections : [{ sectionIndex: 1, heading: 'Document Content', pageNumber: 1, contentText: text }];
}

export function listDocuments(db) {
  const docs = db.prepare('SELECT * FROM documents ORDER BY updated_at_utc DESC').all();
  const verStmt = db.prepare('SELECT * FROM document_versions WHERE document_id = ? ORDER BY version_number DESC');
  const secStmt = db.prepare('SELECT * FROM document_sections WHERE version_id = ? ORDER BY section_index ASC');

  return docs.map((d) => {
    const versions = verStmt.all(d.id).map((v) => ({
      id: v.id,
      versionNumber: v.version_number,
      sha256Hash: v.sha256_hash,
      effectiveFromLocal: v.effective_from_local,
      effectiveToLocal: v.effective_to_local,
      status: v.status,
      approvedAtUtc: v.approved_at_utc,
      createdAtUtc: v.created_at_utc,
      sections: secStmt.all(v.id),
    }));
    return {
      id: d.id,
      title: d.title,
      fileName: d.file_name,
      mimeType: d.mime_type,
      audience: d.audience,
      accessClass: d.access_class,
      status: d.status,
      currentVersionId: d.current_version_id,
      createdAtUtc: d.created_at_utc,
      updatedAtUtc: d.updated_at_utc,
      versions,
    };
  });
}

/**
 * Uploads a document to private storage (outside public/ and dist/).
 * Always defaults to audience = 'private', access_class = 'confidential', status = 'draft'.
 */
export function uploadDocument(db, { actor, title, fileName, mimeType = 'text/plain', contentText = '', effectiveFromLocal = toIstDateString(), effectiveToLocal = null }) {
  const cleanTitle = String(title || '').trim();
  const cleanFile = String(fileName || 'document.txt').trim();
  if (cleanTitle.length < 2) throw new HttpError(400, 'Document title is required.');

  const ext = cleanFile.slice(cleanFile.lastIndexOf('.')).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new HttpError(400, `Unsupported file type. Allowed: ${[...ALLOWED_EXTENSIONS].join(', ')}`);
  }

  mkdirSync(PRIVATE_STORAGE_DIR, { recursive: true });
  const docId = randomUUID();
  const verId = randomUUID();
  const storageFile = `${verId}${ext}`;
  const fullPath = join(PRIVATE_STORAGE_DIR, storageFile);
  const contentBuf = Buffer.from(String(contentText || ''), 'utf8');
  writeFileSync(fullPath, contentBuf);
  const sha256 = createHash('sha256').update(contentBuf).digest('hex');

  const sections = extractSectionsFromText(contentText);
  const now = nowUtcIso();

  withImmediateTransaction(db, () => {
    db.prepare(
      `INSERT INTO documents (id, title, file_name, mime_type, audience, access_class, owner_user_id, status, current_version_id, created_at_utc, updated_at_utc)
       VALUES (?, ?, ?, ?, 'private', 'confidential', ?, 'draft', ?, ?, ?)`
    ).run(docId, cleanTitle, cleanFile, mimeType, actor.id, verId, now, now);

    db.prepare(
      `INSERT INTO document_versions (id, document_id, version_number, storage_path, sha256_hash, extracted_text, effective_from_local, effective_to_local, status, created_at_utc)
       VALUES (?, ?, 1, ?, ?, ?, ?, ?, 'draft', ?)`
    ).run(verId, docId, storageFile, sha256, String(contentText || ''), effectiveFromLocal, effectiveToLocal, now);

    const insSec = db.prepare(
      `INSERT INTO document_sections
        (id, document_id, version_id, section_index, heading, page_number, content_text, audience, is_approved, is_published, effective_from_local, effective_to_local, created_at_utc)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'private', 0, 0, ?, ?, ?)`
    );
    for (const s of sections) {
      insSec.run(randomUUID(), docId, verId, s.sectionIndex, s.heading, s.pageNumber, s.contentText, effectiveFromLocal, effectiveToLocal, now);
    }

    writeAuditEvent(db, {
      actor,
      action: 'document.uploaded_private',
      entityType: 'document',
      entityId: docId,
      reason: 'Uploaded as private/draft by default',
      after: { fileName: cleanFile, sectionsCount: sections.length, sha256 },
    });
  });

  return listDocuments(db).find((d) => d.id === docId);
}

export function updateDocumentSection(db, { actor, sectionId, redactedText, audience }) {
  const sec = db.prepare('SELECT * FROM document_sections WHERE id = ?').get(sectionId);
  if (!sec) throw new HttpError(404, 'Document section not found.');
  const nextAudience = ['private', 'staff', 'public'].includes(audience) ? audience : sec.audience;
  // Content role cannot publish directly; audience change resets publish flag until Super Admin approves
  db.prepare(
    `UPDATE document_sections SET redacted_text = ?, audience = ?, is_published = 0, is_approved = 0 WHERE id = ?`
  ).run(redactedText ?? sec.redacted_text, nextAudience, sectionId);
  writeAuditEvent(db, {
    actor,
    action: 'document_section.reviewed',
    entityType: 'document_section',
    entityId: sectionId,
    after: { audience: nextAudience, hasRedaction: Boolean(redactedText) },
  });
  return db.prepare('SELECT * FROM document_sections WHERE id = ?').get(sectionId);
}

export function publishDocument(db, { actor, documentId, approveSectionIds = null }) {
  if (!actor.isSuperAdmin) {
    throw new HttpError(403, 'Only Super Admin may approve and publish AI knowledge sections.');
  }
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId);
  if (!doc) throw new HttpError(404, 'Document not found.');
  const now = nowUtcIso();

  withImmediateTransaction(db, () => {
    const sections = db.prepare('SELECT * FROM document_sections WHERE version_id = ?').all(doc.current_version_id);
    const targetIds = Array.isArray(approveSectionIds) ? new Set(approveSectionIds) : null;
    let publishedPublic = 0;

    for (const s of sections) {
      const shouldApprove = targetIds ? targetIds.has(s.id) : s.audience === 'public';
      if (shouldApprove && s.audience === 'public') {
        db.prepare('UPDATE document_sections SET is_approved = 1, is_published = 1 WHERE id = ?').run(s.id);
        publishedPublic += 1;
      }
    }

    if (publishedPublic > 0) {
      db.prepare("UPDATE documents SET status = 'published', audience = 'public', access_class = 'public', updated_at_utc = ? WHERE id = ?").run(now, doc.id);
      db.prepare("UPDATE document_versions SET status = 'published', approved_by = ?, approved_at_utc = ? WHERE id = ?").run(actor.id, now, doc.current_version_id);
    }

    writeAuditEvent(db, {
      actor,
      action: 'document.published',
      entityType: 'document',
      entityId: doc.id,
      after: { publishedPublicSections: publishedPublic },
    });
  });

  return listDocuments(db).find((d) => d.id === documentId);
}

export function archiveDocument(db, { actor, documentId, reason = 'Archived by staff' }) {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId);
  if (!doc) throw new HttpError(404, 'Document not found.');
  const now = nowUtcIso();

  withImmediateTransaction(db, () => {
    db.prepare("UPDATE documents SET status = 'archived', updated_at_utc = ? WHERE id = ?").run(now, doc.id);
    db.prepare("UPDATE document_versions SET status = 'archived' WHERE document_id = ?").run(doc.id);
    db.prepare('UPDATE document_sections SET is_published = 0, is_approved = 0 WHERE document_id = ?').run(doc.id);
    writeAuditEvent(db, {
      actor,
      action: 'document.archived',
      entityType: 'document',
      entityId: doc.id,
      reason,
    });
  });

  return { ok: true, id: doc.id, status: 'archived' };
}
