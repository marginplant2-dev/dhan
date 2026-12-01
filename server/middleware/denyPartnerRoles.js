/**
 * Master / Referral Partner accounts have their own API (/api/partner-panel)
 * and must never reach /api/admin/*, mapped or not. Mounted on /api/admin
 * before every admin router, including the ones ahead of the permission
 * chokepoint.
 *
 * Handles both admin credential forms: a JWT (role claim, or the Admin its id
 * names) and the admin panels' `admin-<ObjectId>` token. No or bad token →
 * next(): the existing guards answer those.
 */
const jwt = require('jsonwebtoken');
const Admin = require('../models/Admin');

const { PARTNER_ROLES } = Admin;
const OBJECT_ID = /^[a-f\d]{24}$/i;

const deny = (res) => res.status(403).json({ success: false, error: 'Not available for partner accounts' });

async function denyPartnerRoles(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return next();
  try {
    let id;
    if (token.startsWith('admin-')) {
      id = token.slice('admin-'.length);
    } else {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      if (PARTNER_ROLES.includes(decoded?.role)) return deny(res);
      id = decoded?.id;
    }
    if (OBJECT_ID.test(String(id || ''))) {
      const admin = await Admin.findById(id).select('role').lean();
      if (admin && PARTNER_ROLES.includes(admin.role)) return deny(res);
    }
  } catch {
    // Invalid/expired token: resolveAdminFromRequest (which also refuses
    // partner roles) or the route's own guard answers it.
  }
  return next();
}

module.exports = denyPartnerRoles;
