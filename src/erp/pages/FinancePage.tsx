import { useState, useEffect, useCallback } from 'react';
import type { FC, FormEvent } from 'react';
import { RefreshCw, Plus } from 'lucide-react';
import { can, erpFetch, formatInrMinor, type FeatureFlags, type StaffUser } from '../api';

interface FinanceData {
  minimalOnly: boolean;
  statuses?: Array<{ id: string; charge_number: string; member_code: string; member_name: string; status: string; due_date_local: string }>;
  summary?: { totalOutstandingMinor: number; openBalancesCount: number; totalCollectedMinor: number };
  charges?: Array<{ id: string; charge_number: string; member_name: string; description: string; amount_minor: number; paidMinor: number; balanceMinor: number; status: string }>;
  payments?: Array<{ id: string; receipt_number: string; method: string; amount_minor: number; received_date_local: string; status: string; allocations: Array<{ charge_number: string; member_name: string; amount_minor: number }> }>;
  reversals?: Array<{ id: string; receipt_number: string; amount_minor: number; reason: string; status: string; requested_by: string; requested_by_name: string; approved_by_name: string | null }>;
  providerOrders?: Array<{ id: string; provider_order_id: string; charge_number: string; expected_amount_minor: number; status: string }>;
}

export const FinancePage: FC<{ user: StaffUser; featureFlags: FeatureFlags }> = ({ user, featureFlags }) => {
  const [data, setData] = useState<FinanceData | null>(null);
  const [tab, setTab] = useState<'charges' | 'payments' | 'reversals' | 'online'>('charges');
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [selectedChargeId, setSelectedChargeId] = useState('');
  const [amountInr, setAmountInr] = useState('');
  const [method, setMethod] = useState('upi_manual');
  const [refNo, setRefNo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await erpFetch<FinanceData>('/api/staff/finance'));
    } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleRecordPayment = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await erpFetch<{ receiptNumber: string }>('/api/staff/finance/payments', {
        method: 'POST',
        body: JSON.stringify({
          method,
          referenceNo: refNo,
          allocations: [{ chargeId: selectedChargeId, amountInr: Number(amountInr) }],
        }),
      });
      setShowReceiptModal(false);
      setAmountInr('');
      setRefNo('');
      setNotice(`Recorded manual receipt ${res.receiptNumber}.`);
      await load();
    } catch (err) { setError((err as Error).message); }
  };

  const handleRequestReversal = async (paymentId: string) => {
    const reason = window.prompt('Reason for reversal request (requires separate approver):');
    if (!reason) return;
    try {
      await erpFetch('/api/staff/finance/reversals', {
        method: 'POST',
        body: JSON.stringify({ paymentId, reason }),
      });
      setNotice('Reversal request submitted for separate approval.');
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  const handleDecideReversal = async (revId: string, decision: 'approve' | 'reject') => {
    try {
      await erpFetch(`/api/staff/finance/reversals/${revId}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision, note: `${decision}d via Finance queue` }),
      });
      setNotice(`Reversal ${decision}d.`);
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  const handleCreateOnlineOrder = async (chargeId: string) => {
    try {
      const res = await erpFetch<{ providerOrderId: string; mode: string }>('/api/staff/finance/online-orders', {
        method: 'POST',
        body: JSON.stringify({ chargeId }),
      });
      setNotice(`Created ${res.mode} order ${res.providerOrderId}. Ledger updates only after signed capture webhook.`);
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  if (data?.minimalOnly) {
    return (
      <div>
        <h2 className="erp-page-title" style={{ marginBottom: 12 }}>Payment Status (Minimal Reception View)</h2>
        <div className="erp-card">
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead><tr><th>Charge</th><th>Member</th><th>Due Date</th><th>Status</th></tr></thead>
              <tbody>
                {(data.statuses || []).map((s) => (
                  <tr key={s.id}>
                    <td>{s.charge_number}</td>
                    <td>{s.member_name} ({s.member_code})</td>
                    <td>{s.due_date_local || '—'}</td>
                    <td><span className={`erp-badge ${s.status === 'paid' ? 'erp-badge-ok' : 'erp-badge-warn'}`}>{s.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  const openCharges = (data?.charges || []).filter((c) => c.balanceMinor > 0);

  return (
    <div>
      <div className="erp-page-head">
        <div>
          <h2 className="erp-page-title">Finance &amp; ledger</h2>
          <p className="erp-page-sub">Manual receipts work independently. Online checkout requires verified signed capture webhook. Accounting/GST deferred.</p>
        </div>
        <div className="erp-actions-row">
          <button type="button" className="erp-btn erp-btn-outline" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          {can(user, 'finance', 'create') && openCharges.length > 0 && (
            <button
              type="button"
              className="erp-btn erp-btn-aqua"
              onClick={() => {
                setSelectedChargeId(openCharges[0].id);
                setAmountInr(String(openCharges[0].balanceMinor / 100));
                setShowReceiptModal(true);
              }}
            >
              <Plus size={15} aria-hidden="true" />
              <span>Record receipt</span>
            </button>
          )}
        </div>
      </div>

      {error && <div className="erp-alert erp-alert-err">{error}</div>}
      {notice && <div className="erp-alert erp-alert-ok">{notice}</div>}

      {data?.summary && (
        <div className="erp-kpi-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          <div className="erp-card"><div className="erp-kpi-label">Collected (Captured)</div><div className="erp-kpi-val">{formatInrMinor(data.summary.totalCollectedMinor)}</div></div>
          <div className="erp-card"><div className="erp-kpi-label">Outstanding Balance</div><div className="erp-kpi-val">{formatInrMinor(data.summary.totalOutstandingMinor)}</div></div>
          <div className="erp-card"><div className="erp-kpi-label">Open Balances</div><div className="erp-kpi-val">{data.summary.openBalancesCount}</div></div>
        </div>
      )}

      <div className="erp-tabs">
        <button type="button" className={`erp-tab ${tab === 'charges' ? 'active' : ''}`} onClick={() => setTab('charges')}>Charges ({data?.charges?.length || 0})</button>
        <button type="button" className={`erp-tab ${tab === 'payments' ? 'active' : ''}`} onClick={() => setTab('payments')}>Receipts ({data?.payments?.length || 0})</button>
        <button type="button" className={`erp-tab ${tab === 'reversals' ? 'active' : ''}`} onClick={() => setTab('reversals')}>Reversals ({data?.reversals?.length || 0})</button>
        <button type="button" className={`erp-tab ${tab === 'online' ? 'active' : ''}`} onClick={() => setTab('online')}>Online Reconciliation ({data?.providerOrders?.length || 0})</button>
      </div>

      {tab === 'charges' && (
        <div className="erp-card"><div className="erp-table-wrap"><table className="erp-table">
          <thead><tr><th>Charge</th><th>Member</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {(data?.charges || []).map((c) => (
              <tr key={c.id}>
                <td><strong>{c.charge_number}</strong></td>
                <td>{c.member_name}<div style={{ fontSize: '0.78rem', color: '#64748B' }}>{c.description}</div></td>
                <td>{formatInrMinor(c.amount_minor)}</td>
                <td>{formatInrMinor(c.paidMinor)}</td>
                <td><strong>{formatInrMinor(c.balanceMinor)}</strong></td>
                <td><span className={`erp-badge ${c.status === 'paid' ? 'erp-badge-ok' : c.status === 'partial' ? 'erp-badge-warn' : 'erp-badge-err'}`}>{c.status}</span></td>
                <td>
                  {featureFlags.ENABLE_ONLINE_PAYMENTS && can(user, 'finance', 'create') && c.balanceMinor > 0 && (
                    <button type="button" className="erp-btn erp-btn-outline erp-btn-sm" onClick={() => void handleCreateOnlineOrder(c.id)}>Create Order</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div></div>
      )}

      {tab === 'payments' && (
        <div className="erp-card"><div className="erp-table-wrap"><table className="erp-table">
          <thead><tr><th>Receipt</th><th>Method</th><th>Amount</th><th>Date</th><th>Allocations</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {(data?.payments || []).map((p) => (
              <tr key={p.id}>
                <td><strong>{p.receipt_number}</strong></td>
                <td>{p.method}</td>
                <td>{formatInrMinor(p.amount_minor)}</td>
                <td>{p.received_date_local}</td>
                <td>{p.allocations.map((a, i) => <div key={i} style={{ fontSize: '0.8rem' }}>{a.charge_number} ({a.member_name}): {formatInrMinor(a.amount_minor)}</div>)}</td>
                <td><span className={`erp-badge ${p.status === 'captured' ? 'erp-badge-ok' : 'erp-badge-warn'}`}>{p.status}</span></td>
                <td>
                  {can(user, 'finance', 'create') && p.status === 'captured' && (
                    <button type="button" className="erp-btn erp-btn-danger erp-btn-sm" onClick={() => void handleRequestReversal(p.id)}>Request Reversal</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div></div>
      )}

      {tab === 'reversals' && (
        <div className="erp-card"><div className="erp-table-wrap"><table className="erp-table">
          <thead><tr><th>Receipt</th><th>Amount</th><th>Reason</th><th>Requested By</th><th>Status</th><th>Decision</th></tr></thead>
          <tbody>
            {(data?.reversals || []).map((r) => (
              <tr key={r.id}>
                <td><strong>{r.receipt_number}</strong></td>
                <td>{formatInrMinor(r.amount_minor)}</td>
                <td>{r.reason}</td>
                <td>{r.requested_by_name}</td>
                <td><span className={`erp-badge ${r.status === 'approved' ? 'erp-badge-ok' : r.status === 'rejected' ? 'erp-badge-err' : 'erp-badge-warn'}`}>{r.status}</span></td>
                <td>
                  {r.status === 'requested' && can(user, 'finance', 'approve') && r.requested_by !== user.id && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="erp-btn erp-btn-navy erp-btn-sm" onClick={() => void handleDecideReversal(r.id, 'approve')}>Approve</button>
                      <button type="button" className="erp-btn erp-btn-danger erp-btn-sm" onClick={() => void handleDecideReversal(r.id, 'reject')}>Reject</button>
                    </div>
                  )}
                  {r.status === 'requested' && r.requested_by === user.id && (
                    <span style={{ fontSize: '0.78rem', color: '#64748B' }}>Awaiting different approver</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div></div>
      )}

      {tab === 'online' && (
        <div className="erp-card">
          {(data?.providerOrders || []).length === 0 ? (
            <p style={{ color: '#64748B' }}>No online gateway orders yet. {featureFlags.ENABLE_ONLINE_PAYMENTS ? 'Sandbox adapter active.' : 'Online payments disabled.'}</p>
          ) : (
            <div className="erp-table-wrap"><table className="erp-table">
              <thead><tr><th>Order ID</th><th>Charge</th><th>Expected</th><th>Status</th></tr></thead>
              <tbody>
                {data?.providerOrders?.map((o) => (
                  <tr key={o.id}>
                    <td><code>{o.provider_order_id}</code></td>
                    <td>{o.charge_number}</td>
                    <td>{formatInrMinor(o.expected_amount_minor)}</td>
                    <td><span className={`erp-badge ${o.status === 'captured' ? 'erp-badge-ok' : o.status === 'mismatch' ? 'erp-badge-err' : 'erp-badge-warn'}`}>{o.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>
      )}

      {showReceiptModal && (
        <div className="erp-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setShowReceiptModal(false)}>
          <div className="erp-modal" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginBottom: 12 }}>Record Manual Receipt</h3>
            <form onSubmit={handleRecordPayment}>
              <div className="erp-field">
                <label htmlFor="rcp-charge">Charge</label>
                <select id="rcp-charge" className="erp-select" value={selectedChargeId} onChange={(e) => {
                  setSelectedChargeId(e.target.value);
                  const found = openCharges.find((c) => c.id === e.target.value);
                  if (found) setAmountInr(String(found.balanceMinor / 100));
                }}>
                  {openCharges.map((c) => (
                    <option key={c.id} value={c.id}>{c.charge_number} — {c.member_name} (Due {formatInrMinor(c.balanceMinor)})</option>
                  ))}
                </select>
              </div>
              <div className="erp-grid-2">
                <div className="erp-field">
                  <label htmlFor="rcp-amt">Amount (INR) *</label>
                  <input id="rcp-amt" type="number" step="0.01" min="1" className="erp-input" value={amountInr} onChange={(e) => setAmountInr(e.target.value)} required />
                </div>
                <div className="erp-field">
                  <label htmlFor="rcp-method">Method</label>
                  <select id="rcp-method" className="erp-select" value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="upi_manual">UPI (Manual)</option>
                    <option value="cash">Cash</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="card_manual">Card (Manual POS)</option>
                  </select>
                </div>
              </div>
              <div className="erp-field">
                <label htmlFor="rcp-ref">Reference / UTR (optional)</label>
                <input id="rcp-ref" className="erp-input" value={refNo} onChange={(e) => setRefNo(e.target.value)} />
              </div>
              <div className="erp-actions-row">
                <button type="submit" className="erp-btn erp-btn-aqua">Save Receipt</button>
                <button type="button" className="erp-btn erp-btn-outline" onClick={() => setShowReceiptModal(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
