import { useEffect } from 'react';
import { Navigate, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { clearSession, getProfile, getToken, roleLabel, saveSession, useApi } from './masterApi';
import './master.css';

const NAV = [
  { to: '/master/overview', label: 'Overview' },
  { to: '/master/users', label: 'Users' },
  { to: '/master/earnings', label: 'My Earnings' },
  { to: '/master/partners', label: 'Referral Partners', masterOnly: true },
];

/** Shell for the Master / Referral Partner panel. Pages get `{ profile }` from the outlet context. */
export default function MasterLayout() {
  const navigate = useNavigate();
  const token = getToken();
  // Refresh the profile on entry so a % or name the admin changed shows up without a re-login.
  const me = useApi(token ? '/me' : null);
  const fresh = me.data?.profile;

  useEffect(() => {
    // A parallel 401 may have just ended the session; don't write the profile back.
    if (fresh && getToken()) saveSession(null, fresh);
  }, [fresh]);

  if (!token) return <Navigate to="/master" replace />;

  const profile = fresh || getProfile();
  const isMaster = profile?.role === 'master';

  const logout = () => {
    clearSession();
    navigate('/master', { replace: true });
  };

  return (
    <div className="mp">
      <header className="mp-top">
        <img className="mp-logo" src="/brand/dhanfunded-wordmark-dark.png" alt="DhanFunded" />
        {profile && (
          <div className="mp-who">
            <span className="mp-who-name">{profile.name}</span>
            <span className="mp-badge">{roleLabel(profile.role)}</span>
          </div>
        )}
        <button type="button" className="mp-btn" onClick={logout}>Log out</button>
      </header>

      <nav className="mp-nav" aria-label="Partner panel">
        {NAV.filter((n) => !n.masterOnly || isMaster).map((n) => (
          <NavLink key={n.to} to={n.to}>{n.label}</NavLink>
        ))}
      </nav>

      <main className="mp-body">
        {profile ? (
          <Outlet context={{ profile }} />
        ) : me.error ? (
          <p className="mp-error" role="alert">{me.error}</p>
        ) : (
          <p className="mp-muted">Loading…</p>
        )}
      </main>
    </div>
  );
}
