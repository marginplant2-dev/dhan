import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { LuEye, LuEyeOff, LuHandshake } from 'react-icons/lu';
import AuthShell from '../Auth/AuthShell';
import { apiSend, getToken, saveSession } from './masterApi';

export default function MasterLogin() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  if (getToken()) return <Navigate to="/master/overview" replace />;

  const onChange = (e) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
    setError('');
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await apiSend('POST', '/login', { email: form.email.trim(), password: form.password });
      if (!data.token) throw new Error('Login failed. Please try again.');
      saveSession(data.token, data.profile);
      navigate('/master/overview', { replace: true });
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  return (
    <AuthShell
      badge={<><LuHandshake size={12} /> Partners</>}
      title="Partner Login"
      subtitle="For DhanFunded Masters and Referral Partners."
    >
      <form className="ac-form" onSubmit={onSubmit}>
        {error && <div className="ac-error" role="alert">{error}</div>}

        <div className="ac-field">
          <label htmlFor="mp-email">Email</label>
          <input
            id="mp-email"
            type="email"
            name="email"
            placeholder="you@example.com"
            value={form.email}
            onChange={onChange}
            required
            autoFocus
            autoComplete="username"
          />
        </div>

        <div className="ac-field">
          <label htmlFor="mp-password">Password</label>
          <div className="ac-password-wrap">
            <input
              id="mp-password"
              type={showPassword ? 'text' : 'password'}
              name="password"
              placeholder="Enter your password"
              value={form.password}
              onChange={onChange}
              required
              autoComplete="current-password"
            />
            <button
              type="button"
              className="ac-password-toggle"
              onClick={() => setShowPassword((s) => !s)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? <LuEyeOff size={18} /> : <LuEye size={18} />}
            </button>
          </div>
        </div>

        <button type="submit" className="ac-submit" disabled={loading}>
          {loading && <span className="ac-spinner" />}
          {loading ? 'Signing in…' : 'Sign In'}
        </button>
      </form>

      <div className="ac-footer">
        <p><a href="/">← Back to DhanFunded</a></p>
      </div>
    </AuthShell>
  );
}
