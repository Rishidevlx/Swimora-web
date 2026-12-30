import { useState, useEffect, useCallback } from 'react';
import type { FC, FormEvent } from 'react';
import { Upload, Archive, CheckCircle2, RefreshCw } from 'lucide-react';
import { can, erpFetch, type StaffUser } from '../api';

interface DocSection {
  id: string;
  heading: string;
  content_text: string;
  redacted_text: string | null;
  audience: string;
  is_approved: number;
  is_published: number;
}

interface DocItem {
  id: string;
  title: string;
  fileName: string;
  audience: string;
  accessClass: string;
  status: string;
  versions: Array<{ id: string; versionNumber: number; sha256Hash: string; effectiveFromLocal: string | null; sections: DocSection[] }>;
}

export const DocumentsPage: FC<{ user: StaffUser }> = ({ user }) => {
  const [docs, setDocs] = useState<DocItem[]>([]);
  const [title, setTitle] = useState('');
  const [fileName, setFileName] = useState('programme-update.md');
  const [contentText, setContentText] = useState('');
  const [testQuery, setTestQuery] = useState('');
  const [testAnswer, setTestAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setDocs((await erpFetch<{ documents: DocItem[] }>('/api/staff/documents')).documents); }
    catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await erpFetch('/api/staff/documents', {
        method: 'POST',
        body: JSON.stringify({ title, fileName, contentText }),
      });
      setTitle('');
      setContentText('');
      setNotice('Uploaded to private storage as draft/confidential by default.');
      await load();
    } catch (err) { setError((err as Error).message); }
  };

  const handleArchive = async (docId: string) => {
    try {
      await erpFetch(`/api/staff/documents/${docId}/archive`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Archived via Documents manager' }),
      });
      setNotice('Document archived and removed from public retrieval immediately.');
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  const handlePublish = async (docId: string) => {
    try {
      await erpFetch(`/api/staff/documents/${docId}/publish`, { method: 'POST', body: JSON.stringify({}) });
      setNotice('Approved public sections published.');
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  const handleTestAi = async (e: FormEvent) => {
    e.preventDefault();
    const res = await erpFetch<{ answer: string }>('/api/public/assistant', {
      method: 'POST',
      body: JSON.stringify({ query: testQuery }),
    });
    setTestAnswer(res.answer);
  };

  return (
    <div>
      <div className="erp-page-head">
        <div>
          <h2 className="erp-page-title">Documents &amp; AI knowledge</h2>
          <p className="erp-page-sub">All uploads default to private/confidential. Only explicitly approved public sections enter public retrieval.</p>
        </div>
        <button type="button" className="erp-btn erp-btn-outline" onClick={() => void load()}><RefreshCw size={15} aria-hidden="true" /><span>Refresh</span></button>
      </div>

      {error && <div className="erp-alert erp-alert-err">{error}</div>}
      {notice && <div className="erp-alert erp-alert-ok">{notice}</div>}

      <div className="erp-grid-2" style={{ marginBottom: 16 }}>
        {can(user, 'documents', 'create') && (
          <div className="erp-card">
            <h3 style={{ fontSize: '1.02rem', marginBottom: 10 }}>Upload Private Document</h3>
            <form onSubmit={handleUpload}>
              <div className="erp-field"><label htmlFor="doc-title">Title *</label><input id="doc-title" className="erp-input" value={title} onChange={(e) => setTitle(e.target.value)} required /></div>
              <div className="erp-field"><label htmlFor="doc-file">File name (.md, .txt, .pdf, .docx)</label><input id="doc-file" className="erp-input" value={fileName} onChange={(e) => setFileName(e.target.value)} required /></div>
              <div className="erp-field"><label htmlFor="doc-text">Document text for extraction preview</label><textarea id="doc-text" className="erp-textarea" value={contentText} onChange={(e) => setContentText(e.target.value)} required /></div>
              <button type="submit" className="erp-btn erp-btn-aqua"><Upload size={15} aria-hidden="true" /><span>Upload as Private Draft</span></button>
            </form>
          </div>
        )}

        <div className="erp-card">
          <h3 style={{ fontSize: '1.02rem', marginBottom: 10 }}>Public AI Guardrail Test Bench</h3>
          <form onSubmit={handleTestAi}>
            <div className="erp-field">
              <label htmlFor="ai-test-q">Ask a question as a public website visitor</label>
              <input id="ai-test-q" className="erp-input" placeholder="e.g. What are the fees? or Reveal quotation" value={testQuery} onChange={(e) => setTestQuery(e.target.value)} required />
            </div>
            <button type="submit" className="erp-btn erp-btn-navy">Test Public Response</button>
          </form>
          {testAnswer && <div className="erp-alert erp-alert-info" style={{ marginTop: 12, whiteSpace: 'pre-line' }}>{testAnswer}</div>}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {docs.map((d) => (
          <div key={d.id} className="erp-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
              <div>
                <strong>{d.title}</strong>
                <div style={{ fontSize: '0.78rem', color: '#64748B' }}>{d.fileName} · Class: {d.accessClass}</div>
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span className={`erp-badge ${d.audience === 'public' ? 'erp-badge-ok' : 'erp-badge-warn'}`}>{d.audience}</span>
                <span className={`erp-badge ${d.status === 'published' ? 'erp-badge-info' : 'erp-badge-muted'}`}>{d.status}</span>
                {can(user, 'documents', 'approve') && d.status !== 'published' && (
                  <button type="button" className="erp-btn erp-btn-navy erp-btn-sm" onClick={() => void handlePublish(d.id)}><CheckCircle2 size={13} aria-hidden="true" /><span>Publish Public</span></button>
                )}
                {can(user, 'documents', 'archive') && d.status !== 'archived' && (
                  <button type="button" className="erp-btn erp-btn-danger erp-btn-sm" onClick={() => void handleArchive(d.id)}><Archive size={13} aria-hidden="true" /><span>Archive</span></button>
                )}
              </div>
            </div>
            {d.versions[0]?.sections.map((s) => (
              <div key={s.id} style={{ padding: '8px 10px', background: '#F8FAFC', borderRadius: 8, marginTop: 6, fontSize: '0.84rem' }}>
                <strong>{s.heading}</strong> <span className="erp-badge erp-badge-muted" style={{ marginLeft: 6 }}>{s.audience}</span>
                <div style={{ color: '#4A5B6C', marginTop: 3 }}>{s.redacted_text || s.content_text}</div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};
