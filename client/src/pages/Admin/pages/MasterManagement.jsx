import { Fragment, useCallback, useEffect, useState } from 'react';
import { API_URL } from '../adminConfig';
import { formatINR } from '../../../utils/formatCurrency';

// Masters: admin-appointed partners who earn a % of the challenges their
// traders buy, and may hand slices of it to Referral Partners under them.
// Super admin only; the server enforces that.

const LOGIN_LINK = 'https://dhanfunded.com/master';
const EMPTY_FORM = { name: '', email: '', phone: '', password: '', pct: '' };
const COLS = 9;

const labelStyle = { fontSize: 11, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 };
const inputStyle = { width: '100%', boxSizing: 'border-box', padding: 10, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)' };
const scrollBox = { overflowX: 'auto', WebkitOverflowScrolling: 'touch' };
const money = (n) => formatINR(n, { minimumFractionDigits: 2 });

// 0–100 or null. Number('') is 0, so a blank must be rejected explicitly.
const parsePct = (v) => {
  const s = String(v ?? '').trim();
  const n = Number(s);
  return s !== '' && n >= 0 && n <= 100 ? n : null;
};

async function api(path = '', init = {}) {
  const res = await fetch(`${API_URL}/api/admin/masters${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${localStorage.getItem('dhanfunded-admin-token') || ''}`,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(data.error || data.message || `Request failed (${res.status})`);
  }
  return data;
}

function MasterManagement() {
  const [masters, setMasters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState(null); // { type: 'ok' | 'err', text }
  const [busyId, setBusyId] = useState(null);
  // One open row at a time: { id, loading, error, partners }.
  const [expanded, setExpanded] = useState(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const data = await api();
      setMasters(data.masters || []);
    } catch (e) {
      setLoadError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const create = async (e) => {
    e.preventDefault();
    const pct = parsePct(form.pct);
    if (pct === null) return setNotice({ type: 'err', text: 'Share % must be a number from 0 to 100.' });
    setCreating(true);
    setNotice(null);
    try {
      await api('', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim() || undefined,
          password: form.password,
          challengeSharePercent: pct,
        }),
      });
      setForm(EMPTY_FORM);
      setNotice({ type: 'ok', text: `Master ${form.name.trim()} created.` });
      load();
    } catch (err) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setCreating(false);
    }
  };

  const patch = async (m, body, okText) => {
    setBusyId(m.id);
    setNotice(null);
    try {
      await api(`/${m.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      setNotice({ type: 'ok', text: okText });
      await load();
    } catch (err) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const toggleActive = (m) => {
    if (m.isActive && !window.confirm(`Disable ${m.name}? They cannot log in, and new purchases earn them nothing.`)) return;
    patch(m, { isActive: !m.isActive }, `${m.name} ${m.isActive ? 'disabled' : 'enabled'}.`);
  };

  const editPct = (m) => {
    const input = window.prompt(
      `New share % for ${m.name} (0–100). Partners set higher are capped to it on future purchases.`,
      String(m.challengeSharePercent ?? '')
    );
    if (input === null) return;
    const pct = parsePct(input);
    if (pct === null) return setNotice({ type: 'err', text: 'Share % must be a number from 0 to 100.' });
    patch(m, { challengeSharePercent: pct }, `${m.name} now earns ${pct}%.`);
  };

  const resetPassword = (m) => {
    const pwd = window.prompt(`New password for ${m.name} (at least 6 characters)`);
    if (!pwd) return;
    if (pwd.length < 6) return setNotice({ type: 'err', text: 'Password must be at least 6 characters.' });
    patch(m, { password: pwd }, `Password reset for ${m.name}.`);
  };

  const copy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ type: 'ok', text: `${label} copied.` });
    } catch {
      // No clipboard API (plain http) or permission denied: let them copy by hand.
      window.prompt(`Copy the ${label.toLowerCase()}:`, text);
    }
  };

  const togglePartners = async (m) => {
    if (expanded?.id === m.id) return setExpanded(null);
    setExpanded({ id: m.id, loading: true, error: null, partners: [] });
    let next;
    try {
      const data = await api(`/${m.id}/partners`);
      next = { id: m.id, loading: false, error: null, partners: data.partners || [] };
    } catch (err) {
      next = { id: m.id, loading: false, error: err.message, partners: [] };
    }
    // Ignore a late answer for a row the admin has since closed or switched away from.
    setExpanded((cur) => (cur?.id === m.id ? next : cur));
  };

  const setField = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="admin-page">
      <div className="page-header">
        <h2>Masters</h2>
        <p>Partners who earn a share of every challenge their traders buy. Login link: <code>{LOGIN_LINK}</code></p>
      </div>

      <form
        onSubmit={create}
        style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 12, padding: 18, marginBottom: 18 }}
      >
        <h3 style={{ margin: '0 0 12px', color: 'var(--text-primary)' }}>Create a Master</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          <div>
            <label htmlFor="mm-name" style={labelStyle}>Name *</label>
            <input id="mm-name" required value={form.name} onChange={setField('name')} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="mm-email" style={labelStyle}>Email *</label>
            <input id="mm-email" type="email" required autoComplete="off" value={form.email} onChange={setField('email')} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="mm-phone" style={labelStyle}>Phone</label>
            <input id="mm-phone" type="tel" value={form.phone} onChange={setField('phone')} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="mm-password" style={labelStyle}>Password * (min 6)</label>
            <input id="mm-password" type="password" required minLength={6} autoComplete="new-password" value={form.password} onChange={setField('password')} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="mm-pct" style={labelStyle}>Share % of each challenge *</label>
            <input id="mm-pct" type="number" required min="0" max="100" step="0.01" inputMode="decimal" value={form.pct} onChange={setField('pct')} style={inputStyle} />
          </div>
        </div>
        <button type="submit" className="btn btn-primary" disabled={creating} style={{ marginTop: 14 }}>
          {creating ? 'Creating…' : 'Create Master'}
        </button>
      </form>

      {notice && (
        <div
          role={notice.type === 'err' ? 'alert' : 'status'}
          style={{
            marginBottom: 16, padding: '8px 12px', borderRadius: 8, fontSize: 13,
            background: notice.type === 'err' ? 'rgba(239,68,68,0.1)' : 'rgba(16,185,129,0.1)',
            color: notice.type === 'err' ? '#dc2626' : '#047857',
          }}
        >
          {notice.text}
        </div>
      )}

      <div className="admin-table-container">
        <div className="table-header">
          <h3>All Masters</h3>
          {!loading && !loadError && <span className="badge">{masters.length}</span>}
        </div>

        {loading ? (
          <div className="empty-state"><p>Loading…</p></div>
        ) : loadError ? (
          <div className="empty-state">
            <p>Could not load Masters: {loadError}</p>
            <button className="btn btn-secondary" onClick={() => { setLoading(true); load(); }}>Retry</button>
          </div>
        ) : masters.length === 0 ? (
          <div className="empty-state"><p>No Masters yet. Create the first one above.</p></div>
        ) : (
          <div style={scrollBox}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Master</th>
                  <th>ID</th>
                  <th>Share</th>
                  <th>Traders</th>
                  <th>Partners</th>
                  <th>Challenges</th>
                  <th>Total commission</th>
                  <th>Active</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {masters.map((m) => {
                  const open = expanded?.id === m.id;
                  const busy = busyId === m.id;
                  return (
                    <Fragment key={m.id}>
                      <tr>
                        <td>
                          <div className="user-info">
                            <strong>{m.name}</strong>
                            <small>{m.email}{m.phone ? ` · ${m.phone}` : ''}</small>
                          </div>
                        </td>
                        <td><code>{m.oderId}</code></td>
                        <td>{m.challengeSharePercent}%</td>
                        <td>{m.users ?? 0}</td>
                        <td>
                          <button
                            className="btn btn-secondary btn-sm"
                            aria-expanded={open}
                            aria-label={`${open ? 'Hide' : 'Show'} Referral Partners of ${m.name}`}
                            onClick={() => togglePartners(m)}
                          >
                            {m.partners ?? 0} {open ? '▲' : '▼'}
                          </button>
                        </td>
                        <td>{m.challengesBought ?? 0}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{money(m.totalCommission)}</td>
                        <td>
                          <input
                            type="checkbox"
                            role="switch"
                            aria-label={`${m.name} active`}
                            checked={!!m.isActive}
                            disabled={busy}
                            onChange={() => toggleActive(m)}
                            style={{ width: 18, height: 18, cursor: 'pointer' }}
                          />
                        </td>
                        <td>
                          <div className="action-buttons" style={{ flexWrap: 'wrap', minWidth: 240, whiteSpace: 'nowrap' }}>
                            <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => editPct(m)}>Edit %</button>
                            <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => resetPassword(m)}>Reset password</button>
                            <button className="btn btn-secondary btn-sm" onClick={() => copy(m.referralLink, 'Sign-up link')}>Copy sign-up link</button>
                            <button className="btn btn-secondary btn-sm" onClick={() => copy(LOGIN_LINK, 'Login link')}>Copy login link</button>
                          </div>
                        </td>
                      </tr>
                      {open && (
                        <tr>
                          <td colSpan={COLS} style={{ background: 'var(--bg-primary)', padding: '14px 18px' }}>
                            <PartnerList state={expanded} masterName={m.name} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function PartnerList({ state, masterName }) {
  if (state.loading) return <p style={{ margin: 0, color: 'var(--text-secondary)' }}>Loading Partners…</p>;
  if (state.error) return <p role="alert" style={{ margin: 0, color: '#dc2626' }}>Could not load Partners: {state.error}</p>;
  if (!state.partners.length) return <p style={{ margin: 0, color: 'var(--text-secondary)' }}>{masterName} has no Referral Partners yet.</p>;
  return (
    <>
      <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: 'var(--text-primary)' }}>
        Referral Partners of {masterName} ({state.partners.length})
      </div>
      <table className="admin-table">
        <thead>
          <tr>
            <th>Partner</th>
            <th>ID</th>
            <th>Share</th>
            <th>Traders</th>
            <th>Challenges</th>
            <th>Earned</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {state.partners.map((p) => (
            <tr key={p.id}>
              <td>
                <div className="user-info">
                  <strong>{p.name}</strong>
                  <small>{p.email}</small>
                </div>
              </td>
              <td><code>{p.oderId}</code></td>
              <td>{p.challengeSharePercent}%</td>
              <td>{p.users ?? 0}</td>
              <td>{p.challengesBought ?? 0}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{money(p.totalEarned)}</td>
              <td>
                <span className={`badge ${p.isActive ? 'badge-success' : 'badge-danger'}`}>
                  {p.isActive ? 'Active' : 'Disabled'}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export default MasterManagement;
