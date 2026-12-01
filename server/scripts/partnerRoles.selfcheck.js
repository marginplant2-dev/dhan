/**
 * Master / Referral Partner roles on the Admin model. No DB.
 *
 *   node server/scripts/partnerRoles.selfcheck.js
 *
 * These two roles must never hold a single admin permission, and their share
 * must stay a 0–100 percentage.
 */
const assert = require('assert');
const Admin = require('../models/Admin');
const { PARTNER_ROLES, sanitizePermissionsForRole, PERMISSION_KEYS } = require('../models/Admin');

const base = { oderId: 'MS12345', email: 'm@example.com', password: 'secret1', name: 'M' };

assert.deepStrictEqual(PARTNER_ROLES, ['master', 'referral_partner']);

for (const role of PARTNER_ROLES) {
  assert.strictEqual(new Admin({ ...base, role, challengeSharePercent: 20 }).validateSync(), undefined, `${role} validates`);
  assert.ok(new Admin({ ...base, role, challengeSharePercent: 101 }).validateSync(), `${role}: 101% must fail`);
  assert.ok(new Admin({ ...base, role, challengeSharePercent: -1 }).validateSync(), `${role}: -1% must fail`);

  // Every permission is ineligible, so even an explicit grant is forced off.
  const allOn = Object.fromEntries(PERMISSION_KEYS.map((k) => [k, true]));
  const out = sanitizePermissionsForRole(role, allOn);
  assert.strictEqual(out['users.view'], false, `${role}: users.view stripped`);
  assert.ok(PERMISSION_KEYS.every((k) => out[k] === false), `${role}: every key stripped`);
  assert.ok(Object.values(Admin.ROLE_PRESETS[role]).every((v) => v === false), `${role}: preset all false`);
}

// Default share is 0, and existing roles are untouched.
assert.strictEqual(new Admin({ ...base, role: 'master' }).challengeSharePercent, 0);
assert.strictEqual(new Admin({ ...base, role: 'broker' }).validateSync(), undefined);
assert.strictEqual(sanitizePermissionsForRole('broker', { 'users.view': true })['users.view'], true);

console.log('partnerRoles.selfcheck: all cases pass');
