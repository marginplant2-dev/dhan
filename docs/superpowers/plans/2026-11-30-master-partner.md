# Master & Referral Partner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin-created Masters and Master-created Referral Partners, each with a login at `/master`, a sign-up link, a list of their traders (names only), and earnings from challenge purchases.

**Architecture:**
- Two new `Admin` roles, `master` and `referral_partner`. A Partner's `parentId` is its Master.
- A purchase's commission is written once, inside `approveChallengeBuy`, to a new `PartnerCommission` collection.
- Masters and Partners use their own narrow API, `/api/partner-panel`. They are hard-blocked from every `/api/admin/*` route.
- The client adds a `/master` panel and an admin "Masters" page. The client also stores `?ref=` so Google sign-ups join the right owner.

**Tech Stack:** Node/Express/Mongoose (server), React 19 + react-router 7 + Vite (client). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-30-master-partner-design.md`

## Global Constraints

- Percentages are 0–100. A Partner's % must be ≤ its Master's current % when written. At compute time the Partner's % is `min(P.pct, M.pct)`.
- Commission base = `tx.challengePurchaseInfo.finalFee`.
  - Amounts are rounded to 2 decimals.
  - `masterAmount = round2(base*M/100) − partnerAmount`.
- One commission row per transaction (unique `transactionId`). Recording must never throw out of `approveChallengeBuy`.
- Masters and Partners see trader **name and join date only**: no email, phone, balance or trades.
- `master` and `referral_partner` tokens get **403 on every `/api/admin/*` route**. The one exception is `POST /api/admin/auth/login`, which takes no token.
- Login link: `https://dhanfunded.com/master`. Sign-up link: `${FRONTEND_URL || 'https://dhanfunded.com'}/register?ref=<oderId>`.
- Admin ID prefixes: `MS` for master, `RP` for referral_partner.
- Client storage keys:
  - `df-master-token` and `df-master-profile` for the panel session.
  - `df-ref` holds JSON `{ ref, at }` and expires after 30 days.
- Production DB: changes are additive only. No migration of existing documents.

## Shared API contract (all three tracks build against this)

Partner panel. Auth header `Authorization: Bearer <df-master-token>`. All JSON is `{ success, ... }`.

- `POST /api/partner-panel/login {email, password}` → `{ token, profile }`
  - Only `master` and `referral_partner` admins that are `isActive` can log in.
- `GET /api/partner-panel/me` → `{ profile }`
  - `profile = { id, oderId, name, email, role, challengeSharePercent, referralLink, masterName|null }`
- `GET /api/partner-panel/stats` → `{ stats: { users, challengesBought, totalEarned, earnedThisMonth } }`
- `GET /api/partner-panel/users?page=1&limit=50` → `{ users: [{ name, joinedAt, partnerName|null }], total }`
  - The Master view includes its Partners' traders. `partnerName` is null for the Master's own direct traders.
- `GET /api/partner-panel/earnings?page=1&limit=50` → `{ rows: [{ createdAt, buyerName, challengeName, accountSize, baseAmount, myPercent, myAmount, partnerName|null, partnerAmount|null }], total }`
- Master only (a Partner gets 403):
  - `GET /api/partner-panel/partners` → `{ partners: [{ id, oderId, name, email, challengeSharePercent, isActive, users, challengesBought, totalEarned, referralLink }] }`
  - `POST /api/partner-panel/partners {name, email, password, challengeSharePercent}` → `{ partner }`
  - `PATCH /api/partner-panel/partners/:id {challengeSharePercent?, isActive?, password?}` → `{ partner }`
    - Returns 404 unless the Partner's `parentId` is the caller.

Admin side. Auth header `Authorization: Bearer <dhanfunded-admin-token>`, super_admin only, anyone else 403.

- `GET /api/admin/masters` → `{ masters: [{ id, oderId, name, email, phone, challengeSharePercent, isActive, users, partners, challengesBought, totalCommission, referralLink, createdAt }] }`
  - `users` counts the Master's own traders plus its Partners' traders.
  - `totalCommission` = Master amount + Partner amount.
- `POST /api/admin/masters {name, email, phone?, password, challengeSharePercent}` → `{ master }`
- `PATCH /api/admin/masters/:id {name?, challengeSharePercent?, isActive?, password?}` → `{ master }`
- `GET /api/admin/masters/:id/partners` → `{ partners: [...as above] }`

Google sign-up: `POST /api/auth/google {credential, ref?}`.

## Review Focus

1. **Master token on admin routes.** A Master's token calling `GET /api/admin/users` (unmapped and mapped routes alike) and `/api/admin/content/*` must get 403, never data.
2. **A purchase approved twice.** The webhook and polling can both call `approveChallengeBuy`, and a backfill can re-run. Exactly one `PartnerCommission` row per transaction.
3. **Partner % above the Master's.** Creating or patching a Partner above the Master's % → 400. If the admin later lowers the Master's %, existing Partners are capped at compute time, so the Master never goes negative.
4. **An existing user hits a ref link.** An existing user signing in with Google through someone's ref link keeps their current owner (`parentAdminId` unchanged).
5. **Cross-tenant reads.** A Partner or Master asking for another owner's Partner by id: PATCH on a foreign Partner → 404, and lists never include foreign rows.

---

## Track A (server), one agent, Tasks A1–A6, sequential

### Task A1: Roles, field, presets

**Files:**
- Modify: `server/models/Admin.js` (role enum ~line 257, `generateAdminId` ~384, `ROLE_PRESETS` ~90, `ROLE_INELIGIBLE_PERMISSIONS` ~143)
- Test: `server/scripts/partnerRoles.selfcheck.js`

**Interfaces:**
- Produces:
  - `Admin.role ∈ {…, 'master', 'referral_partner'}`
  - `Admin.challengeSharePercent: Number {min:0, max:100, default:0}`
  - `generateAdminId('master') → 'MS#####'` and `('referral_partner') → 'RP#####'`
  - the export `PARTNER_ROLES = ['master','referral_partner']` from `server/models/Admin.js`

- [ ] **Step 1:** Write the selfcheck. It builds `new Admin({role:'master', …})` without saving and asserts:
  - `validateSync()` passes.
  - `challengeSharePercent: 101` fails validation.
  - `sanitizePermissionsForRole('master', {'users.view':true})['users.view'] === false`. Do the same for `referral_partner`.
  - `PARTNER_ROLES` deep-equals `['master','referral_partner']`.
- [ ] **Step 2:** Run `node server/scripts/partnerRoles.selfcheck.js`. Expected: FAIL (enum/validation).
- [ ] **Step 3:** Implement:
  - Add the two roles and the field.
  - Prefixes `MS` and `RP`.
  - Presets: all keys `false`.
  - Ineligible: all `PERMISSION_KEYS`.
  - Export `PARTNER_ROLES` (and `sanitizePermissionsForRole` if not already exported).
- [ ] **Step 4:** Run the selfcheck. Expected: `partnerRoles.selfcheck: all cases pass`.
- [ ] **Step 5:** Commit: `Admin: master and referral_partner roles with a challenge share %`.

### Task A2: Commission model and split

**Files:**
- Create: `server/models/PartnerCommission.js`, `server/services/partnerCommission.service.js`
- Test: `server/scripts/partnerCommission.selfcheck.js`

**Interfaces:**
- Produces `splitCommission(base: number, masterPct: number, partnerPct: number|null) → null | { masterAmount, partnerAmount, partnerPercentApplied }`.
  - Returns null when base ≤ 0 or masterPct ≤ 0.
- Produces `recordForTransaction(tx, account) → Promise<PartnerCommission|null>`:
  - Resolves the buyer's `User.parentAdminId`, then the owner Admin and, for a Partner, its Master.
  - Skips when the owner role ∉ `PARTNER_ROLES`, the Master is inactive, or `earnsFrom(tx.createdAt, user.parentAdminAssignedAt)` is false.
  - An inactive Partner → the full share goes to the Master (`partnerPct = null`).
  - A duplicate-key error (code 11000) → returns null.
- **PartnerCommission fields:**
  - `transactionId` (ObjectId, unique), `challengeAccountId`, `buyerUserId`, `buyerName`, `challengeName`, `accountSize`, `baseAmount`
  - `masterId` (indexed), `masterPercent`, `masterAmount`
  - `partnerId` (indexed, nullable), `partnerPercent`, `partnerAmount` (default 0)
  - timestamps

- [ ] **Step 1:** Write the selfcheck asserting `splitCommission`:
  - `(100,20,null)` → `{20,0,null}`
  - `(100,20,10)` → `{10,10,10}`
  - `(100,20,30)` → `{0,20,20}`
  - `(2700,20,10)` → `{270,270,10}`
  - `(333,10,3)` → `{23.31,9.99,3}`
  - `(0,20,10)` → `null`
  - `(100,0,10)` → `null`
- [ ] **Step 2:** Run `node server/scripts/partnerCommission.selfcheck.js`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement the model and service as specified above.
- [ ] **Step 4:** Run the selfcheck. Expected: `partnerCommission.selfcheck: all cases pass`.
- [ ] **Step 5:** Commit: `Partner commission: one ledger row per approved challenge purchase`.

### Task A3: Hook and backfill

**Files:**
- Modify: `server/services/challengeApproval.service.js`, inside `approveChallengeBuy`, after `tx.status = 'approved'` is saved.
- Create: `server/scripts/backfillPartnerCommissions.js`

**Interfaces:**
- Consumes `recordForTransaction(tx, account)` (A2).

- [ ] **Step 1:** After `await tx.save()` for the approval, add `require('./partnerCommission.service').recordForTransaction(tx, account).catch(e => console.error('[partnerCommission]', e.message))`. Await it inside a try/catch that only logs.
- [ ] **Step 2:** Write the backfill script. It iterates approved challenge-buy transactions (the same `type`/`challengePurchaseInfo` shape `approveChallengeBuy` reads), calls `recordForTransaction`, and prints `inserted N, skipped M`. Running it twice inserts 0 the second time.
- [ ] **Step 3:** Run `node -e "require('./server/services/challengeApproval.service')"`. Expected: no error (module loads).
- [ ] **Step 4:** Commit: `Record Master/Partner commission when a challenge purchase is approved`.

### Task A4: Block partner roles from the admin API

**Files:**
- Create: `server/middleware/denyPartnerRoles.js`
- Modify: `server/index.js`. Mount `app.use('/api/admin', denyPartnerRoles)` **before** `app.use('/api/admin/email-templates', …)` (~line 385). Also mount it on the sub-admin/broker scoped router's prefix (`routes/adminScoped.js`, at its mount path).
- Test: `server/scripts/denyPartnerRoles.selfcheck.js`

**Interfaces:**
- Produces `denyPartnerRoles(req,res,next)`:
  - Decodes `Authorization: Bearer <jwt>` with `JWT_SECRET`, without loading the DB when there is no token.
  - If the token's `role` ∈ `PARTNER_ROLES`, or the loaded Admin's role is, it responds 403 `{success:false, error:'Not available for partner accounts'}`.
  - Otherwise it calls `next()`. A missing or invalid token → `next()`, because the existing guards handle those.

- [ ] **Step 1:** Write the selfcheck. It calls the middleware with fake `req`/`res`:
  - A JWT `{role:'master'}` → status 403.
  - `{role:'referral_partner'}` → 403.
  - `{role:'sub_admin'}` → `next` called.
  - No header → `next` called.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement and mount.
- [ ] **Step 4:** Run it. Expected: `denyPartnerRoles.selfcheck: all cases pass`.
- [ ] **Step 5:** Commit: `Partner accounts cannot reach any admin API`.

### Task A5: Partner-panel API

**Files:**
- Create: `server/routes/partnerPanel.js`
- Modify: `server/index.js`. Mount `app.use('/api/partner-panel/login', adminAuthLimiter)` and `app.use('/api/partner-panel', require('./routes/partnerPanel'))`.

**Interfaces:**
- Implements the "Partner panel" contract above.
- **Login:**
  - Same password, `isActive` and lock checks as `/api/admin/auth/login` (index.js ~11901).
  - Rejects other roles with 401 `Invalid credentials`.
  - Signs `{id, role}` with `JWT_SECRET`, 7d.
- **Auth middleware:** verifies the JWT, loads the Admin, and requires `PARTNER_ROLES` and `isActive`. Otherwise 401.
- **Scoping:**
  - A Partner's users are `User.find({parentAdminId: self})`.
  - A Master's users are `{parentAdminId: {$in: [self, ...partnerIds]}}`.
  - Earnings use `PartnerCommission` filtered by `partnerId: self` (Partner, myAmount = `partnerAmount`, myPercent = `partnerPercent`) or `masterId: self` (Master, myAmount = `masterAmount`, myPercent = `masterPercent`).
  - `challengesBought` = the count of those commission rows. `earnedThisMonth` uses the IST month start.
- **User projection:** only `name createdAt parentAdminId`.
- **Partner create:**
  - Validates email uniqueness across `Admin` and pct ≤ the caller's pct.
  - Sets `role:'referral_partner'`, `parentId`/`parentOderId` = caller, `createdBy` = caller, `oderId = generateAdminId('referral_partner')`.

- [ ] **Step 1:** Implement the router.
- [ ] **Step 2:** Verify on a local server, or against prod after deploy with a QA Master. Run a curl sequence: login → `/me` → `/stats` → create a Partner with % > own (expect 400) → create with % ≤ own (expect 200) → `GET /partners` lists it.
- [ ] **Step 3:** Commit: `Partner panel API: profile, stats, traders, earnings, partners`.

### Task A6: Admin Masters API and Google ref

**Files:**
- Create: `server/routes/adminMasters.js`
- Modify:
  - `server/index.js`: mount `app.use('/api/admin/masters', require('./routes/adminMasters'))` **after** `enforceAdminPermissionByRoute`, so `req.admin` is set.
  - `server/routes/auth.js`: the `/google` handler (~line 248) and the shared ref resolution used by register (~line 459).

**Interfaces:**
- Implements the "Admin side" contract above. Every handler starts with `if (req.admin?.role !== 'super_admin') return 403`.
- Lowering a Master's % does not edit its Partners; compute-time capping handles them.
- Produces `resolveReferralAdmin(ref) → Admin|null` in `routes/auth.js`. It looks up by `_id` (when valid ObjectId) or by `oderId`, and returns null if not found or `isActive === false`.
  - Register uses it in place of its inline lookup.
  - `/google` uses it **only in the branch that creates a new User**, setting `parentAdminId`, `parentAdminOderId` and `parentAdminAssignedAt`.

- [ ] **Step 1:** Implement the router and the auth.js changes.
- [ ] **Step 2:** Run `node -e "require('./server/routes/auth'); require('./server/routes/adminMasters')"`. Expected: no error.
- [ ] **Step 3:** Commit: `Admin Masters API; Google sign-ups honour the referral link`.

## Track B (client Master panel), one agent, parallel with A and C

### Task B1: Master/Partner panel

**Files (all new, under `client/src/pages/Master/`):**
- `masterApi.js`: `API_URL`, `getToken()`, `apiGet(path)`, `apiSend(method, path, body)`. On 401 it clears `df-master-token`/`df-master-profile` and redirects to `/master`.
- `MasterLogin.jsx`: email and password. Posts to `/api/partner-panel/login`, stores the token and profile, then navigates to `/master/overview`.
- `MasterLayout.jsx`: a top bar with brand, name and role badge ("Master" / "Referral Partner"), plus a logout button.
  - Nav: Overview, Users, My Earnings, and Referral Partners (Master only).
  - Renders `<Outlet/>`.
  - Redirects to `/master` when there is no token.
- `pages/Overview.jsx`: the sign-up link with a Copy button, and 4 stat cards from `/stats`.
- `pages/Users.jsx`: a table of name, joined date, and Partner (column shown to Masters only), paged at 50.
- `pages/Earnings.jsx`: a table of date, trader, challenge and size, amount paid, my %, and my ₹. Masters also see the Partner and the Partner's ₹.
- `pages/Partners.jsx`: Master only.
  - A create form: name, email, password, %. Validates % ≤ own % from the profile before posting.
  - A list with users, challenges, earned, an active toggle, an edit-% control, a reset-password control, and each Partner's referral link with Copy.
- `master.css`: uses the theme tokens from `client/src/styles/themes.css` (`--bg-primary`, `--bg-secondary`, `--text-primary`, `--text-secondary`, `--border-color`, `--accent-primary`). Mobile-first, no horizontal scroll at 360px.
- `index.js`: exports `MasterLogin`, `MasterLayout`, `Overview`, `Users`, `Earnings`, `Partners`.

**Interfaces:**
- Consumes the "Partner panel" API contract exactly.
- Produces the named exports above. Route wiring in `App.jsx` is done by the coordinator, not by this task.

- [ ] **Step 1:** Implement the files.
- [ ] **Step 2:** Run `npx eslint src/pages/Master` from `client/`. Expected: 0 errors.
- [ ] **Step 3:** Do not commit. The coordinator commits after wiring.

## Track C (client admin page + referral capture), one agent, parallel with A and B

### Task C1: Admin "Masters" page

**Files:**
- Create: `client/src/pages/Admin/pages/MasterManagement.jsx`
- Modify:
  - `client/src/pages/Admin/pages/index.js`: add the export.
  - `client/src/pages/Admin/adminConfig.js`: add the sidebar item `{ id: 'master-management', label: 'Masters', icon: 'users', path: '/admin/masters' }` after `ib-management`.

**Interfaces:**
- Consumes the "Admin side" contract.
  - Token: `localStorage.getItem('dhanfunded-admin-token')` as `Bearer`.
  - `API_URL` from `adminConfig.js`.
- UI:
  - A create form (name, email, phone, password, %).
  - A table (name, ID, %, traders, partners, challenges, total commission, active toggle, edit %, reset password, copy sign-up link, copy login link `https://dhanfunded.com/master`).
  - A row expand that loads `/:id/partners`.
  - Follow the look of `client/src/pages/Admin/pages/IBManagement.jsx`.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Run `npx eslint src/pages/Admin/pages/MasterManagement.jsx src/pages/Admin/adminConfig.js`. Expected: 0 errors.

### Task C2: Keep the ref through Google sign-up

**Files:**
- Create: `client/src/utils/referral.js`. It exports:
  - `captureRefFromUrl()`: reads `?ref=` from `window.location.search` and stores `{ref, at: Date.now()}` in `localStorage['df-ref']`.
  - `getStoredRef() → string|null`: returns null after 30 days.
- Modify:
  - `client/src/main.jsx`: call `captureRefFromUrl()` once before render.
  - `client/src/pages/Auth/Register.jsx`: the referral default falls back to `getStoredRef()` when the URL has no `ref`. Its Google call body adds `ref: getStoredRef()`.
  - `client/src/pages/Auth/Login.jsx`: its Google call body adds `ref: getStoredRef()`.
- Test: `client/src/utils/referral.selfcheck.mjs`. Using a stub `localStorage`, assert that the stored ref is returned, and that a ref older than 30 days returns null.

- [ ] **Step 1:** Write the selfcheck. Run `node client/src/utils/referral.selfcheck.mjs`. Expected: FAIL.
- [ ] **Step 2:** Implement. Run the selfcheck again. Expected: `referral.selfcheck: all cases pass`.
- [ ] **Step 3:** Run `npx eslint` on the touched files. Expected: 0 new errors.

## Coordinator (after A, B, C)

- [ ] Wire the routes in `client/src/App.jsx`:
  - Public `/master` → `MasterLogin`.
  - `/master/*` → `MasterLayout` with children `overview`, `users`, `earnings`, `partners`.
  - Admin `masters` → `MasterManagement`.
- [ ] Add `'/master': {noindex:true}` to `Seo.jsx`. Add `Disallow: /master` to `robots.txt`.
- [ ] Run lint on everything touched, `npm run build` (from `F:\` uppercase), and the server selfchecks.
- [ ] Do an end-to-end check against prod with a QA Master, Partner and trader:
  - Create the Master in admin.
  - Log in at `/master`.
  - Create a Partner.
  - Register a trader via the Partner link.
  - Approve a ₹ purchase.
  - Rows show 10/10 on a 20/10 setup.
  - The Master's token gets 403 on `/api/admin/users`.
  - Delete the QA data afterwards.
- [ ] Deploy: the server files with a pm2 restart (after market hours, or with the owner's OK), then the client delta. Commit.
