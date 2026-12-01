/**
 * Master / Referral Partner credentials never reach /api/admin/*. No DB: the
 * Admin lookup is stubbed.
 *
 *   node server/scripts/denyPartnerRoles.selfcheck.js
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'selfcheck-secret';
const assert = require('assert');
const jwt = require('jsonwebtoken');
const Admin = require('../models/Admin');
const denyPartnerRoles = require('../middleware/denyPartnerRoles');

const MASTER_ID = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const BROKER_ID = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const roles = { [MASTER_ID]: 'master', [BROKER_ID]: 'broker' };
let lookups = 0;
// Serves both `findById(id).select().lean()` and a bare `await findById(id)`.
Admin.findById = (id) => {
  lookups += 1;
  const doc = roles[id] ? { _id: id, role: roles[id], isActive: true } : null;
  return {
    select: () => ({ lean: async () => doc }),
    then: (ok, ko) => Promise.resolve(doc).then(ok, ko),
  };
};
const { resolveAdminFromRequest } = require('../middleware/adminPermission');

async function run(authorization) {
  const req = { headers: authorization ? { authorization } : {} };
  const out = { status: null, body: null, next: false };
  const res = {
    status(code) { out.status = code; return this; },
    json(body) { out.body = body; return this; },
  };
  await denyPartnerRoles(req, res, () => { out.next = true; });
  return out;
}
const sign = (payload) => `Bearer ${jwt.sign(payload, process.env.JWT_SECRET)}`;

(async () => {
  for (const role of ['master', 'referral_partner']) {
    const r = await run(sign({ role }));
    assert.strictEqual(r.status, 403, `${role} JWT → 403`);
    assert.deepStrictEqual(r.body, { success: false, error: 'Not available for partner accounts' });
    assert.strictEqual(r.next, false);
  }

  // The admin-panel token form: role comes from the Admin record.
  assert.strictEqual((await run(`Bearer admin-${MASTER_ID}`)).status, 403, 'admin-<master id> → 403');
  assert.strictEqual((await run(`Bearer admin-${BROKER_ID}`)).next, true, 'admin-<broker id> → next');
  assert.strictEqual((await run(sign({ id: MASTER_ID }))).status, 403, 'JWT naming a master id → 403');

  assert.strictEqual((await run(sign({ role: 'sub_admin' }))).next, true, 'sub_admin → next');
  assert.strictEqual((await run(sign({ id: BROKER_ID }))).next, true, 'user/admin JWT → next');

  // No / bad credentials are the existing guards' business, and cost no lookup.
  lookups = 0;
  assert.strictEqual((await run(null)).next, true, 'no header → next');
  assert.strictEqual((await run('Bearer not-a-jwt')).next, true, 'garbage → next');
  assert.strictEqual((await run('Bearer admin-xyz')).next, true, 'bad admin id → next');
  assert.strictEqual(lookups, 0, 'no DB lookup without a usable token');

  // The shared admin resolver (used by every admin guard, including
  // /api/prop/admin and /api/ai-options) refuses partner roles too.
  const resolve = (authorization) => resolveAdminFromRequest({ headers: { authorization } });
  assert.strictEqual(await resolve(`Bearer admin-${MASTER_ID}`), null, 'resolver: admin-<master> → null');
  assert.strictEqual(await resolve(sign({ id: MASTER_ID, role: 'master' })), null, 'resolver: master JWT → null');
  assert.strictEqual((await resolve(`Bearer admin-${BROKER_ID}`))?.role, 'broker', 'resolver: broker unchanged');

  console.log('denyPartnerRoles.selfcheck: all cases pass');
})().catch((err) => { console.error(err); process.exit(1); });
