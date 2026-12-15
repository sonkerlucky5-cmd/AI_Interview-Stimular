# SAAS_MONETIZATION_PLAN — Google OAuth, Razorpay Billing, Entitlements & Revenue Analytics

> **Objective:** Turn NEXA AI's verified quota foundation (`users.tier` via `004_user_tier.sql`, atomic `FOR UPDATE` locking in `quotaService.js`, and `/api/billing/webhook` exemption in `originCheckMiddleware.js:50`) into a production-ready commercial SaaS platform supporting Google OAuth, Razorpay subscriptions, signed webhooks, plan entitlements, GST/receipt invoices, lifecycle automation, referrals, notifications, and admin revenue reporting.

---

## 1. Current Implementation Audit (15-Field Baseline)

- **Current implementation status:** `MISSING` (OAuth, Razorpay checkout/webhooks, invoices, referrals, notifications, revenue analytics); `REAL AND LIVE VERIFIED` (Quota enforcement foundation `004_user_tier.sql` + `withUserQuotaLock`); `HARDCODED` (`mockData.js` static pricing copy).
- **Exact source file and line number:** `backend/services/quotaService.js:14-61` (`TIER_LIMITS`), `backend/migrations/004_user_tier.sql:1-7`, `backend/middleware/originCheckMiddleware.js:50` (`/api/billing/webhook` path whitelist pre-built), `frontend/src/data/mockData.js:1-124`, `frontend/src/pages/Login.jsx:126, 180, 221`, `frontend/src/pages/Register.jsx:165, 219, 260`, `backend/models/Admin.js:1-120`.
- **Frontend route:** `/#pricing`, `/login`, `/register`, `/profile`, `/admin`.
- **Backend API:** Zero billing, OAuth, invoice, referral, or notification routes exist today.
- **Database tables:** `users.tier` (`free` default); zero `oauth_accounts`, `subscriptions`, `invoices`, `payment_events`, `referrals`, `notifications`, `admin_audit_logs`.
- **External provider:** Target **Razorpay** (`checkout` + `subscriptions` API + webhooks) and **Google Identity OAuth 2.0 / OIDC** (neither SDK installed today in `backend/package.json`).
- **Actual runtime evidence:** `quota-concurrency.test.js` (`7/7 passed`), `phase9-release-hardening.test.js` (`11/11 passed`) confirm Free tier limits (`2` interviews/mo, `3` questions/session, `3` resume uploads/mo, `2` builder docs, `10` improves/mo, `5` imports/mo) hold atomically under concurrency. However, `voiceEnabled: false` & `pdfDownloadEnabled: false` (`quotaService.js:24-25`) are not checked at runtime, and `monthlyTokenQuota` (`25,000`) is only checked on `retry-evaluations`.
- **Demo or mock dependencies:** Pricing page displays Pro/Team tiers labeled `(Coming soon)`; social buttons show `"Coming soon"`.
- **Missing functionality:** End-to-end authentication federation (Google), payment subscription checkout, server webhook signature verification, idempotent entitlement granting, proration/cancellation/dunning, receipt generation, referral tracking, in-app/email notifications, and admin MRR/churn telemetry.

---

## 2. Commercial Architecture & Schema Design (`008_saas_monetization.sql`)

### A. Google OAuth 2.0 + OIDC Authorization Code + PKCE
- **Routes:** `GET /api/auth/google` (generates cryptographic `state` + `code_verifier` PKCE challenge stored in short-lived `httpOnly` signed cookie), `GET /api/auth/google/callback` (exchanges code -> verifies Google ID token `iss`, `aud`, `exp`, **`email_verified === true`**).
- **Table (`oauth_accounts`):** `(id UUID PK, user_id FK ON DELETE CASCADE, provider VARCHAR(24), provider_user_id VARCHAR(255), email VARCHAR(255), created_at, UNIQUE(provider, provider_user_id))`.
- **Account Linking Security Rule:** Only link to an existing `users` row if BOTH Google's `email_verified === true` AND our `users.email_verified === true`; otherwise require explicit password re-auth inside `/profile` to prevent account pre-hijacking.

### B. Razorpay Subscriptions & Signed Webhooks
Use **Razorpay REST API (`fetch` or approved official `razorpay` SDK)** + `razorpay_signature` HMAC-SHA256 verification:
- **Tables:**
  1. `subscriptions`: `(id UUID PK, user_id FK, provider VARCHAR(24) DEFAULT 'razorpay', provider_customer_id, provider_subscription_id UNIQUE, plan_code VARCHAR(32), status VARCHAR(32) /* created|authenticated|active|past_due|paused|cancelled|expired */, current_period_start TIMESTAMPTZ, current_period_end TIMESTAMPTZ, cancel_at_period_end BOOLEAN DEFAULT false, grace_until TIMESTAMPTZ, created_at, updated_at)`
  2. `payment_events`: `(id UUID PK, provider_event_id VARCHAR(128) UNIQUE, event_type VARCHAR(64), user_id UUID, subscription_id UUID, amount_paise INT, currency VARCHAR(8), raw_payload JSONB, processed_at TIMESTAMPTZ)` — **Idempotency key `provider_event_id` prevents double-processing duplicate Razorpay webhook retries!**
  3. `invoices`: `(id UUID PK, invoice_number VARCHAR(48) UNIQUE, user_id FK, subscription_id FK, payment_event_id FK, subtotal_paise INT, tax_paise INT, total_paise INT, currency VARCHAR(8), status VARCHAR(24), issued_at TIMESTAMPTZ, billing_snapshot JSONB)`
- **Webhook Security Pipeline (`/api/billing/webhook/razorpay`):**
  1. Excluded from CSRF `originCheckMiddleware.js:50` (`webhookPrefixes: ["/api/billing/webhook"]`).
  2. Mount **raw body capture (`express.raw({ type: "application/json" })`) BEFORE `express.json()`** for the webhook route so HMAC verification runs on exact wire bytes!
  3. Verify `crypto.timingSafeEqual` against `X-Razorpay-Signature` using `RAZORPAY_WEBHOOK_SECRET`.
  4. Inside `withTransaction`: insert `payment_events` (`ON CONFLICT (provider_event_id) DO NOTHING`); if newly inserted, transition `subscriptions.status` AND update `users.tier` (`active` -> `'pro'`/`'team'`; `halted`/`cancelled` after `current_period_end` -> `'free'`).
  5. Reconcile webhook + Checkout return (`/api/billing/verify-payment` verifies `razorpay_payment_id` + `razorpay_subscription_id` HMAC directly so UI updates instantly without waiting for async webhook).

### C. Plan Entitlements, Metering & Quota Alignment
- Reconcile `quotaService.js` (`TIER_LIMITS`) with live product promises:
  - Enforce `monthlyTokenQuota` (`25k` Free / `500k` Pro / `2M` Team) across **all** Gemini paths (`interview create`, `next-question`, `evaluateAnswer`, `retry-evaluations`, `roadmap generate`, `builder improve`, `builder import`), not only `retry-evaluations`.
  - Enforce `maxDailyCodeRuns` (`20` Free / `200` Pro) on `/api/dsa/submit`.
  - Align `pdfDownloadEnabled`: allow A4 client print `@media print` in Free (no cost) OR explicitly sell **Pro** on unlimited AI mocks, deep STAR rubrics, Live Voice minutes (`120 min/mo`), JD-tailored AI resume rewrites (`200/mo`), Builder Version History, and S3 PDF storage (`"Print A4 free"` vs `"Unlimited AI + Live Voice Pro"`).
  - Add `/api/billing/usage` feeding a transparent **Plan & Usage Meter** card inside `/profile` (interviews used vs cap, AI tokens used vs cap, uploads, voice minutes).

### D. Subscription Lifecycle, Referrals, Notifications & Admin Revenue
1. **Lifecycle & Dunning:** On `subscription.pending` / payment failure, retain Pro access for a configurable `3-day` `grace_until`, email candidate via Resend (`"Payment failed — update card within 3 days"`), then downgrade cleanly to `free` without deleting user data. Support `Cancel at period end` (`cancel_at_period_end = true`) + self-serve invoice HTML/PDF download (`/api/billing/invoices/:id/html`).
2. **Referrals (`referrals` table):** Unique `referral_code` per user; when referred friend verifies email AND completes first paid month (or completes 1st verified interview for Free bonus credit `referral_bonus_interviews`), award `+1` Pro bonus month or `+2` extra interviews once — strictly guarded against self-referral email/IP abuse.
3. **Notifications (`notifications` table):** Persistent in-app bell drawer (`GET /api/notifications`, `PATCH /:id/read`) + Resend transactional hooks for: welcome, payment receipt, payment failed dunning, low-quota 80% warning, weekly prep streak digest (opt-out toggle in Profile).
4. **Admin Revenue Analytics (`Admin.js` + `Admin.jsx`):** Aggregate-only SQL cards (`MRR`, `ARR`, active Pro/Team subscribers, trial/free-to-paid conversion %, net churn, monthly AI/Judge0 unit cost estimates vs revenue), **preserving strict PII boundaries** (`adminController` never queries answers/resumes/code) and adding `admin_audit_logs` on manual `tier` / `role` changes.

---

## 3. Security Implications, Cost, Effort & Acceptance Criteria

- **Security Implications:**
  - Server **never** accepts `tier` or `amount` from client checkout payload — look up `plan_code` price & Razorpay `plan_id` strictly from backend constants.
  - Raw-body HMAC verification with constant-time compare (`timingSafeEqual`) + replay protection (`payment_events.provider_event_id UNIQUE`).
  - Strict OAuth state CSRF validation (`SameSite=Lax` cookie) + `email_verified` linking rule.
- **Estimated Cost:** Razorpay zero monthly platform fee (`~2%` domestic UPI/card fee, `~3%` international); Google OAuth `$0`.
- **Development Effort:** `L` (`10–14 days`: Google OAuth `3d`, Razorpay Checkout + Webhook + Entitlements `5d`, Invoices + Lifecycle + Referrals + Notifications `4d`, Admin MRR UI `2d`).
- **Acceptance Criteria:**
  1. Test-mode Razorpay subscription payment upgrades `users.tier` from `free` to `pro` atomically via signed webhook, and duplicate webhook replay is ignored idempotently.
  2. Cancelling sets `cancel_at_period_end=true` while retaining Pro until `current_period_end`, then downgrades to `free` without data loss.
  3. Unverified OAuth emails never overwrite existing local password accounts.
  4. User sees current billing cycle quota consumption in `/profile` and can download itemized GST/tax invoice HTML/PDF.
  5. Admin `/overview` shows accurate aggregate MRR & active paid counts without exposing card/address PII.
- **Priority:** `P1` (Direct path to revenue after `P0` AI/ATS/MCP fixes).
