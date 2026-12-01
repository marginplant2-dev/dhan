/**
 * Where a new sign-up lands from a `?ref=` link (register and Google). No DB:
 * Admin lookups and the tenant-host lookup are stubbed.
 *
 *   node server/scripts/referralSignup.selfcheck.js
 */
const assert = require('assert');
const Admin = require('../models/Admin');
const tenantDomain = require('../services/tenantDomain');
const { resolveReferralAdmin, signupOwnership } = require('../routes/auth');

const MASTER = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', oderId: 'MS11111', role: 'master', isActive: true };
const BROKER = { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb', oderId: 'BR22222', role: 'broker', isActive: true };
const OFF = { _id: 'cccccccccccccccccccccccc', oderId: 'RP33333', role: 'referral_partner', isActive: false };
const TENANT = { _id: 'dddddddddddddddddddddddd', oderId: 'AD44444' };
const all = [MASTER, BROKER, OFF];

let lookups = 0;
Admin.findById = async (id) => { lookups += 1; return all.find((a) => a._id === String(id)) || null; };
Admin.findOne = async (q) => { lookups += 1; return all.find((a) => a.oderId === q.oderId) || null; };
let hostTenant = null;
tenantDomain.tenantForHost = async () => hostTenant;

const req = { headers: { host: 'dhanfunded.com' } };

(async () => {
  // Nothing usable never reaches the DB (the client sends ref: null).
  for (const bad of [null, undefined, '', '   ', 42, {}, ['MS11111'], { $ne: null }]) {
    assert.strictEqual(await resolveReferralAdmin(bad), null, `ref ${JSON.stringify(bad)}`);
  }
  assert.strictEqual(lookups, 0, 'no lookup for empty / non-string refs');

  assert.strictEqual((await resolveReferralAdmin('MS11111'))?.role, 'master', 'by oderId');
  assert.strictEqual((await resolveReferralAdmin(BROKER._id))?.role, 'broker', 'by _id');
  assert.strictEqual(await resolveReferralAdmin('RP33333'), null, 'disabled admin → nobody');
  assert.strictEqual(await resolveReferralAdmin('XX00000'), null, 'unknown → nobody');

  // A Master / Partner link sets only the referral; the user stays in the platform pool.
  const viaMaster = await signupOwnership(req, 'MS11111');
  assert.strictEqual(viaMaster.referredByPartnerId, MASTER._id);
  assert.strictEqual(viaMaster.referredByPartnerOderId, 'MS11111');
  assert.ok(viaMaster.referredByPartnerAt instanceof Date);
  assert.strictEqual(viaMaster.parentAdminId, null, 'partner link must not set parentAdminId');
  assert.strictEqual(viaMaster.parentAdminAssignedAt, null);

  // Any other admin's link keeps today's behaviour.
  const viaBroker = await signupOwnership(req, 'BR22222');
  assert.strictEqual(viaBroker.parentAdminId, BROKER._id);
  assert.strictEqual(viaBroker.parentAdminOderId, 'BR22222');
  assert.ok(viaBroker.parentAdminAssignedAt instanceof Date);
  assert.strictEqual(viaBroker.referredByPartnerId, null);

  const none = await signupOwnership(req, null);
  assert.ok(Object.values(none).every((v) => v === null), 'no ref → nobody');

  // On a tenant's own domain the host decides the pool; a partner link still earns.
  hostTenant = TENANT;
  const onTenant = await signupOwnership(req, 'MS11111');
  assert.strictEqual(onTenant.parentAdminId, TENANT._id);
  assert.strictEqual(onTenant.referredByPartnerId, MASTER._id);
  assert.strictEqual((await signupOwnership(req, 'BR22222')).parentAdminId, TENANT._id, 'host beats a broker ref');

  console.log('referralSignup.selfcheck: all cases pass');
})().catch((err) => { console.error(err); process.exit(1); });
