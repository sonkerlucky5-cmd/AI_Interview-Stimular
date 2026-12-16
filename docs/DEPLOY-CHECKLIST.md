# Production Deployment Checklist — NEXA AI (`AI_Interview-Stimular`)

> Pre-deployment runbook compiled from the Deploy Checkpoint audit. Verify every item below before deploying to production. Do **not** store real keys, passwords, or database credentials in documentation or Git.

---

## 1. Environment Variables Placement (Backend vs Frontend, Local vs Production)

> Names and non-secret defaults only. Copy [backend/.env.example](file:///C:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/backend/.env.example) to `backend/.env` and [frontend/.env.example](file:///C:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/frontend/.env.example) to `frontend/.env` for local runs. Never place backend secrets in `frontend/.env` or any `VITE_*` variable (Vite embeds `VITE_*` variables into public browser bundles). Real `.env` files are git-ignored.

| Variable | Where It Lives (Local) | Where It Lives (Production) | Purpose / Non-Secret Default |
|---|---|---|---|
| `NODE_ENV` | `backend/.env` (`development`) | Backend host (`production`) | Runtime mode & security gates |
| `PORT` | `backend/.env` (`5000`) | Backend host (`10000` / host port) | Express server listen port |
| `CLIENT_URLS` | `backend/.env` (`http://localhost:5173`) | Backend host (`https://<app-domain>`) | Comma-separated CORS + Origin allowlist |
| `CLIENT_URL` | `backend/.env` (`http://localhost:5173`) | Backend host (`https://<app-domain>`) | Base URL used in reset & verify email links |
| `DATABASE_URL` | `backend/.env` | Backend host (`?sslmode=require`) | PostgreSQL connection URL |
| `PGSSLMODE` | *(optional / omitted locally)* | Backend host *(optional private-VPC override)* | TLS mode override for Postgres driver |
| `JWT_SECRET` | `backend/.env` | Backend host (`>= 32` random chars) | HMAC signing secret (never reuse example placeholder) |
| `JWT_EXPIRES_IN` | `backend/.env` (`7d`) | Backend host (`7d`) | JWT lifetime |
| `COOKIE_NAME` | `backend/.env` (`rais_token`) | Backend host (`rais_token`) | Auth session cookie name |
| `COOKIE_MAX_AGE_MS` | `backend/.env` (`604800000`) | Backend host (`604800000`) | Cookie expiry in milliseconds |
| `RESEND_API_KEY` | `backend/.env` *(empty skips sends)* | Backend host (Resend secret) | Transactional password-reset & verification emails |
| `EMAIL_FROM` | `backend/.env` (`NEXA AI <onboarding@resend.dev>`) | Backend host (`<verified Resend sender>`) | Verified sender identity for Resend |
| `GEMINI_API_KEY` | `backend/.env` | Backend host (Google AI secret) | AI interviews, evaluations, roadmap & resume builder |
| `DSA_EXECUTION_ENABLED` | `backend/.env` (`false`) | Backend host (`true` when approved) | Enables live DSA sandbox calls |
| `DSA_SECURITY_REVIEW_APPROVED` | `backend/.env` (`false`) | Backend host (`true` when reviewed) | Secondary security gate for Judge0 runner |
| `JUDGE0_API_URL` | `backend/.env` (`https://judge0-ce.p.rapidapi.com`) | Backend host (`https://judge0-ce.p.rapidapi.com`) | Judge0 RapidAPI base URL (no trailing slash) |
| `JUDGE0_API_KEY` | `backend/.env` *(empty while disabled)* | Backend host (RapidAPI secret) | RapidAPI authentication key for Judge0 |
| `VITE_API_URL` | `frontend/.env` (`http://localhost:5000/api`) | Frontend host (`https://<backend>/api` or `/api`) | Public API base URL consumed by Vite |
| `NEXA_BACKEND_URL`, `NEXA_MCP_TIMEOUT_MS`, `NEXA_MCP_TOKEN` / `NEXA_MCP_EMAIL` + `NEXA_MCP_PASSWORD` | Shell / MCP client config | CI / Developer MCP client config | Optional MCP tool proxy settings (`mcp/server.js` only) |

---

## 2. Database Migration & Seeding Order (Fresh Production DB)

All base schema and SQL migration files (`001` through `005`) are **idempotent** (`IF NOT EXISTS`, `ON CONFLICT (slug) DO NOTHING`, `DO $$ IF NOT EXISTS ... END $$;`) and must run in this exact order on a brand-new empty PostgreSQL database:

1. **Automated Schema & Migrations (`run-migrations.js` — recommended):**
   - Preview pending migrations and checksum status first without writing to Postgres (`--dry-run`):
     ```bash
     NODE_ENV=production CONFIRM_MIGRATE=true DATABASE_URL="<prod-postgres-url-with-sslmode=require>" node backend/scripts/run-migrations.js --dry-run
     ```
   - Apply migrations:
     ```bash
     NODE_ENV=production DATABASE_URL="<prod-postgres-url-with-sslmode=require>" node backend/scripts/run-migrations.js --yes
     ```
   - *(In bash/Linux, `npm --prefix backend run db:migrate:all -- --yes` works identically; on Windows PowerShell `5.1`, use `node backend/scripts/run-migrations.js --dry-run` / `--yes` directly because PowerShell strips standalone `--`. You may also set `CONFIRM_MIGRATE=true` instead of `--yes`.)* The runner acquires a session `pg_advisory_lock` on the dedicated migration client, sets `lock_timeout`/`statement_timeout`, refuses partial base schemas cleanly, creates/updates `schema_migrations`, applies [migrate.js](file:///C:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/backend/scripts/migrate.js) when all base tables are missing, adopts existing hand-migrated rows with `checksum = NULL` (`"history recorded without checksum (not verified)"`), and executes `001` through `005` in order inside transactions:
     1. Base Schema ([migrate.js](file:///C:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/backend/scripts/migrate.js)) — `users`, `resumes`, `job_descriptions`, `resume_matches`, `interviews`, `interview_questions`, `interview_answers`, `answer_evaluations`, `coding_questions`, `coding_submissions`, `coding_test_results`, `learning_plans`, `learning_plan_items`, `interview_reports`, `ai_usage_events`.
     2. [001_dsa_runner.sql](file:///C:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/backend/migrations/001_dsa_runner.sql) — DSA runner columns + initial 3 problems.
     3. [002_resume_builder.sql](file:///C:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/backend/migrations/002_resume_builder.sql) — `resume_documents` table.
     4. [003_auth_recovery.sql](file:///C:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/backend/migrations/003_auth_recovery.sql) — auth verification/token-version columns + `auth_tokens`.
     5. [004_user_tier.sql](file:///C:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/backend/migrations/004_user_tier.sql) — `users.tier`.
     6. [005_evaluation_provenance.sql](file:///C:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/backend/migrations/005_evaluation_provenance.sql) — `evaluation_source` & `evaluation_status` on `answer_evaluations`.
2. **Seed Remaining 47 DSA Problems (`50` total):**
   - [seed-problems.js](file:///C:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/backend/scripts/seed-problems.js) refuses production runs by default unless `ALLOW_PRODUCTION_SEED=true` is passed on that single command AND `DATABASE_URL` uses TLS (`sslmode=require` or equivalent). Keep `NODE_ENV=production` — never override or fake `NODE_ENV` to bypass the guard:
     ```bash
     NODE_ENV=production ALLOW_PRODUCTION_SEED=true DATABASE_URL="<prod-postgres-url-with-sslmode=require>" npm --prefix backend run seed:problems
     ```
   - Verify `SELECT COUNT(*) FROM coding_questions WHERE is_active = true;` equals `50`.
3. **Promote First Admin User:**
   - Run SQL directly on the database for your own account email after registering:
     ```sql
     UPDATE users
     SET role = 'admin', updated_at = NOW()
     WHERE LOWER(email) = LOWER('<your-admin-email>');
     ```

---

## 3. Cross-Origin Cookies, Proxy & Ephemeral Storage Check

- **Vercel (Frontend) + Render (Backend) Across Different Sites:**
  - `tokenService.js` sets `httpOnly: true`, `secure: true`, `sameSite: "none"`, host-only (no `domain`) when `NODE_ENV` is production.
  - Browsers such as Safari (ITP) and strict privacy modes block third-party `SameSite=None` cookies across different eTLD+1 sites (`vercel.app` vs `onrender.com`).
  - **Recommended Production Topology:** Either place a **reverse-proxy rewrite** on Vercel (`/api/:path*` -> backend origin, setting `VITE_API_URL=/api`) OR host frontend + backend on **subdomains of the same parent domain** (so cookies stay first-party same-site and work reliably everywhere).
  - Ensure `CLIENT_URLS` and `CLIENT_URL` contain exact HTTPS origins with **no trailing slash** so both `cors` and `originCheckMiddleware` accept mutations.
- **Uploaded Resume Storage (`backend/uploads/resumes`):**
  - `uploadResumeHandler` extracts plain text into PostgreSQL (`resumes.parsed_text`) and immediately deletes the uploaded PDF/DOCX file from disk on both success and failure paths (no route or page reads stored files back). `storage_key` remains safe metadata for quota counting and idempotent cleanup during resume or account deletion. External object storage (S3/R2) is only needed later if raw original-file download is introduced.

---

## 4. External Services Setup (Judge0 & Resend)

### Judge0 CE (RapidAPI)
1. Subscribe to **Judge0 CE** on RapidAPI and copy your API key into `JUDGE0_API_KEY`.
2. Set `JUDGE0_API_URL` to the Judge0 RapidAPI base URL (without trailing slash).
3. Complete your security review and set `DSA_EXECUTION_ENABLED=true` and `DSA_SECURITY_REVIEW_APPROVED=true`.
4. Confirm in `/dsa` that the header badge updates to **Live Code Runner Active** and watch RapidAPI quota/429 limits.

### Resend Transactional Email
1. Create an API key in Resend and set `RESEND_API_KEY`.
2. Verify a sending domain in Resend (the default sandbox sender only delivers to your own Resend account email) and configure `EMAIL_FROM`.
3. Verify `CLIENT_URL` points to your live HTTPS frontend URL so reset/verify email links resolve properly.

---

## 5. Security Pre-Flight Confirmations

- **`JWT_SECRET`:** Generate a cryptographically random secret (`>= 32` chars; never reuse `.env.example` placeholder).
- **Database SSL (UNVERIFIED locally & in CI):** Local PostgreSQL and the GitHub Actions CI service container run without SSL, so real TLS handshake and server certificate validation are **UNVERIFIED**. Before running production migrations or seeding against a hosted TLS database (for example Neon), run this read-only TLS check (`rejectUnauthorized: true`) from your shell:
  ```bash
  node --input-type=commonjs -e "const { Client } = require('./backend/node_modules/pg'); const c = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: true } }); c.connect().then(() => c.query('SELECT 1 AS ok')).then((r) => { console.log('TLS verified:', r.rows[0]); return c.end(); }).catch((e) => { console.error('TLS check failed:', e.message); process.exit(1); });"
  ```
  *(Set `DATABASE_URL` in your shell to the TLS connection string, e.g. `?sslmode=require` or `sslmode=verify-full`, before executing.)*
- **Helmet & CSP:** Helmet non-CSP headers are enforced; `Content-Security-Policy-Report-Only` monitors Google Fonts, Vite assets, Three.js WebGL (`blob:`/`data:`), and the inline `onclick` print button in `reportController.js` before enforcing CSP.
- **Google Fonts & 3D Hero:** Confirm `Inter`, `Space Grotesk`, and `ThreeSphereCanvas` render cleanly in the production build with zero console/CSP errors.

---

## 6. Post-Deploy Production Smoke-Test List

Run these checks using a dedicated **throwaway test account** after deployment:

- [ ] **Signup & Verification Email:** Register a throwaway account -> logs in cleanly, shows non-blocking email verification banner, and Resend delivers verification link using production `CLIENT_URL`.
- [ ] **Verify Email:** Click verification link (`/verify-email?token=...`) -> Profile reflects `Verified`; reusing link fails cleanly.
- [ ] **Login Across Reloads:** Refresh `/dashboard` and verify session persistence across browser reload (and on Safari/mobile if testing cross-site cookies).
- [ ] **Forgot Password & Session Invalidation:** Trigger `/forgot-password` from Tab B while Tab A stays open -> reset password via email link -> confirm Tab A's existing session receives `401` (`token_version` invalidated) and Tab B signs in with the new password; verify old link cannot be reused.
- [ ] **Resume Upload:** Upload a real PDF/DOCX (< 5 MB) in `/resumes` -> parses skills and text without errors.
- [ ] **Mock Interview & Printable Report:** Complete a short session in `/interviews/new` -> `/interviews/:id` -> `/interviews/:id/result` -> open Printable HTML Report and verify print button and escaped output.
- [ ] **DSA Code Submit:** Submit a passing JavaScript and Python solution for `two-sum` in `/dsa` -> `accepted` verdict saved, progress count increments (`Solved`), and `/api/dsa/problems/:id/submissions` shows the attempt.
- [ ] **Resume Builder PDF Export:** Open `/resume-builder`, switch presets in Design Studio, and verify **Download PDF** prints white A4 paper cleanly with custom margins/colors and no app chrome.
- [ ] **Account Deletion Cleanup:** Go to `/profile` -> `"Delete my account and all data"` -> enter `"DELETE"` + throwaway password -> confirm redirect to `/`, login now fails, and DB/disk retain zero records for that throwaway user.
