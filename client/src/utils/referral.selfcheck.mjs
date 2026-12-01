// Run: node client/src/utils/referral.selfcheck.mjs
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.window = { location: { search: '' } };

const { captureRefFromUrl, getStoredRef } = await import('./referral.js');
const DAY = 24 * 60 * 60 * 1000;

// No ref anywhere -> null.
assert.equal(getStoredRef(), null);
captureRefFromUrl();
assert.equal(getStoredRef(), null);

// A ?ref= is stored and returned.
window.location.search = '?ref=MS1234';
captureRefFromUrl();
assert.equal(getStoredRef(), 'MS1234');

// A later page without ?ref= keeps the stored one.
window.location.search = '?utm_source=x';
captureRefFromUrl();
assert.equal(getStoredRef(), 'MS1234');

// Older than 30 days -> null; just under 30 days -> still valid.
store.set('df-ref', JSON.stringify({ ref: 'RP9', at: Date.now() - 31 * DAY }));
assert.equal(getStoredRef(), null);
store.set('df-ref', JSON.stringify({ ref: 'RP9', at: Date.now() - 29 * DAY }));
assert.equal(getStoredRef(), 'RP9');

// Garbage in storage -> null, not a throw.
store.set('df-ref', '{not json');
assert.equal(getStoredRef(), null);

// Storage that throws (blocked/private mode) -> no throw, null.
globalThis.localStorage = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
};
window.location.search = '?ref=MS1';
assert.doesNotThrow(() => captureRefFromUrl());
assert.equal(getStoredRef(), null);

console.log('referral.selfcheck: all cases pass');
