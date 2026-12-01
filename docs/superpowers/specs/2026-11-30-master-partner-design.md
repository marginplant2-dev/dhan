# Master & Referral Partner programme: design

Date: 2026-11-30 · Status: draft for approval

## Intent

DhanFunded wants a partner network that brings in traders and is paid a share of
every challenge those traders buy. The admin appoints **Masters**. A Master gets a
sign-up link, sees the traders who joined through it, and earns a percentage of
their challenge purchases. A Master can appoint **Referral Partners** under them and
hand each a slice of the Master's own percentage.

Worked example (the owner's): a ₹100 challenge, Master at 20% → ₹20. If the buyer
came through a Partner whom the Master set at 10%, the Partner gets ₹10 and the
Master keeps ₹10. The platform pays ₹20 either way.

## Goals

- Admin creates, edits and disables Masters, and sets each Master's percentage.
- The Master and the Partner each get their own email/password login at one login
  link, and a small panel. **No trading, funds, risk or settings access of any kind.**
- Each Master and Partner has a sign-up link. Anyone who registers through it, by
  the form **or by Google**, belongs to that Master or Partner.
- The panel shows: their traders (**names only**), totals (registered, challenges
  bought, earnings), and "My Earnings" line by line.
- A Master creates, edits and disables their own Partners and sets each Partner's
  percentage. It can never exceed the Master's own percentage, and it comes out of
  the Master's share.

## Non-goals (v1)

- Paying the money out. Earnings are tracked and shown. Payout is settled outside
  the system by the admin. A "mark paid" ledger can come later.
- Moving existing traders under a Master. Only new sign-ups through the link count.
- Commission on anything other than a challenge purchase: no resets, no trading
  P&L, no AI Options subscriptions.
- More than two levels: no Partner under a Partner.

## Anti-goals (a failure even if it "works")

- A Master or Partner token that can read or change anything in the admin API.
- Paying twice for one purchase. One purchase gives at most one commission row.
- A Master or Partner seeing a trader's email, phone, balances or trades.
- A change of percentage rewriting past earnings.

## How it fits today's code (findings)

- `Admin` (server/models/Admin.js) already has roles `super_admin | sub_admin |
  broker | bank_user`, a `parentId` hierarchy, bcrypt passwords and `isActive`.
  `/api/admin/auth/login` signs `{id, role}` JWTs for every role.
- Traders join an admin through `/register?ref=<Admin _id or oderId>`.
  `routes/auth.js` register sets `User.parentAdminId / parentAdminOderId /
  parentAdminAssignedAt`.
- **Gap:** `/api/auth/google` creates new users without reading any `ref`, so a
  Google sign-up through a link joins nobody today.
- Every challenge purchase (Razorpay, Cashfree, UPIQR webhook and polling, manual
  approval, free) ends in `challengeApproval.service.approveChallengeBuy(txId)`.
  That function flips the transaction from `pending` to `approved` exactly once and
  has `challengePurchaseInfo.finalFee`, the amount actually paid after any coupon.
  The old instant path `propTradingEngine.buyChallenge` has no callers.
- **Security gap to close:** `middleware/enforceAdminPermissionByRoute.js` lets any
  valid admin token through unmapped `/api/admin/*` routes, the "legacy behaviour".
  New roles must be denied there explicitly.
- The existing Referral Partner (IB) programme in the trader app is a separate
  thing: coupon-based commission. It stays as it is.

## Approaches considered

1. **New roles on `Admin` + a separate small panel (chosen by the owner).** Add
   roles `master` and `referral_partner`, with Partner `parentId` = Master. Reuse the
   Admin login, password hashing and the `?ref=` sign-up plumbing. A new, narrow
   `/api/partner-panel/*` API, and a new client panel at `/master`.
2. Reuse `sub_admin` / `broker` with a restricted permission preset. Rejected: those
   panels are full operations consoles (trades, funds, risk overrides). Hiding all
   of that is more work and riskier than a purpose-built panel, and they have no
   challenge-sale share.
3. Masters as trader accounts with a section in the trader app, like today's IB.
   Rejected by the owner: they want a separate login link and panel.

## Design

### Data

- `Admin.role` enum gains `master` and `referral_partner`.
- `Admin.challengeSharePercent: Number`, 0–100, used by these two roles only.
  - A Master's value is set by the super admin.
  - A Partner's value is set by its Master, and the server enforces
    `≤ parent Master's challengeSharePercent` at write time.
- These roles get no permissions: an empty preset, and every permission in
  `ROLE_INELIGIBLE_PERMISSIONS`.
- **New collection `PartnerCommission`**, one row per approved purchase that
  carries commission:
  - `transactionId`: unique index, which is the idempotency guarantee.
  - `challengeAccountId`, `buyerUserId`, `buyerName`, `challengeName`,
    `accountSize`.
  - `baseAmount` = `finalFee`.
  - `masterId`, `masterPercent`, `masterAmount`.
  - `partnerId | null`, `partnerPercent | null`, `partnerAmount | 0`.
  - `createdAt`.
  - Percentages are **snapshotted** on the row, so later edits only affect future
    purchases.

### Money rule

When `approveChallengeBuy` approves a transaction, look up the buyer's
`parentAdminId`:

- **Parent is a Master M:**
  - `masterAmount = round2(base × M.pct / 100)`
  - no Partner
- **Parent is a Partner P under Master M:**
  - `partnerAmount = round2(base × min(P.pct, M.pct) / 100)`
  - `masterAmount = round2(base × M.pct / 100) − partnerAmount`
- **Anything else:** nothing.
- Skip when `base ≤ 0` (free challenge) or when the Master is inactive.
  - An inactive Partner's purchases pay the Master the full share. (Builder's
    call; see "Left to the builder".)
- Only events after `parentAdminAssignedAt` count (`revenueAttribution.earnsFrom`).
  This is automatic for link sign-ups, and it keeps any later reassignment honest.
- The write is `insert`. A duplicate-key error on `transactionId` means "already
  recorded" and is ignored.
- A failure to record must never block or roll back the purchase approval. Log it,
  and keep a way to backfill: a small script that rebuilds rows from approved
  transactions.

### Attribution field (revised after builder check)

Attribution is stored in new `User` fields: `referredByPartnerId`,
`referredByPartnerOderId` and `referredByPartnerAt`. It is **not** stored in
`parentAdminId`.

`parentAdminId` means tenant ownership. The super admin's scope is
`{parentAdminId: null}`, so putting these traders there would hide them from the
admin's Users list and lock the admin out of every `/api/admin/users/:id` route.
Traders who sign up through a Master's or Partner's link stay platform customers,
supported by the admin.

Wherever this design says "users with `parentAdminId` = X" for Masters and
Partners, read `referredByPartnerId`. `referredByPartnerAt` is the join date for
`earnsFrom`.

Admin panels authenticate with `Bearer admin-<ObjectId>` as well as JWTs, so
partner roles are also refused inside `resolveAdminFromRequest` and by
`/api/admin/auth/login`. Partners log in only through `/api/partner-panel/login`.

Each `PartnerCommission` row also stores `couponType`, pending the owner's
decision on IB-coupon purchases.

### Sign-up links and Google

- Link: `https://dhanfunded.com/register?ref=<oderId>`, using the existing
  mechanism.
- The client stores `ref` (localStorage `df-ref`, 30-day expiry) when any public
  page or `/register` or `/login` is opened with `?ref=`. It sends the stored ref to
  both the register form and `/api/auth/google`.
- `/api/auth/google` sets `parentAdminId / parentAdminOderId / parentAdminAssignedAt`
  **only when it creates a new user**. An existing account is never reassigned.
- A `ref` that resolves to an inactive Master or Partner is ignored: the user joins
  nobody.

### Access control

- `enforceAdminPermissionByRoute` (and any other admin-token resolver) returns 403
  at the top for `master` and `referral_partner`, so no `/api/admin/*` route,
  mapped or not, is reachable by them. Sub-admin and broker panel APIs must reject
  them too.
- **New router `/api/partner-panel`:** requires an Admin JWT whose role is `master`
  or `referral_partner` and `isActive`. Every query is scoped server-side:
  - A **Partner** sees users with `parentAdminId = self`, and commission rows where
    `partnerId = self`. Only the Partner's own slice is shown.
  - A **Master** sees users with `parentAdminId ∈ {self, own Partners}`, each tagged
    with the Partner's name, and commission rows where `masterId = self`. The
    Master's own amount is shown, plus the Partner amount per row.
- **User fields returned:** `name` and join date only. Never email, phone, balance
  or trades.
- **Endpoints:**
  - `GET /me`: profile, role, %, the sign-up link.
  - `GET /stats`: registered count, challenges bought, total earned, this month.
  - `GET /users`
  - `GET /earnings` (paged)
  - **Master only:** `GET/POST/PATCH /partners`, where PATCH covers `%`, `isActive`
    and a password reset.

### Admin side

- In the existing admin panel, a **"Masters"** page: create a Master (name, email,
  password, %), list (name, % share, users, challenges bought, total commission,
  active), edit % and active, reset password, view the Master's Partners and totals.
- New `/api/admin/masters` routes, super admin only.

### Master / Partner panel (client)

- `/master`: login (email + password, via `/api/admin/auth/login`). Only the `master`
  and `referral_partner` roles may sign in there.
- **Overview:** the sign-up link with copy button, plus 4 numbers: traders,
  challenges bought, total earned, earned this month.
- **Users:** name, joined date, and Partner name (Master view only).
- **My Earnings:** date, trader name, challenge and size, amount paid, my %, my ₹.
- **Referral Partners (Master only):**
  - Create: name, email, password, %, where % ≤ own %.
  - List: users, challenges, their earnings.
  - Edit %, disable.
- Mobile-friendly. Uses the site's existing theme tokens. The panel never loads the
  trading app.

## Constraints

- Production MongoDB. New fields are additive. No migration touches existing docs.
- Every percentage write is validated server-side: 0–100, and a Partner's value
  ≤ its Master's.
- No new dependencies.

## Left to the builder

- Exact file layout, component structure and styling inside the theme.
- Whether the inactive-Partner case pays the Master the full share or nothing. The
  draft says full share.
- Paging sizes, and sort orders (newest first).
- The backfill script's shape.

## Open for the owner

- None blocking. See the questions raised with this doc.
