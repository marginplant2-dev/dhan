/**
 * /api/partner-panel: the Master / Referral Partner panel API.
 *
 * Only `master` and `referral_partner` Admin accounts get in, and every query
 * is scoped to the caller server-side:
 *   - a Partner sees users with referredByPartnerId = self and commission rows
 *     with partnerId = self;
 *   - a Master sees users of self + own Partners and rows with masterId = self.
 * Traders are exposed by name and join date only.
 */
const express = require('express');
const jwt = require('jsonwebtoken');
const Admin = require('../models/Admin');
const User = require('../models/User');
const PartnerCommission = require('../models/PartnerCommission');
const svc = require('../services/partnerCommission.service');

const router = express.Router();
const { PARTNER_ROLES } = Admin;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const LOCK_AFTER = 5;
const LOCK_MS = 30 * 60000;

const fail = (res, code, error) => res.status(code).json({ success: false, error });
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error('[partner-panel]', req.method, req.path, err.message);
    fail(res, 500, 'Something went wrong');
  }
};

function paging(q) {
  const page = Math.max(1, parseInt(q.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(q.limit, 10) || 50));
  return { page, limit, skip: (page - 1) * limit };
}

const isMaster = (me) => me.role === 'master';

async function profileOf(me) {
  const master = me.role === 'referral_partner' && me.parentId
    ? await Admin.findById(me.parentId).select('name').lean()
    : null;
  return {
    id: String(me._id),
    oderId: me.oderId,
    name: me.name,
    email: me.email,
    role: me.role,
    challengeSharePercent: me.challengeSharePercent || 0,
    referralLink: svc.signupLink(me.oderId),
    masterName: master?.name || null,
  };
}

/** Owner ids whose traders the caller may see, plus Partner names (Master only). */
async function network(me) {
  if (!isMaster(me)) return { ids: [me._id], partnerNames: new Map() };
  const partners = await Admin.find({ parentId: me._id, role: 'referral_partner' }).select('name').lean();
  return {
    ids: [me._id, ...partners.map((p) => p._id)],
    partnerNames: new Map(partners.map((p) => [String(p._id), p.name])),
  };
}

const earningsFilter = (me) => (isMaster(me) ? { masterId: me._id } : { partnerId: me._id });

/* ── login (no token) ─────────────────────────────────────────────────── */

router.post('/login', handle(async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) return fail(res, 400, 'Email and password are required');

  const admin = await Admin.findOne({ email });
  if (!admin || !PARTNER_ROLES.includes(admin.role)) return fail(res, 401, 'Invalid credentials');

  if (admin.lockUntil && admin.lockUntil > Date.now()) {
    return fail(res, 423, `Account locked. Try again in ${Math.ceil((admin.lockUntil - Date.now()) / 60000)} minutes.`);
  }
  if (!(await admin.comparePassword(password))) {
    admin.loginAttempts = (admin.loginAttempts || 0) + 1;
    if (admin.loginAttempts >= LOCK_AFTER) {
      admin.lockUntil = new Date(Date.now() + LOCK_MS);
      admin.loginAttempts = 0;
    }
    await admin.save();
    return fail(res, 401, 'Invalid credentials');
  }
  // Checked after the password so a stranger cannot probe which accounts exist.
  if (!admin.isActive) return fail(res, 401, 'Account is disabled');

  admin.loginAttempts = 0;
  admin.lockUntil = null;
  admin.lastLogin = new Date();
  await admin.save();

  const token = jwt.sign({ id: String(admin._id), role: admin.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.json({ success: true, token, profile: await profileOf(admin) });
}));

/* ── everything below needs a live Master / Partner token ─────────────── */

router.use(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return fail(res, 401, 'Unauthorized');
  }
  if (!PARTNER_ROLES.includes(decoded?.role) || !OBJECT_ID.test(String(decoded?.id || ''))) {
    return fail(res, 401, 'Unauthorized');
  }
  try {
    // Loaded on every request, so disabling an account cuts it off at once.
    const me = await Admin.findById(decoded.id)
      .select('oderId name email role isActive challengeSharePercent parentId')
      .lean();
    if (!me || !me.isActive || !PARTNER_ROLES.includes(me.role)) return fail(res, 401, 'Unauthorized');
    req.partner = me;
    return next();
  } catch (err) {
    console.error('[partner-panel] auth lookup', err.message);
    return fail(res, 500, 'Something went wrong');
  }
});

router.get('/me', handle(async (req, res) => {
  res.json({ success: true, profile: await profileOf(req.partner) });
}));

router.get('/stats', handle(async (req, res) => {
  const me = req.partner;
  const { ids } = await network(me);
  const amount = isMaster(me) ? '$masterAmount' : '$partnerAmount';
  const [users, agg] = await Promise.all([
    User.countDocuments({ referredByPartnerId: { $in: ids } }),
    PartnerCommission.aggregate([
      { $match: earningsFilter(me) },
      {
        $group: {
          _id: null,
          n: { $sum: 1 },
          total: { $sum: amount },
          month: { $sum: { $cond: [{ $gte: ['$createdAt', svc.istMonthStart()] }, amount, 0] } },
        },
      },
    ]),
  ]);
  const a = agg[0] || {};
  res.json({
    success: true,
    stats: {
      users,
      challengesBought: a.n || 0,
      totalEarned: svc.round2(a.total || 0),
      earnedThisMonth: svc.round2(a.month || 0),
    },
  });
}));

router.get('/users', handle(async (req, res) => {
  const { skip, limit } = paging(req.query);
  const { ids, partnerNames } = await network(req.partner);
  const filter = { referredByPartnerId: { $in: ids } };
  const [rows, total] = await Promise.all([
    User.find(filter).select('name createdAt referredByPartnerId').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  res.json({
    success: true,
    users: rows.map((u) => ({
      name: u.name || '',
      joinedAt: u.createdAt,
      partnerName: partnerNames.get(String(u.referredByPartnerId)) || null,
    })),
    total,
  });
}));

router.get('/earnings', handle(async (req, res) => {
  const me = req.partner;
  const master = isMaster(me);
  const { skip, limit } = paging(req.query);
  const filter = earningsFilter(me);
  const [rows, total, { partnerNames }] = await Promise.all([
    PartnerCommission.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    PartnerCommission.countDocuments(filter),
    network(me),
  ]);
  res.json({
    success: true,
    rows: rows.map((r) => ({
      createdAt: r.createdAt,
      buyerName: r.buyerName,
      challengeName: r.challengeName,
      accountSize: r.accountSize,
      baseAmount: r.baseAmount,
      myPercent: master ? r.masterPercent : (r.partnerPercent ?? 0),
      myAmount: master ? r.masterAmount : r.partnerAmount,
      partnerName: master && r.partnerId ? (partnerNames.get(String(r.partnerId)) || null) : null,
      partnerAmount: master && r.partnerId ? r.partnerAmount : null,
    })),
    total,
  });
}));

/* ── Master only: own Referral Partners ───────────────────────────────── */

const masterOnly = (req, res, next) => (isMaster(req.partner) ? next() : fail(res, 403, 'Masters only'));
const partnerView = async (me, id) => (await svc.listPartners(me._id)).find((p) => p.id === String(id)) || null;
const overOwn = (me) => `A Partner's share cannot be more than your own ${me.challengeSharePercent || 0}%`;

router.get('/partners', masterOnly, handle(async (req, res) => {
  res.json({ success: true, partners: await svc.listPartners(req.partner._id) });
}));

router.post('/partners', masterOnly, handle(async (req, res) => {
  const me = req.partner;
  const { name, email, password, challengeSharePercent } = req.body || {};
  const invalid = svc.newAccountError({ name, email, password });
  if (invalid) return fail(res, 400, invalid);
  const pct = svc.parsePercent(challengeSharePercent);
  if (pct === null) return fail(res, 400, 'challengeSharePercent must be between 0 and 100');
  if (pct > (me.challengeSharePercent || 0)) return fail(res, 400, overOwn(me));

  const cleanEmail = email.trim().toLowerCase();
  if (await Admin.exists({ email: cleanEmail })) return fail(res, 400, 'Email already exists');
  let partner;
  try {
    partner = await new Admin({
      oderId: await Admin.generateAdminId('referral_partner'),
      name: name.trim(),
      email: cleanEmail,
      password,
      role: 'referral_partner',
      parentId: me._id,
      parentOderId: me.oderId,
      createdBy: me._id,
      challengeSharePercent: pct,
    }).save();
  } catch (err) {
    if (err?.code === 11000) return fail(res, 400, 'Email already exists');
    throw err;
  }
  res.json({ success: true, partner: await partnerView(me, partner._id) });
}));

router.patch('/partners/:id', masterOnly, handle(async (req, res) => {
  const me = req.partner;
  // Another Master's Partner is indistinguishable from a missing one.
  const partner = OBJECT_ID.test(req.params.id)
    ? await Admin.findOne({ _id: req.params.id, parentId: me._id, role: 'referral_partner' })
    : null;
  if (!partner) return fail(res, 404, 'Partner not found');

  const { challengeSharePercent, isActive, password } = req.body || {};
  if (challengeSharePercent !== undefined) {
    const pct = svc.parsePercent(challengeSharePercent);
    if (pct === null) return fail(res, 400, 'challengeSharePercent must be between 0 and 100');
    if (pct > (me.challengeSharePercent || 0)) return fail(res, 400, overOwn(me));
    partner.challengeSharePercent = pct;
  }
  if (isActive !== undefined) {
    if (typeof isActive !== 'boolean') return fail(res, 400, 'isActive must be true or false');
    partner.isActive = isActive;
  }
  if (password !== undefined) {
    if (typeof password !== 'string' || password.length < 6) return fail(res, 400, 'Password must be at least 6 characters');
    partner.password = password;
  }
  await partner.save();
  res.json({ success: true, partner: await partnerView(me, partner._id) });
}));

module.exports = router;
