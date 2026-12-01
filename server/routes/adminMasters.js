/**
 * /api/admin/masters: super admin manages Masters (and reads their Partners).
 *
 * Mounted after enforceAdminPermissionByRoute, which sets req.admin. Lowering
 * a Master's % does not touch its Partners: commission caps a Partner at the
 * Master's current % when each purchase is recorded.
 */
const express = require('express');
const Admin = require('../models/Admin');
const svc = require('../services/partnerCommission.service');

const router = express.Router();
const OBJECT_ID = /^[a-f\d]{24}$/i;

const fail = (res, code, error) => res.status(code).json({ success: false, error });
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error('[admin/masters]', req.method, req.path, err.message);
    fail(res, 500, 'Something went wrong');
  }
};

router.use((req, res, next) => (req.admin?.role === 'super_admin' ? next() : fail(res, 403, 'Super admin only')));

const findMaster = (id) => (OBJECT_ID.test(String(id)) ? Admin.findOne({ _id: id, role: 'master' }) : null);
const masterView = async (id) => (await svc.listMasters({ _id: id }))[0] || null;

router.get('/', handle(async (req, res) => {
  res.json({ success: true, masters: await svc.listMasters() });
}));

router.post('/', handle(async (req, res) => {
  const { name, email, phone, password, challengeSharePercent } = req.body || {};
  const invalid = svc.newAccountError({ name, email, password });
  if (invalid) return fail(res, 400, invalid);
  const pct = svc.parsePercent(challengeSharePercent);
  if (pct === null) return fail(res, 400, 'challengeSharePercent must be between 0 and 100');
  if (phone !== undefined && phone !== null && typeof phone !== 'string') return fail(res, 400, 'Invalid phone');

  const cleanEmail = email.trim().toLowerCase();
  if (await Admin.exists({ email: cleanEmail })) return fail(res, 400, 'Email already exists');
  let master;
  try {
    master = await new Admin({
      oderId: await Admin.generateAdminId('master'),
      name: name.trim(),
      email: cleanEmail,
      phone: (phone || '').trim().slice(0, 20),
      password,
      role: 'master',
      challengeSharePercent: pct,
      createdBy: req.admin._id,
    }).save();
  } catch (err) {
    if (err?.code === 11000) return fail(res, 400, 'Email already exists');
    throw err;
  }
  res.json({ success: true, master: await masterView(master._id) });
}));

router.patch('/:id', handle(async (req, res) => {
  const master = await findMaster(req.params.id);
  if (!master) return fail(res, 404, 'Master not found');

  const { name, challengeSharePercent, isActive, password } = req.body || {};
  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) return fail(res, 400, 'Name is required (max 100 characters)');
    master.name = name.trim();
  }
  if (challengeSharePercent !== undefined) {
    const pct = svc.parsePercent(challengeSharePercent);
    if (pct === null) return fail(res, 400, 'challengeSharePercent must be between 0 and 100');
    master.challengeSharePercent = pct;
  }
  if (isActive !== undefined) {
    if (typeof isActive !== 'boolean') return fail(res, 400, 'isActive must be true or false');
    master.isActive = isActive;
  }
  if (password !== undefined) {
    if (typeof password !== 'string' || password.length < 6) return fail(res, 400, 'Password must be at least 6 characters');
    master.password = password;
  }
  await master.save();
  res.json({ success: true, master: await masterView(master._id) });
}));

router.get('/:id/partners', handle(async (req, res) => {
  const master = await findMaster(req.params.id);
  if (!master) return fail(res, 404, 'Master not found');
  res.json({ success: true, partners: await svc.listPartners(master._id) });
}));

module.exports = router;
