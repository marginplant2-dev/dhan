/**
 * Master / Referral Partner commission: the split and who gets paid. No DB.
 *
 *   node server/scripts/partnerCommission.selfcheck.js
 *
 * The platform pays base × Master% once. A Partner's slice comes out of the
 * Master's share and is capped at the Master's %, so the Master never goes
 * negative even after the admin lowers the Master's %.
 */
const assert = require('assert');
const mongoose = require('mongoose');
const { splitCommission, planCommission, referralAssignment } = require('../services/partnerCommission.service');
const PartnerCommission = require('../models/PartnerCommission');

const split = (b, m, p) => splitCommission(b, m, p);
assert.deepStrictEqual(split(100, 20, null), { masterAmount: 20, partnerAmount: 0, partnerPercentApplied: null });
assert.deepStrictEqual(split(100, 20, 10), { masterAmount: 10, partnerAmount: 10, partnerPercentApplied: 10 });
assert.deepStrictEqual(split(100, 20, 30), { masterAmount: 0, partnerAmount: 20, partnerPercentApplied: 20 });
assert.deepStrictEqual(split(2700, 20, 10), { masterAmount: 270, partnerAmount: 270, partnerPercentApplied: 10 });
assert.deepStrictEqual(split(333, 10, 3), { masterAmount: 23.31, partnerAmount: 9.99, partnerPercentApplied: 3 });
assert.strictEqual(split(0, 20, 10), null);
assert.strictEqual(split(100, 0, 10), null);
assert.strictEqual(split(-5, 20, null), null);
assert.strictEqual(split(NaN, 20, null), null);

/* ── who earns ─────────────────────────────────────────────────────────── */
const id = () => new mongoose.Types.ObjectId();
const master = { _id: id(), oderId: 'MS11111', role: 'master', isActive: true, challengeSharePercent: 20 };
const partner = { _id: id(), oderId: 'RP22222', role: 'referral_partner', isActive: true, challengeSharePercent: 10, parentId: master._id };
const joined = new Date('2026-11-01T00:00:00Z');
const user = { _id: id(), name: 'Asha', referredByPartnerId: partner._id, referredByPartnerAt: joined };
const tx = {
  _id: id(),
  createdAt: new Date('2026-11-20T00:00:00Z'),
  challengePurchaseInfo: { challengeName: '2-Step', fundSize: 500000, finalFee: 100, couponType: 'ib' },
};
const account = { _id: id(), initialBalance: 500000 };
const plan = (over) => planCommission({ tx, account, user, owner: partner, master, ...over });

const row = plan({});
assert.strictEqual(String(row.transactionId), String(tx._id));
assert.strictEqual(String(row.masterId), String(master._id));
assert.strictEqual(String(row.partnerId), String(partner._id));
assert.deepStrictEqual(
  [row.baseAmount, row.masterPercent, row.masterAmount, row.partnerPercent, row.partnerAmount],
  [100, 20, 10, 10, 10],
);
assert.strictEqual(row.couponType, 'ib', 'coupon type is kept on the row');
assert.strictEqual(row.buyerName, 'Asha');
assert.strictEqual(row.accountSize, 500000);
assert.strictEqual(new PartnerCommission(row).validateSync(), undefined, 'row fits the model');

// The owner lowered the Master to 5% after the Partner was set at 10%: capped.
const capped = plan({ master: { ...master, challengeSharePercent: 5 } });
assert.deepStrictEqual([capped.masterAmount, capped.partnerAmount, capped.partnerPercent], [0, 5, 5]);

// A disabled Partner: the Master takes the whole share.
const off = plan({ owner: { ...partner, isActive: false } });
assert.deepStrictEqual([off.masterAmount, off.partnerAmount, off.partnerPercent], [20, 0, null]);

// A Master's own trader.
const direct = plan({ owner: master, master: null, user: { ...user, referredByPartnerId: master._id } });
assert.deepStrictEqual([direct.masterAmount, direct.partnerId, direct.partnerAmount], [20, null, 0]);

// Nobody is paid when …
assert.strictEqual(plan({ master: { ...master, isActive: false } }), null, '… the Master is disabled');
assert.strictEqual(plan({ master: null }), null, '… the Partner has no Master');
assert.strictEqual(plan({ master: { ...master, role: 'broker' } }), null, '… the Partner\'s parent is not a Master');
assert.strictEqual(plan({ owner: { ...partner, role: 'broker' } }), null, '… the owner is not a partner role');
assert.strictEqual(plan({ owner: null }), null, '… the owner is gone');
assert.strictEqual(plan({ user: null }), null, '… the buyer is gone');
assert.strictEqual(plan({ user: { ...user, referredByPartnerAt: new Date('2026-12-01') } }), null, '… the buy predates the referral');
assert.strictEqual(plan({ tx: { ...tx, challengePurchaseInfo: { ...tx.challengePurchaseInfo, finalFee: 0 } } }), null, '… the challenge was free');

/* ── where a referral link puts a new user ─────────────────────────────── */
assert.strictEqual(referralAssignment({ role: 'master', isActive: true }), 'partner');
assert.strictEqual(referralAssignment({ role: 'referral_partner' }), 'partner');
assert.strictEqual(referralAssignment({ role: 'sub_admin', isActive: true }), 'parent');
assert.strictEqual(referralAssignment({ role: 'broker' }), 'parent');
assert.strictEqual(referralAssignment({ role: 'master', isActive: false }), null);
assert.strictEqual(referralAssignment({ role: 'broker', isActive: false }), null);
assert.strictEqual(referralAssignment(null), null);

/* ── panel helpers ─────────────────────────────────────────────────────── */
const { istMonthStart, parsePercent, signupLink } = require('../services/partnerCommission.service');
// 1 Dec 00:10 IST is still 30 Nov in UTC; the IST month has already turned.
assert.strictEqual(istMonthStart(new Date('2026-11-30T18:40:00Z')).toISOString(), '2026-11-30T18:30:00.000Z');
assert.strictEqual(istMonthStart(new Date('2026-11-30T18:20:00Z')).toISOString(), '2026-10-31T18:30:00.000Z');
assert.strictEqual(istMonthStart(new Date('2026-11-15T06:00:00Z')).toISOString(), '2026-10-31T18:30:00.000Z');

assert.strictEqual(parsePercent(20), 20);
assert.strictEqual(parsePercent('12.5'), 12.5);
assert.strictEqual(parsePercent(0), 0);
assert.strictEqual(parsePercent(100), 100);
for (const bad of [101, -1, '', ' ', 'abc', null, undefined, NaN, Infinity, {}, [], true]) {
  assert.strictEqual(parsePercent(bad), null, `parsePercent(${JSON.stringify(bad)})`);
}

const { newAccountError } = require('../services/partnerCommission.service');
assert.strictEqual(newAccountError({ name: 'Ravi', email: 'ravi@example.com', password: 'secret1' }), null);
assert.ok(newAccountError({ name: ' ', email: 'ravi@example.com', password: 'secret1' }), 'blank name');
assert.ok(newAccountError({ name: 'Ravi', email: 'not-an-email', password: 'secret1' }), 'bad email');
assert.ok(newAccountError({ name: 'Ravi', email: { $ne: null }, password: 'secret1' }), 'object email');
assert.ok(newAccountError({ name: 'Ravi', email: 'ravi@example.com', password: '12345' }), 'short password');

delete process.env.FRONTEND_URL;
assert.strictEqual(signupLink('MS12345'), 'https://dhanfunded.com/register?ref=MS12345');
process.env.FRONTEND_URL = 'https://staging.example.com/';
assert.strictEqual(signupLink('RP1'), 'https://staging.example.com/register?ref=RP1');

console.log('partnerCommission.selfcheck: all cases pass');
