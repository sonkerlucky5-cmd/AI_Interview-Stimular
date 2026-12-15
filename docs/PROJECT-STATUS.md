# PROJECT-STATUS.md — AI_Interview Simulator

> Mandatory tracking document required by `RULES.md` Section 6.9. Updated after approved audit and implementation phases.

---

## 1. Executive Summary

- **Project Name:** NEXA AI — AI Interview Simulator (GitHub Repo: `AI_Interview-Stimular`)
- **Current Status:** Phases 0–9 Completed & NEXA AI Full-Stack Transformation Completed (Stages 1–5: Dual Theme Engine, 3D Neural Core Hero, Interactive Simulation Terminal, Brand Cohesion, and 10 MCP Tools)
- **Frontend Stack:** React 19, Vite 8, React Router v7, Three.js (@react-three/fiber & Drei), Lenis smooth scroll, GSAP
- **Backend Stack:** Node.js, Express v5, PostgreSQL via `pg`, Gemini 2.5 AI Engine
- **Tooling Stack:** Model Context Protocol (MCP) STDIO JSON-RPC 2.0 Server with 10 production developer tools
- **Active UI Theme:** NEXA AI Dual Design Tokens (Obsidian Dark `#030806` + Neon-Lime `#94FF00` & Emerald `#00F5B8` / Ice-White Laboratory `#F7FAF8` + Emerald `#059669`)
- **Git Push Policy:** Strict No-Push Rule (`GitHub push: NOT PERFORMED` without explicit separate approval)

---

## 2. Phase-by-Phase Roadmap Status

| Phase | Description | Status | Verification Notes |
|---|---|---|---|
| **Phase 0** | Baseline Audit, Rules & Specs | **COMPLETED** | Docs pack aligned with `RULES.md`; read-only verification |
| **Phase 1** | Foundation & Auth Hardening | **COMPLETED** | JWT auth active; request ID & rate limiting middleware configured |
| **Phase 2** | Resume & Job Matching | **COMPLETED** | PDFParse v2 adapter repaired; heuristic matching & ownership checks verified |
| **Phase 3** | Mock Interview & AI Evaluation | **COMPLETED** | Session lifecycle state guardrails, bounded limits & rubric evaluation verified |
| **Phase 4** | History, Analytics & Reports | **COMPLETED** | Paginated history, metrics calculation & print-ready assessment reports verified |
| **Phase 5** | Personalized Learning Roadmap | **COMPLETED** | Multi-stage curriculum, regeneration preserving completed items & progress verified |
| **Phase 6** | Voice Interview (Speech) | **BROWSER-ONLY** | Browser WebSpeech dictation only; zero server-side audio models or recording storage |
| **Phase 7** | DSA Coding Arena | **PHASE B READY (JUDGE0 ENV-GATED; PROGRESS LIVE)** | Local `001_dsa_runner.sql` migration + 50 problems active; Phase B added per-user `Solved`/`Attempted` progress (`GET /api/dsa/progress`), submission history (`GET /api/dsa/problems/:id/submissions`), bounded `errorDetail` in Judge0 adapter, `Dsa.jsx` & `Dashboard.jsx` progress tracking, and `dsa-runner.test.js` 14/14 passing; external execution stays controlled by `backend/.env` flags |
| **Phase 8** | UI Polish & Responsive Audit | **COMPLETED & AUDITED** | Design tokens, focus-visible rings, motion reduction & mobile breakpoints (375px, 768px, 1280px) audited |
| **Phase 9** | SaaS Release Hardening & Quotas | **QUOTAS & HARDENING ENFORCED** | Local `004_user_tier.sql` (`users.tier` default `'free'`), `assertInterviewQuota`, `clampQuestionsPerTier`, `assertResumeUploadQuota`, `maxMonthlyResumeImports` anti-bypass quota, AI usage telemetry across `aiService`/`roadmapService`, per-user route limiters, Gemini/Axios timeouts, `sourceInterviewId` ownership, safe path containment, strict prod env/CORS/health/SIGTERM, and privacy/draft fixes implemented (online billing remains unbuilt) |
| **NEXA AI (Stages 1–5)** | Full-Stack Brand Overhaul & MCP Integration | **COMPLETED & AUDITED** | Geometric 3D 'N' brand logo, Dark/Light theme engine, 3D crystalline neural core, Interactive simulation terminal preview, cohesive auth/footer, and 10 MCP tools verified |

---

## 3. Feature Completion & Verification Matrix

> **Reality Check:** A feature is marked "VERIFIED" below ONLY if actually executed and validated in local testing.

| Feature | Backend / API | UI States (Loading/Empty/Error) | Security & Privacy Reality | Verification Status |
|---|---|---|---|---|
| **User Registration** | Active (bcrypt hash, PostgreSQL) | Full validation, error alerts | Passwords hashed; duplicate email rejection | **VERIFIED** (Ran live: created `alex_flow_test_8841@nexa.local`) |
| **User Login** | Active (JWT httpOnly cookie, `token_version`) | Loading state, toast feedback, non-blocking verify banner | 7-day token cookie, auth guardrails, session invalidation on reset | **VERIFIED** (Ran live + `auth-recovery.test.js` 5/5) |
| **Auth Recovery & Email Verify** | Active (`003_auth_recovery.sql` local DB, `/forgot-password`, `/reset-password`, `/verify-email`, `/resend-verification`) | Forgot/Reset/Verify pages, non-blocking workspace verification banner, Profile verified badge | 32-byte random tokens stored as SHA-256 only (`30m` reset TTL, single use, sibling invalidation); Resend via `fetch`; `CLIENT_URL` env links; `token_version` invalidates prior JWTs; non-enumeration neutral `200` + `3/hr` IP & email rate limits; `auth_tokens` purged on account deletion | **VERIFIED** (`auth-recovery.test.js` 5/5 + all 14 backend suites + local `003` migration + Vite build `605ms` & ESLint `0` errors) |
| **Interview Wizard** | Active (POST `/api/interviews`) | 3-step configuration wizard | User ownership enforced | **VERIFIED** (Ran live: generated session `351853f9-a830-4121-9ae8-f24244e049f7`) |
| **Interview Room UI** | Active (`/interviews/:id`) | Timer, question cards, `sessionStorage` draft persistence + safe clear after next question | Session guardrails (abandon/complete) & per-user rate limits | **VERIFIED** (`phase8-ui-audit.test.js` + Vite build) |
| **Results & Scoring** | Active (`/interviews/:id/result`) | Score ring, radar, rubrics | Model version tagged (`gemini-2.5-flash` or heuristic fallback) | **VERIFIED UI** (Loaded live; GEMINI_API_KEY present in `.env`) |
| **Interview History** | Active (GET `/api/interviews`) | Paginated session cards, resume cta | Scoped strictly to authenticated user | **VERIFIED** (Ran live: session visible in `/interviews`) |
| **Resume Upload** | Active (Multer, PDF/DOCX) | Drag-and-drop file dropzone | MIME whitelist, 5MB limit | **UNVERIFIED IN UI FLOW** (Browser automated file picker skipped; verified in Phase 2 backend suite) |
| **Resume Builder** | Active (`/api/resume-builder`, PostgreSQL `resume_documents`, `POST /import-from-resume/:resumeId`, `POST /:id/keyword-check`) | 5 single-column ATS templates (`professional` default, `classic`, `modern`, `compact`, `fresher`), live Design Studio (`preset`, hex `accent`, `fontPair`, typography/margin sliders, `density`, `headingStyle`, `bulletStyle`, `nameAlign`/`nameSize`, drag/keyboard `sectionOrder`, `atsMode` lock & live warnings, debounced autosave, responsive bottom sheet), grouped & flat skills, `headline`/`location`/`institution` fields, sample data loader, client ATS checklist, JD keyword match, uploaded resume import, `@media print` A4 PDF | Whitelisted 50 KB payload with strict `data.design` ranges/enums/permutation/unknown-key validation, backward-compatible missing `design`, user ownership on documents & uploaded resumes, quota limits (`2` docs / `10` improves free), `ai_usage_events` counter logging only, `GitHub push: NOT PERFORMED` | **VERIFIED** (`resume-builder.test.js` 14/14 + all 12 backend suites + frontend Vite build `144` modules & ESLint passing) |
| **Job Matching** | Active (POST `/api/job-descriptions`) | Match analysis view | Scoped to user | Backend verified; UI flow not run in this test |
| **Voice Mode** | **BROWSER-ONLY** | WebSpeech microphone toggle | No raw audio files sent or stored | **BROWSER-ONLY** (No server speech API or transcription model) |
| **Origin Guard, Auth Env & Health** | Active (`originCheckMiddleware`, `helmet` + report-only CSP, `DELETE /api/auth/account`, `GET /api/health` `SELECT 1`, `SIGTERM`) | Typed `"DELETE"` + current password account wipe in Profile, `/privacy` (Draft — needs review) & `/terms` pages + Footer links | Cookie + Bearer auth only (`?token=` removed); `JWT_SECRET >= 32` chars & placeholder check + HTTPS `CLIENT_URL` & normalized `CLIENT_URLS` in prod; 403 `ApiError` on CORS rejection; `DELETE /api/auth/account` deletes all user rows (`ai_usage_events`, `auth_tokens`..`users`) & resume disk files; privacy draft discloses Gemini, Judge0, Resend & user-linked telemetry | **VERIFIED** (`security-critical.test.js`, `auth-recovery.test.js`, `phase8-ui-audit.test.js`, and all backend suites) |
| **Payments & Billing** | **NOT IMPLEMENTED** | Pricing cards displayed on Home | No Stripe/Razorpay SDKs, webhooks, or payment routes exist | **NOT IMPLEMENTED** |
| **Admin Panel & RBAC** | Active (`/api/admin/overview`, `/api/admin/users`, `PATCH /api/admin/users/:id`) | Real DB overview stats, user search/pagination, role toggle (`Sidebar` admin link role-gated) | `protect, requireAdmin` (`403` for non-admin), aggregates/safe columns only (`id, name, email, role, tier, created_at` + counts — zero answers/resumes/code/passwords), self-demotion & last-admin guards | **VERIFIED** (`admin.test.js` 4/4 + all 13 backend suites + Vite build `561ms` & ESLint `0` errors) |
| **DSA Code Execution** | DB-backed API (50 problems, `GET /api/dsa/progress`, `GET /api/dsa/problems/:id/submissions`, `POST /api/dsa/submit`) | Topic + Status filters (`Solved`/`Attempted`/`Unsolved`), 20/page pagination, JS/Python editor, Submissions history tab, live runner badge + clear 429/403 hints | `wait=true` single-call-per-case + fail-fast on 1st failure; clear `429`/`403` errors; per-user ownership on progress & history; bounded compile/stderr output | **VERIFIED IN SUITES** (`dsa-runner.test.js` 15/15 + all 13 backend suites + frontend Vite build passing; live RapidAPI execution depends on local `.env` key) |

---

## 4. Known Constraints, Deficits and Guardrails

1. **Payments Not Implemented**: The pricing table in `mockData.js` reflects live Free tier limits (`2` mock interviews/mo, `50` DSA problems) with Pro/Team billing and expanded features labeled `(Coming soon)`. No Razorpay/Stripe SDKs or billing routes exist yet.
2. **CSP Report-Only Mode**: Helmet enforces security headers (`nosniff`, `SAMEORIGIN`, `strict-origin-when-cross-origin`, `cross-origin` CORP) with `Content-Security-Policy-Report-Only` so Google Fonts, Three.js WebGL, Vite bundles, and `reportController.js` inline print button work safely; Origin/Referer allowlist guards cookie-authenticated mutations against `CLIENT_URLS` (webhooks excluded).
3. **Voice Interview Is Browser-Only**: Voice dictation uses the browser's native `window.webkitSpeechRecognition` / `window.SpeechRecognition` API. Zero server-side audio models, speech servers, or audio file storage exist.
4. **Strictly No Candidate Code Execution in API Process**: 50 DSA problems (`3` from `001_dsa_runner.sql` + `47` seeded from `backend/data/problems/`) are active in the local PostgreSQL database, while Judge0 execution defaults off (`DSA_EXECUTION_ENABLED=false`, `DSA_SECURITY_REVIEW_APPROVED=false`) and was not contacted.
5. **Read-Only Mode by Default**: No code edits, migrations, or package installs without Lucky's explicit advance approval.
6. **No Automatic Git Pushes**: All changes remain local for review until a specific push is requested and approved.
