import { useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import { formatINR } from '../../../utils/formatCurrency';
import { apiSend, useApi } from '../masterApi';
import { CopyLink } from '../parts';

const EMPTY = { name: '', email: '', password: '', pct: '' };

/** '' when `raw` is a valid share for someone under `ownPct`, else the message to show. */
function pctProblem(raw, ownPct) {
  const n = Number(raw);
  if (raw === '' || !Number.isFinite(n) || n < 0) return 'Enter a share of 0% or more.';
  if (n > ownPct) return `A partner's share can't be more than your own ${ownPct}%.`;
  return '';
}

/** Master only: create and manage Referral Partners. */
export default function Partners() {
  const { profile } = useOutletContext();
  const isMaster = profile.role === 'master';
  const ownPct = Number(profile.challengeSharePercent) || 0;
  const { data, error, loading, reload } = useApi(isMaster ? '/partners' : null);
  const [form, setForm] = useState(EMPTY);
  const [msg, setMsg] = useState({ text: '', bad: false });
  const [busy, setBusy] = useState(false);

  if (!isMaster) return <Navigate to="/master/overview" replace />;

  const partners = data?.partners || [];
  const set = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const create = async (e) => {
    e.preventDefault();
    const problem = pctProblem(form.pct, ownPct);
    if (problem) return setMsg({ text: problem, bad: true });
    setBusy(true);
    setMsg({ text: '', bad: false });
    try {
      await apiSend('POST', '/partners', {
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
        challengeSharePercent: Number(form.pct),
      });
      setForm(EMPTY);
      setMsg({ text: `Partner created. They sign in at ${window.location.origin}/master`, bad: false });
      reload();
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="mp-card">
        <h2 className="mp-h2">Add a Referral Partner</h2>
        <p className="mp-muted mp-note">
          A partner gets their own sign-up link and login. Their share comes out of your {ownPct}%.
        </p>
        <form className="mp-form" onSubmit={create}>
          <label className="mp-field">
            <span>Name</span>
            <input className="mp-input" name="name" value={form.name} onChange={set} required autoComplete="off" />
          </label>
          <label className="mp-field">
            <span>Email</span>
            <input className="mp-input" type="email" name="email" value={form.email} onChange={set} required autoComplete="off" />
          </label>
          <label className="mp-field">
            <span>Password</span>
            <input className="mp-input" type="password" name="password" value={form.password} onChange={set}
              required minLength={6} autoComplete="new-password" />
          </label>
          <label className="mp-field">
            <span>Share % (up to {ownPct}%)</span>
            <input className="mp-input" type="number" name="pct" value={form.pct} onChange={set}
              required min={0} max={ownPct} step="0.01" inputMode="decimal" />
          </label>
          <div className="mp-form-foot">
            <button type="submit" className="mp-btn mp-btn--primary" disabled={busy}>
              {busy ? 'Creating…' : 'Create partner'}
            </button>
            {msg.text && (
              <span className={msg.bad ? 'mp-error' : 'mp-ok'} role={msg.bad ? 'alert' : 'status'}>{msg.text}</span>
            )}
          </div>
        </form>
      </section>

      <h2 className="mp-h2">Your partners {data && <span className="mp-muted">({partners.length})</span>}</h2>

      {error ? (
        <p className="mp-error" role="alert">{error}</p>
      ) : loading ? (
        <p className="mp-muted">Loading…</p>
      ) : partners.length === 0 ? (
        <p className="mp-empty">No partners yet. Add one above.</p>
      ) : (
        <div className="mp-partners">
          {partners.map((p) => <PartnerCard key={p.id} p={p} ownPct={ownPct} onChanged={reload} />)}
        </div>
      )}
    </>
  );
}

function PartnerCard({ p, ownPct, onChanged }) {
  const [pct, setPct] = useState(String(p.challengeSharePercent ?? ''));
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState({ text: '', bad: false });
  const [busy, setBusy] = useState(false);

  const patch = async (body, okText) => {
    setBusy(true);
    setMsg({ text: '', bad: false });
    try {
      await apiSend('PATCH', `/partners/${p.id}`, body);
      setMsg({ text: okText, bad: false });
      onChanged();
      return true;
    } catch (err) {
      setMsg({ text: err.message, bad: true });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const savePct = (e) => {
    e.preventDefault();
    const problem = pctProblem(pct, ownPct);
    if (problem) return setMsg({ text: problem, bad: true });
    patch({ challengeSharePercent: Number(pct) }, 'Share updated.');
  };

  const savePassword = async (e) => {
    e.preventDefault();
    if (await patch({ password }, 'Password updated.')) setPassword('');
  };

  const id = `mp-partner-${p.id}`;

  return (
    <article className="mp-card mp-partner" aria-labelledby={`${id}-name`}>
      <div className="mp-partner-head">
        <div>
          <h3 id={`${id}-name`} className="mp-h3">{p.name}</h3>
          <div className="mp-muted mp-small">{p.oderId} · {p.email}</div>
        </div>
        <span className={`mp-pill ${p.isActive ? 'mp-pill--on' : 'mp-pill--off'}`}>
          {p.isActive ? 'Active' : 'Disabled'}
        </span>
      </div>

      <dl className="mp-figs">
        <div><dt>Share</dt><dd>{p.challengeSharePercent ?? 0}%</dd></div>
        <div><dt>Traders</dt><dd>{p.users ?? 0}</dd></div>
        <div><dt>Challenges</dt><dd>{p.challengesBought ?? 0}</dd></div>
        <div><dt>Earned</dt><dd>{formatINR(p.totalEarned)}</dd></div>
      </dl>

      <CopyLink link={p.referralLink} label={`Sign-up link for ${p.name}`} />

      <label className="mp-switch">
        <input
          type="checkbox"
          role="switch"
          checked={!!p.isActive}
          disabled={busy}
          onChange={(e) => patch(
            { isActive: e.target.checked },
            e.target.checked ? 'Partner enabled.' : "Partner disabled. Their traders' purchases now earn you the full share.",
          )}
        />
        <span>Active (can sign in and earn)</span>
      </label>

      <details className="mp-edit">
        <summary>Change share or password</summary>
        <form className="mp-inline" onSubmit={savePct}>
          <label className="mp-field">
            <span>Share % (up to {ownPct}%)</span>
            <input className="mp-input" type="number" value={pct} onChange={(e) => setPct(e.target.value)}
              required min={0} max={ownPct} step="0.01" inputMode="decimal" />
          </label>
          <button type="submit" className="mp-btn" disabled={busy}>Save share</button>
        </form>
        <form className="mp-inline" onSubmit={savePassword}>
          <label className="mp-field">
            <span>New password</span>
            <input className="mp-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              required minLength={6} autoComplete="new-password" />
          </label>
          <button type="submit" className="mp-btn" disabled={busy}>Set password</button>
        </form>
      </details>

      {msg.text && (
        <p className={msg.bad ? 'mp-error' : 'mp-ok'} role={msg.bad ? 'alert' : 'status'}>{msg.text}</p>
      )}
    </article>
  );
}
