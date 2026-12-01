/**
 * Master / Referral Partner commission on challenge purchases.
 *
 * Attribution lives on User.referredByPartner* (never parentAdminId, which
 * would move the trader out of the platform admin's pool). A purchase pays
 * base × Master% once; a Partner's slice, capped at the Master's %, comes out
 * of the Master's share.
 */
const PartnerCommission = require('../models/PartnerCommission');
const { PARTNER_ROLES } = require('../models/Admin');
const { earnsFrom } = require('./revenueAttribution');

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** → null | { masterAmount, partnerAmount, partnerPercentApplied } */
function splitCommission(base, masterPct, partnerPct) {
  const b = Number(base);
  const m = Number(masterPct);
  if (!(b > 0) || !(m > 0)) return null;
  const masterShare = round2((b * m) / 100);
  if (partnerPct == null) return { masterAmount: masterShare, partnerAmount: 0, partnerPercentApplied: null };
  const applied = Math.max(0, Math.min(Number(partnerPct) || 0, m));
  const partnerAmount = round2((b * applied) / 100);
  return { masterAmount: round2(masterShare - partnerAmount), partnerAmount, partnerPercentApplied: applied };
}

/**
 * Where a sign-up through `?ref=<admin>` lands:
 *   'partner' → User.referredByPartner* (Master / Referral Partner)
 *   'parent'  → User.parentAdmin* (sub-admin, broker: today's behaviour)
 *   null      → nobody (unknown or disabled admin)
 */
function referralAssignment(admin) {
  if (!admin || admin.isActive === false) return null;
  return PARTNER_ROLES.includes(admin.role) ? 'partner' : 'parent';
}

/**
 * Pure: the PartnerCommission row a purchase should produce, or null.
 * `owner` is the Admin at user.referredByPartnerId; `master` is the owner's
 * parent when the owner is a Referral Partner.
 */
function planCommission({ tx, account, user, owner, master }) {
  if (!tx || !user || !owner || !PARTNER_ROLES.includes(owner.role)) return null;
  const isPartner = owner.role === 'referral_partner';
  const m = isPartner ? master : owner;
  if (!m || m.role !== 'master' || m.isActive === false) return null;
  if (!earnsFrom(tx.createdAt, user.referredByPartnerAt)) return null;

  const info = tx.challengePurchaseInfo || {};
  const base = Number(info.finalFee) || 0;
  // A disabled Partner earns nothing; the Master keeps the whole share.
  const partnerPct = isPartner && owner.isActive !== false ? owner.challengeSharePercent : null;
  const split = splitCommission(base, m.challengeSharePercent, partnerPct);
  if (!split) return null;

  return {
    transactionId: tx._id,
    challengeAccountId: account?._id || info.challengeAccountId || null,
    buyerUserId: user._id,
    buyerName: user.name || '',
    challengeName: info.challengeName || '',
    accountSize: Number(info.fundSize) || Number(account?.initialBalance) || 0,
    baseAmount: base,
    couponType: info.couponType || null,
    masterId: m._id,
    masterPercent: Number(m.challengeSharePercent),
    masterAmount: split.masterAmount,
    partnerId: isPartner ? owner._id : null,
    partnerPercent: split.partnerPercentApplied,
    partnerAmount: split.partnerAmount,
  };
}

const ADMIN_FIELDS = 'role isActive challengeSharePercent parentId';

/**
 * Write the commission row for an approved challenge_purchase. Idempotent on
 * transactionId: a second call (webhook + polling, backfill) returns null.
 */
async function recordForTransaction(tx, account) {
  const User = require('../models/User');
  const Admin = require('../models/Admin');

  const fields = 'name referredByPartnerId referredByPartnerAt';
  const user = account?.userId
    ? await User.findById(account.userId).select(fields).lean()
    : await User.findOne({ oderId: tx.oderId }).select(fields).lean();
  if (!user?.referredByPartnerId) return null;

  const owner = await Admin.findById(user.referredByPartnerId).select(ADMIN_FIELDS).lean();
  const master = owner?.role === 'referral_partner' && owner.parentId
    ? await Admin.findById(owner.parentId).select(ADMIN_FIELDS).lean()
    : null;

  const row = planCommission({ tx, account, user, owner, master });
  if (!row) return null;
  try {
    // init() is memoised; awaiting it guarantees the unique index exists, so
    // two racing approvals can never both insert.
    await PartnerCommission.init();
    return await PartnerCommission.create(row);
  } catch (err) {
    if (err?.code === 11000) return null; // already recorded
    throw err;
  }
}

/* ── helpers shared by /api/partner-panel and /api/admin/masters ─────────── */

const IST_OFFSET_MS = 330 * 60000; // India has no DST

/** Start of the current calendar month in IST, as a UTC instant. */
function istMonthStart(now = new Date()) {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_OFFSET_MS);
}

/** A 0–100 percentage from a number or numeric string, else null. */
function parsePercent(v) {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

/** Validation message for a new Master / Partner login, or null when fine. */
function newAccountError({ name, email, password } = {}) {
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) return 'Name is required (max 100 characters)';
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'A valid email is required';
  if (typeof password !== 'string' || password.length < 6) return 'Password must be at least 6 characters';
  return null;
}

const signupLink = (oderId) =>
  `${String(process.env.FRONTEND_URL || 'https://dhanfunded.com').replace(/\/+$/, '')}/register?ref=${encodeURIComponent(oderId)}`;

/** Map of String(referredByPartnerId) → number of users, for these owners. */
async function userCountsByOwner(ownerIds) {
  const User = require('../models/User');
  const rows = await User.aggregate([
    { $match: { referredByPartnerId: { $in: ownerIds } } },
    { $group: { _id: '$referredByPartnerId', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

/** A Master's Referral Partners with traders, challenges and earnings. */
async function listPartners(masterId) {
  const Admin = require('../models/Admin');
  const partners = await Admin.find({ parentId: masterId, role: 'referral_partner' })
    .select('oderId name email challengeSharePercent isActive createdAt')
    .sort({ createdAt: -1 })
    .lean();
  const ids = partners.map((p) => p._id);
  const [users, sales] = await Promise.all([
    userCountsByOwner(ids),
    PartnerCommission.aggregate([
      { $match: { partnerId: { $in: ids } } },
      { $group: { _id: '$partnerId', n: { $sum: 1 }, earned: { $sum: '$partnerAmount' } } },
    ]),
  ]);
  const saleOf = new Map(sales.map((s) => [String(s._id), s]));
  return partners.map((p) => ({
    id: String(p._id),
    oderId: p.oderId,
    name: p.name,
    email: p.email,
    challengeSharePercent: p.challengeSharePercent || 0,
    isActive: p.isActive !== false,
    users: users.get(String(p._id)) || 0,
    challengesBought: saleOf.get(String(p._id))?.n || 0,
    totalEarned: round2(saleOf.get(String(p._id))?.earned || 0),
    referralLink: signupLink(p.oderId),
  }));
}

/** Masters (optionally narrowed by `filter`) with their network's totals. */
async function listMasters(filter = {}) {
  const Admin = require('../models/Admin');
  const masters = await Admin.find({ ...filter, role: 'master' })
    .select('oderId name email phone challengeSharePercent isActive createdAt')
    .sort({ createdAt: -1 })
    .lean();
  const masterIds = masters.map((m) => m._id);
  const partners = await Admin.find({ role: 'referral_partner', parentId: { $in: masterIds } }).select('parentId').lean();

  const [userCounts, sales] = await Promise.all([
    userCountsByOwner([...masterIds, ...partners.map((p) => p._id)]),
    PartnerCommission.aggregate([
      { $match: { masterId: { $in: masterIds } } },
      { $group: { _id: '$masterId', n: { $sum: 1 }, total: { $sum: { $add: ['$masterAmount', '$partnerAmount'] } } } },
    ]),
  ]);
  const saleOf = new Map(sales.map((s) => [String(s._id), s]));
  const partnersOf = new Map();
  for (const p of partners) {
    const k = String(p.parentId);
    partnersOf.set(k, [...(partnersOf.get(k) || []), String(p._id)]);
  }

  return masters.map((m) => {
    const id = String(m._id);
    const network = [id, ...(partnersOf.get(id) || [])];
    return {
      id,
      oderId: m.oderId,
      name: m.name,
      email: m.email,
      phone: m.phone || '',
      challengeSharePercent: m.challengeSharePercent || 0,
      isActive: m.isActive !== false,
      users: network.reduce((sum, k) => sum + (userCounts.get(k) || 0), 0),
      partners: network.length - 1,
      challengesBought: saleOf.get(id)?.n || 0,
      totalCommission: round2(saleOf.get(id)?.total || 0),
      referralLink: signupLink(m.oderId),
      createdAt: m.createdAt,
    };
  });
}

module.exports = {
  splitCommission,
  referralAssignment,
  planCommission,
  recordForTransaction,
  round2,
  istMonthStart,
  parsePercent,
  newAccountError,
  signupLink,
  listPartners,
  listMasters,
};
