// Remembers a ?ref= sign-up link for 30 days, so a visitor who lands with it on
// any page and signs up later (form or Google) still joins that Master/Partner.
const KEY = 'df-ref';
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function captureRefFromUrl() {
  try {
    const ref = new URLSearchParams(window.location.search).get('ref')?.trim();
    if (ref) localStorage.setItem(KEY, JSON.stringify({ ref, at: Date.now() }));
  } catch { /* storage blocked: /register still reads ?ref= from its own URL */ }
}

export function getStoredRef() {
  try {
    const { ref, at } = JSON.parse(localStorage.getItem(KEY)) || {};
    return typeof ref === 'string' && ref && Date.now() - at < TTL_MS ? ref : null;
  } catch {
    return null;
  }
}
