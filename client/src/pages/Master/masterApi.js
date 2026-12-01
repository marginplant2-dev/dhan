import { useEffect, useState } from 'react';

export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';
export const PAGE_SIZE = 50;

const TOKEN_KEY = 'df-master-token';
const PROFILE_KEY = 'df-master-profile';

export const getToken = () => localStorage.getItem(TOKEN_KEY);

export function getProfile() {
  try { return JSON.parse(localStorage.getItem(PROFILE_KEY)); } catch { return null; }
}

export function saveSession(token, profile) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  if (profile) localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(PROFILE_KEY);
}

/**
 * Calls /api/partner-panel<path>. Resolves to the JSON body, or throws an
 * Error carrying the server's message. A 401 (anywhere but /login, where it
 * means a wrong password) ends the session and sends the browser to /master.
 */
export async function apiSend(method, path, body) {
  const token = getToken();
  let res;
  try {
    res = await fetch(`${API_URL}/api/partner-panel${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Server not reachable. Please try again.');
  }
  if (res.status === 401 && path !== '/login') {
    clearSession();
    window.location.replace('/master');
    throw new Error('Your session has ended. Please sign in again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) {
    throw new Error(data.error || data.message || `Request failed (${res.status})`);
  }
  return data;
}

export const apiGet = (path) => apiSend('GET', path);

/**
 * GET `path` whenever it changes; `path === null` skips the call.
 * `loading` is true until the response for the current path lands, so a page
 * change shows loading while `reload()` refreshes in place.
 */
export function useApi(path) {
  const [state, setState] = useState({ path: null, data: null, error: '' });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return undefined;
    let live = true;
    apiGet(path).then(
      (data) => { if (live) setState({ path, data, error: '' }); },
      (err) => { if (live) setState({ path, data: null, error: err.message }); },
    );
    return () => { live = false; };
  }, [path, tick]);

  return {
    data: state.data,
    error: state.error,
    loading: Boolean(path) && state.path !== path,
    reload: () => setTick((t) => t + 1),
  };
}

export const formatDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export const roleLabel = (role) => (role === 'master' ? 'Master' : 'Referral Partner');
