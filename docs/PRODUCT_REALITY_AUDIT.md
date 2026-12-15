# PRODUCT_REALITY_AUDIT — NEXA AI (`AI_Interview-Stimular`)

> **Audit Scope & Integrity Policy:** Read-only code & test audit conducted against workspace `c:\Users\HP\OneDrive\Desktop\AI_Interview Simulator` (`Node v22.17.1`). Zero source edits to `backend/` or `frontend/`, zero package installations, zero paid AI/Judge0/Resend API calls, zero production DB touches, zero secret exposure, and zero git commits/pushes (`GitHub push: NOT PERFORMED`).
> Every claim below is backed by observed source files and live local checks (`npx eslint src --max-warnings=0`, `npm --prefix frontend run build`, `17/17` backend suites = `146/146` passing tests, and `node mcp/test-mcp.js`). Live Chrome DevTools DOM execution was **BLOCKED** by missing Chrome remote debugging (`ENOENT ... DevToolsActivePort`) — see [LIVE_BROWSER_VERIFICATION.md](./LIVE_BROWSER_VERIFICATION.md).

---

## 1. Classification Taxonomy

| Classification | Definition |
|---|---|
| `REAL AND LIVE VERIFIED` | Backed by real PostgreSQL queries, controller/route tests or live throwaway-DB execution verified in this session with zero synthetic/hardcoded substitutes. |
| `REAL BUT UNVERIFIED` | Production-wired code exists, passes mocked unit tests/build, and depends on an external key or live browser run not invoked in this read-only audit (e.g., live Gemini API response latency, live Chromium DOM). |
| `PARTIALLY IMPLEMENTED` | Core workflow exists end-to-end, but key product intelligence or commercial edge logic is shallow, incomplete, or inconsistent with user expectations. |
| `MOCK` | Returns randomized/fabricated synthetic output in runtime execution paths (CRITICAL finding: `mcp/server.js`). |
| `DEMO` | Explicitly labeled showcase UI preserving marketing/product illustration (must stay labeled). |
| `HARDCODED` | Static/fixed numbers or rule tables driving real routes or MCP responses without model/real computation. |
| `BROKEN` | Claimed feature contradicts actual UI/API runtime behavior or breaks under stated browser/platform targets. |
| `MISSING` | Advertised or commercial capability with zero backend routes, DB schema, or runtime code. |
| `CONFIGURATION REQUIRED` | Code is built and gated safely, awaiting credentials/env flags (`GEMINI_API_KEY` live run, `RESEND_API_KEY`, `JUDGE0_API_URL`/`KEY`, `DSA_EXECUTION_ENABLED`). |

---

## 2. Executive Priority Summary (Critical Findings First)

1. **`P0 — BROKEN / MOCK` Complete Synthetic Stubbing in MCP Server (`mcp/server.js:15, 212-466`):** All **10** registered MCP tools are synthetic stubs. `BACKEND_BASE_URL` (`L15`) is unused; `nexa_submit_candidate_answer` uses `Math.random()` (`L285-288`), `nexa_analyze_resume_ats` hardcodes `atsMatchScore: 88` (`L392-402`), `nexa_run_code_execution` hardcodes `"Accepted"` / `42ms` (`L374-388`), `nexa_get_system_health` returns fake `{ database: "connected (PostgreSQL)", apiLatencyMs: 118 }` (`L424-434` — observed in `node mcp/test-mcp.js`), and `nexa_export_interview_report` hardcodes `"Strong Hire (L5 / Senior)"` (`L445, L453`). Meanwhile, `mcp/test-mcp.js:50-53` exits `0` after 800ms without verifying real DB/backend wiring.
2. **`P0 — BROKEN` Marketing Claim vs. Reality (`frontend/src/data/mockData.js:38` vs. `Dsa.jsx:388`):** `mockData.js:38` advertises *"In-browser Monaco editor with automated test validation"*, while `Dsa.jsx:388` renders a plain `<textarea>` and `frontend/package.json` has zero `@monaco-editor/react` package.
3. **`P0 — PARTIALLY IMPLEMENTED` Shallow AI Interview Context & Lack of Dynamic Cross-Questioning (`backend/services/aiService.js:144-256, 354-556`):** `generateInterviewQuestion` truncates `resumeText` to `1000` chars (`L172`), `jobDescription` to `800` chars (`L173`), and prior answers to `150` chars (`L177`), with no prior evaluation scores passed back to drive adaptive follow-ups. `evaluateAnswer` does **not** even receive `resumeText`, `jobDescription`, or `interviewType` (so Behavioral sessions still use a generic 6-dimension technical rubric prompt). Note: honest provenance (`005_evaluation_provenance.sql`) prevents fake scores when Gemini is unavailable (`evaluation_status = 'unavailable'`).
4. **`P0 — BROKEN / PARTIALLY IMPLEMENTED` Browser-Only Voice + Simulated Waveform (`InterviewRoom.jsx:63-65, 152-163`, `AudioWaveform.jsx:5,20,35`):** Dictation relies purely on `window.SpeechRecognition || window.webkitSpeechRecognition` (fails on Firefox/Linux/privacy browsers) + `window.speechSynthesis`, with CSS keyframes toggled only by `isRecording` boolean (fake waveform, no `AnalyserNode` mic PCM), no Gemini Live / OpenAI Realtime streaming, no VAD/barge-in, and `quotaService.js:24` (`voiceEnabled: false` for Free) is not enforced on UI/API.
5. **`P0 — PARTIALLY IMPLEMENTED / HARDCODED` Heuristic 75-Keyword ATS Matching (`resumeService.js:7-33`, `matchingService.js:43,89`):** Resume matching relies on ~75 fixed lowercase keywords, returns default score `75` if a JD lists no recognized keywords (`matchingService.js:43`), has zero semantic `pgvector` embeddings, zero synonym ontology, zero YOE parsing, and no Required vs. Preferred requirement weighting.
6. **`P0 — MISSING` Commercial SaaS Billing, OAuth & Quota Feature Gating (`backend/package.json`, `Login.jsx:126,180,221`, `Register.jsx:165,219,260`, `quotaService.js:14-61`):** Google/GitHub buttons are disabled `"Coming soon"`, zero Razorpay/Stripe SDKs, webhooks, invoices, or subscription lifecycle tables exist, and `quotaService.js` (`voiceEnabled`, `pdfDownloadEnabled`) flags are un-enforced.
7. **`P1 — CONFIGURATION REQUIRED` Judge0 External Execution & Resend Email Delivery (`backend/.env`, `judge0Service.js`, `emailService.js`):** Checked cleanly without leaking secrets (`hasDatabaseUrl: true`, `hasJwtSecret: true`, `hasGeminiKey: true`, `hasResendKey: false`, `dsaExecutionEnabled: false`, `dsaSecurityReviewApproved: false`, `hasJudge0Url: false`, `hasJudge0Key: false`).
8. **`P1 — BROKEN / IMPORTANT INFRA` Ephemeral Local Disk Uploads & In-Memory Rate Limits (`uploadMiddleware.js`, `rateLimitMiddleware.js`, `DEPLOY-CHECKLIST.md:82-83`):** Resumes saved to `backend/uploads/resumes` vanish on Render/Railway deploys; in-memory `Map` rate limiting drifts across multiple Node workers.

---

## 3. Complete Feature-by-Feature Reality Audit (All 15 Mandatory Attributes)

### Feature 1: Authentication, Session Security, Recovery & Deletion
- **Current implementation status:** `REAL AND LIVE VERIFIED` (core JWT Cookie+Bearer, bcrypt, CSRF Origin check, `DELETE /api/auth/account`); `CONFIGURATION REQUIRED` for live email delivery (`hasResendKey: false`); `MISSING` for Google/GitHub OAuth (`Login.jsx:180,221`, `Register.jsx:219,260`).
- **Exact source file and line number:** `backend/routes/authRoutes.js:19-59`, `backend/controllers/authController.js:1-160`, `backend/middleware/authMiddleware.js:7-71`, `backend/middleware/originCheckMiddleware.js:48-120`, `backend/services/tokenService.js:1-48`, `backend/services/emailService.js:1-95`, `backend/models/User.js:7-90`, `backend/migrations/003_auth_recovery.sql:1-25`, `frontend/src/pages/Login.jsx:126,180,221`, `frontend/src/pages/Register.jsx:1-100,165,219,260`.
- **Frontend route:** `/login`, `/register`, `/signup`, `/forgot-password`, `/reset-password`, `/verify-email`, `/profile`.
- **Backend API:** `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `POST /api/auth/verify-email`, `POST /api/auth/resend-verification`, `GET /api/auth/profile`, `PATCH /api/auth/profile`, `DELETE /api/auth/account`.
- **Database tables:** `users` (including `tier`, `role`, `email_verified`, `email_verified_at`, `token_version`), `auth_tokens` (`token_hash`, `purpose`, `expires_at`, `used_at`), cascades on `DELETE`.
- **External provider:** Resend HTTP API (`emailService.js`, via `fetch`) when `RESEND_API_KEY` set; OAuth provider: `NONE`.
- **Actual runtime evidence:** `auth-recovery.test.js` (`5/5 passed`), `security-critical.test.js` (`13/13 passed` incl. `authMiddleware` rejecting `?token=`, `Origin/Referer` rules, typed `DELETE` account wipe), `migrations-integration.test.js` (`23505` case-insensitive unique email constraint verified on real PostgreSQL). `.env` check confirms `hasResendKey: false`, `hasJwtSecret: true`.
- **Demo or mock dependencies:** Disabled `"Coming soon"` Google and GitHub buttons on `Login.jsx` & `Register.jsx`; when `RESEND_API_KEY` is empty, `emailService` skips sending and only logs verification/reset URL in `NODE_ENV=development`.
- **Missing functionality:** Google/GitHub OAuth 2.0 + PKCE flow, `oauth_accounts` linking table, multi-session refresh token rotation, live `RESEND_API_KEY` + verified sender domain.
- **Proposed real implementation:** Add `/api/auth/google` + `/callback` with PKCE + `oauth_accounts` in [SAAS_MONETIZATION_PLAN.md](./SAAS_MONETIZATION_PLAN.md); configure verified Resend domain in production.
- **Security implications:** Currently strong (SHA-256 single-use 32-byte tokens, `30m` expiry, `token_version` JWT revocation, non-enumeration fixed timing, `3/hr` forgot-password IP+email limiter, strict `>=32` char `JWT_SECRET` in prod). OAuth onboarding must never auto-link unverified emails to prevent pre-hijacking.
- **Estimated cost:** `$0/mo` Resend free tier (`<=3,000` emails/mo) or `$20/mo` Pro; `$0` Google OAuth.
- **Development effort:** `M` (`3–5 days` for Google OAuth + `oauth_accounts` + UI activation).
- **Acceptance criteria:** Unverified login stays non-blocking with banner; OAuth login creates/links safely only when Google verifies email; forgotten password issues SHA-256 token and invalidates prior JWTs; `DELETE /api/auth/account` clears DB + disk files completely.
- **Priority:** `P1` (OAuth onboarding lift + production email config).

### Feature 2: Mock Interview Engine (Question Generation, Room, Evaluation & Reports)
- **Current implementation status:** `REAL BUT UNVERIFIED` (live Gemini call not made in audit; full PostgreSQL persistence, transactional quota locking, schema validation, retry-once, prompt-injection defense, and unavailable provenance verified in unit/concurrency tests); `PARTIALLY IMPLEMENTED` (interview intelligence depth & context).
- **Exact source file and line number:** `backend/services/aiService.js:144-256, 289-348, 354-556`, `backend/utils/geminiTimeout.js:1-38`, `backend/controllers/interviewController.js:1-661`, `backend/controllers/reportController.js:1-250`, `backend/controllers/analyticsController.js:1-200`, `backend/models/Interview.js:100-185`, `backend/models/InterviewQuestion.js:1-52`, `backend/models/AnswerEvaluation.js:1-95`, `backend/models/Report.js:1-42`, `backend/routes/interviewRoutes.js:1-66`, `backend/routes/reportRoutes.js:1-16`, `backend/routes/analyticsRoutes.js:1-15`, `backend/migrations/005_evaluation_provenance.sql:1-27`, `frontend/src/pages/InterviewSetup.jsx:189`, `frontend/src/pages/InterviewRoom.jsx:63-65, 152-163, 270-271`, `frontend/src/pages/InterviewResult.jsx:68, 88-105, 245-263, 798-1012`, `frontend/src/pages/Analytics.jsx:155`.
- **Frontend route:** `/interviews/new`, `/interviews/:id`, `/interviews/:id/result`, `/interviews`, `/analytics`, `/dashboard`.
- **Backend API:** `/api/interviews/*` (status, create, list, get, start, answers, next-question, complete, abandon, evaluations, retry-evaluations, report, report/html), `/api/analytics/{overview,skills}`.
- **Database tables:** `interviews`, `interview_questions`, `interview_answers`, `answer_evaluations` (`evaluation_source`, `evaluation_status`), `interview_reports`, `ai_usage_events`.
- **External provider:** Google Gemini (`@google/generative-ai ^0.24.1`, `gemini-2.5-flash`), wrapped by `20s` `generateContentWithTimeout`.
- **Actual runtime evidence:** `phase3-interview.test.js` (`12/12 passed`), `phase4-analytics.test.js` (`5/5 passed`), `phase8-ui-audit.test.js` (`8/8 passed`), `phase9-release-hardening.test.js` (`11/11 passed`), `quota-concurrency.test.js` (`7/7 passed`: real Postgres serialized `2/10` interviews in `3` concurrent rounds). `hasGeminiKey: true` verified in `.env`; live Gemini call not fired per read-only rule.
- **Demo or mock dependencies:** Question-bank fallback cleanly labeled `"Sample questions, not AI-generated"`; when Gemini fails/times out or fails retry validation, no rubric scores are fabricated — `evaluation_status='unavailable'` + `practiceMetrics` (`wordCount`, `timeTakenSeconds`) only. Legacy pre-005 rows show `"Legacy, unverified"`.
- **Missing functionality:** Full-context resume/JD memory beyond `1000`/`800`/`150` char slices, dynamic probe/cross-questioning when an answer scores weak, adaptive difficulty adjustment, behavioral STAR-specific rubric, technical correctness verification provenance, question-specific rubric prompts.
- **Proposed real implementation:** See [AI_INTELLIGENCE_GAP_ANALYSIS.md](./AI_INTELLIGENCE_GAP_ANALYSIS.md) — `interview_type`-routed rubrics (`technical_v2`, `behavioral_star_v2`, `system_design_v2`), rolling difficulty + follow-up controller, full structured resume/JD injection, explicit `AbortController` timeout.
- **Security implications:** `<question>` / `<candidate_answer>` delimiter neutralization + length caps + HTML report escaping verified (`security-critical.test.js`); ensure no PII logged during retry failures.
- **Estimated cost:** `~$0.002–$0.008` per 5-question Gemini 2.5 Flash session depending on transcript/rubric tokens (`monthlyTokenQuota` caps spend at `25k`/`500k`/`2M`).
- **Development effort:** `M–L` (`5–8 days` for full context, dynamic follow-ups, adaptive difficulty & STAR rubric).
- **Acceptance criteria:** Behavioral sessions score STAR (`Situation/Task/Action/Result`) explicitly; weak answers (`<70`) trigger contextual follow-up probes referencing exact candidate claims; zero synthetic scores on Gemini failure; all existing `005` provenance tests stay passing.
- **Priority:** `P0` (Core product differentiator).

### Feature 3: Voice Interview Mode
- **Current implementation status:** `PARTIALLY IMPLEMENTED` (transcript capture works on Chrome/Edge WebSpeech); `BROKEN` (unsupported on Firefox/Linux/privacy Safari, fake CSS waveform in `AudioWaveform.jsx`); `MISSING` (real-time bidirectional AI voice); policy gap (`quotaService.js:24` `voiceEnabled: false` not enforced).
- **Exact source file and line number:** `frontend/src/pages/InterviewRoom.jsx:63-65, 152-163`, `frontend/src/components/AudioWaveform.jsx:5, 20, 35`, `backend/services/quotaService.js:24, 36, 48`, `backend/tests/phase6-voice.test.js`.
- **Frontend route:** `/interviews/:id`.
- **Backend API:** `POST /api/interviews/:id/answers` (accepts `transcript` + `answerText`; zero audio binary endpoints).
- **Database tables:** `interview_answers.transcript` (text only; zero audio files or buckets).
- **External provider:** Browser native Web Speech API (`SpeechRecognition` / `speechSynthesis`) — zero server voice API.
- **Actual runtime evidence:** `phase6-voice.test.js` (`3/3 passed` verifying text transcript persistence and zero raw audio server storage). Live mic capture not tested (Chromium blocked).
- **Demo or mock dependencies:** `AudioWaveform.jsx:5,20,35` uses fixed static CSS percentage bar keyframes toggled by `isRecording` boolean instead of real microphone PCM frequencies.
- **Missing functionality:** Gemini Live API / OpenAI Realtime API bidirectional WebSocket/WebRTC streaming, client `AudioWorklet` + `AnalyserNode`, real VAD, barge-in interruption, filler/pace telemetry, network reconnect, tier/minute metering, privacy toggle.
- **Proposed real implementation:** See [REALTIME_VOICE_ARCHITECTURE.md](./REALTIME_VOICE_ARCHITECTURE.md) — WebAudio `AnalyserNode` live waveform immediately (`S`), followed by server-brokered ephemeral Gemini Live WebSocket session + WebSpeech/text graceful fallback (`L`).
- **Security implications:** Ephemeral session tokens scoped per interview ID, audio consent disclosure in `Legal.jsx`, tier gating (`voiceEnabled`) enforced on session mint endpoint so Free users cannot exhaust paid Realtime/Live audio minutes.
- **Estimated cost:** Gemini Live audio ~$0.015–$0.04/min vs OpenAI Realtime ~$0.06/min input + $0.24/min output; requires per-tier minute caps.
- **Development effort:** `L` (`10–14 days` full pipeline; `1 day` real WebAudio `AnalyserNode` fix).
- **Acceptance criteria:** Waveform reacts to actual mic decibels; P95 voice-to-AI audio latency `< 900ms` over stable connection; speaking mid-response cancels AI playback (`< 250ms` barge-in); Free users cleanly prompted/fallback to text or Pro trial.
- **Priority:** `P1` (Fix `AudioWaveform` & `voiceEnabled` gating first; ship Live Voice in Phase 2).

### Feature 4: Resume Upload, Parsing & Job Description ATS Matching
- **Current implementation status:** `REAL AND LIVE VERIFIED` (secure PDF/DOCX upload, magic-byte validation, transactional upload quota lock, safe delete); `PARTIALLY IMPLEMENTED / HARDCODED` (75-word exact skill regex, default `75` fallback score, zero `pgvector` semantic similarity, ephemeral local disk storage).
- **Exact source file and line number:** `backend/services/resumeService.js:7-33, 96`, `backend/services/matchingService.js:43, 89, 99`, `backend/controllers/resumeController.js:1-100`, `backend/controllers/resumeMatchController.js:1-90`, `backend/middleware/uploadMiddleware.js:1-89`, `backend/models/Resume.js:1-90`, `backend/models/ResumeMatch.js:1-70`, `backend/routes/resumeRoutes.js:1-27`, `backend/routes/resumeMatchRoutes.js:1-17`, `frontend/src/pages/ResumeManager.jsx:1-95`, `frontend/src/pages/MatchResults.jsx`, `frontend/src/pages/JobDescriptions.jsx:1-100`.
- **Frontend route:** `/resumes`, `/jobs`, `/matches`.
- **Backend API:** `POST / GET / DELETE /api/resumes`, `/api/job-descriptions/*`, `/api/resume-matches/*`.
- **Database tables:** `resumes` (`parsed_text`, `extracted_data`, `storage_key`), `job_descriptions`, `resume_matches` (`scoring_version`, `match_data`), `ai_usage_events` (wait: matching does not log AI events since it uses no LLM).
- **External provider:** Local `pdf-parse` + `mammoth` only; zero embeddings/LLM provider today.
- **Actual runtime evidence:** `phase2-matching.test.js` (`4/4 passed`), `quota-concurrency.test.js` (`3/10` uploads + `7` temp files cleaned cleanly across 3 rounds), `security-critical.test.js` (path traversal cleanup verified).
- **Demo or mock dependencies:** Heuristic `scoringVersion: "heuristic_v1"` (`matchingService.js:89`); default `75` score if JD contains zero `KNOWN_SKILLS` keywords (`matchingService.js:43`). `KNOWN_SKILLS` covers ~75 tech keywords only (`resumeService.js:7-33`).
- **Missing functionality:** Structured YOE/role-history extraction, skill synonym taxonomy (`React.js` == `React`), Required vs. Preferred requirement weighting, `pgvector` embeddings similarity, explainable evidence snippets, persistent S3/R2 file storage (ephemeral disk breaks on container restart).
- **Proposed real implementation:** See [ATS_INTELLIGENCE_PLAN.md](./ATS_INTELLIGENCE_PLAN.md).
- **Security implications:** Local disk `backend/uploads/resumes` leaks uploaded binary durability on Render/Railway deploys (`DEPLOY-CHECKLIST.md:82-83`); pre-signed S3/R2 URLs must enforce content-type/size & ownership; never expose hiring probability promises.
- **Estimated cost:** Gemini `text-embedding-004` is near-free (~`$0.0001`/resume+JD); Cloudflare R2 `<$5/mo` at startup scale; Postgres `pgvector` (`$0` on Neon/Supabase/Postgres 16).
- **Development effort:** `M–L` (`5–7 days` taxonomy + structured extraction + `pgvector` + R2 storage).
- **Acceptance criteria:** Empty/generic JDs never return arbitrary `75%`; synonym normalization handles aliases (`k8s`, `PostgreSQL`, `TypeScript`); UI displays explicit score breakdown and non-hiring-probability framing.
- **Priority:** `P0` (Remove misleading `75` default & upgrade matching accuracy + object storage before cloud deploy).

### Feature 5: ATS Resume Builder & Live Design Studio
- **Current implementation status:** `REAL AND LIVE VERIFIED` (5 single-column ATS templates, live CSS variable Design Studio, client deterministic ATS checklist, JD keyword checker, uploaded resume import, `@media print` A4 PDF, transactional doc & import quotas); `PARTIALLY IMPLEMENTED` (no version history table, `pdfDownloadEnabled: false` not enforced on Free print).
- **Exact source file and line number:** `backend/services/resumeBuilderService.js:7, 89, 328-397, 704-759, 1163-1228`, `backend/controllers/resumeBuilderController.js:1-100`, `backend/models/ResumeDocument.js:1-100`, `backend/routes/resumeBuilderRoutes.js:1-45`, `backend/migrations/002_resume_builder.sql:1-17`, `frontend/src/pages/ResumeBuilder.jsx:320-495, 515-610`.
- **Frontend route:** `/resume-builder`.
- **Backend API:** `GET/POST /api/resume-builder`, `PATCH/PUT/DELETE /:id`, `POST /:id/improve`, `POST /:id/save-as-resume`, `POST /:id/keyword-check`, `POST /import-from-resume/:resumeId`.
- **Database tables:** `resume_documents`, `resumes` (`save-as-resume`), `ai_usage_events`.
- **External provider:** Optional Gemini (`gemini-2.5-flash`) with deterministic fallback (`rephraseDeterministically`, `parseResumeTextDeterministically`) when unavailable/timeout.
- **Actual runtime evidence:** `resume-builder.test.js` (`16/16 passed`), `quota-concurrency.test.js` (`2/10` builder docs & `1/10` monthly imports enforced cleanly under 10-way Postgres concurrency).
- **Demo or mock dependencies:** Deterministic rephraser fallback on Gemini absence/timeout clearly tagged `source: "deterministic_fallback"` (`resumeBuilderService.js:753`).
- **Missing functionality:** Version history snapshots / diff restore (`resume_document_versions`), bullet-to-JD contextual tailored rewrite suggestions with diff preview, alignment of `quotaService.js:25` (`pdfDownloadEnabled: false`) vs live `window.print()`.
- **Proposed real implementation:** Add lightweight JSONB snapshot history (`resume_document_versions`, capped at 20 versions/doc), contextual JD gap rewrite panel, and clarify pricing copy so Free includes `@media print` A4 PDF while Pro unlocks unlimited documents & AI rewrites.
- **Security implications:** Strong `50 KB` limit + whitelisted keys + XSS sanitization; future version history must prune old rows and cascade on `DELETE /api/auth/account`.
- **Estimated cost:** Low (`~$0.0005` per bullet improve via Gemini Flash; `$0` DB cost within Postgres JSONB).
- **Development effort:** `S–M` (`2–3 days` version history + diff UI).
- **Acceptance criteria:** Users can browse and restore previous saved versions of a builder document; pricing table and `quotaService.js` align 100% on PDF export entitlement.
- **Priority:** `P2`.

### Feature 6: Personalized Learning Roadmap
- **Current implementation status:** `REAL AND LIVE VERIFIED` (CRUD, custom items, regeneration preserving completed tasks); `PARTIALLY IMPLEMENTED` (no provenance badge when `VETTED_RESOURCES` deterministic fallback fires; unused `targetDate = null` hardcoded on frontend `LearningRoadmap.jsx:37`).
- **Exact source file and line number:** `backend/services/roadmapService.js:16-29, 39-148`, `backend/controllers/learningPlanController.js:1-180`, `backend/models/LearningPlan.js:1-90`, `backend/routes/learningPlanRoutes.js:1-48`, `frontend/src/pages/LearningRoadmap.jsx:1-195`.
- **Frontend route:** `/roadmap`.
- **Backend API:** `POST/GET/PATCH/DELETE /api/learning-plans`, item routes, `POST /:id/regenerate`.
- **Database tables:** `learning_plans`, `learning_plan_items`, `ai_usage_events`.
- **External provider:** Gemini `gemini-2.5-flash` with static `VETTED_RESOURCES` fallback (`roadmapService.js:16-29`).
- **Actual runtime evidence:** `phase5-roadmap.test.js` (`6/6 passed` incl. `ai_usage_events` telemetry & Gemini timeout fallback), `security-critical.test.js` (`sourceInterviewId` cross-user IDOR rejection verified).
- **Demo or mock dependencies:** Static `VETTED_RESOURCES` + `generateDeterministicCurriculum` (`roadmapService.js:16-148`) produces valid practice plan when Gemini fails, without telling the user in UI that the generated curriculum is a fallback template (`LearningRoadmap.jsx` grep found zero `fallback`/`deterministic` UI banner).
- **Missing functionality:** Plan provenance metadata persisted & shown (`generation_source`), editable `targetDate` picker (`LearningRoadmap.jsx:37` hardcodes `null`), adaptive re-scheduling when interviews expose new skill gaps.
- **Proposed real implementation:** Persist `generation_source` on `learning_plans`, expose date input in Create Modal, link weak interview skill gaps directly to recommended drills.
- **Security implications:** `sourceInterviewId` ownership already fixed cleanly (`security-critical.test.js`).
- **Estimated cost:** `~$0.001` per plan generation.
- **Development effort:** `S` (`1–2 days`).
- **Acceptance criteria:** Users see whether curriculum was AI-tailored or deterministic template and can set a real `targetDate` persisted in Postgres.
- **Priority:** `P2`.

### Feature 7: DSA Coding Arena & Judge0 Execution
- **Current implementation status:** `REAL AND LIVE VERIFIED` (50 DB-backed problems, per-user solved/attempted progress, submission history); `CONFIGURATION REQUIRED` (Judge0 RapidAPI execution disabled by env flags `DSA_EXECUTION_ENABLED=false`, `DSA_SECURITY_REVIEW_APPROVED=false`, empty `JUDGE0_API_*`); `BROKEN` UI claim (`mockData.js:38` claims `"Monaco editor"` vs `<textarea>` in `Dsa.jsx:388`).
- **Exact source file and line number:** `backend/data/problems/problems_01..08.json`, `backend/migrations/001_dsa_runner.sql:1-49`, `backend/services/dsaService.js:1-92`, `backend/services/judge0Service.js:1-132`, `backend/models/Dsa.js:1-88`, `backend/controllers/dsaController.js:1-58`, `backend/routes/dsaRoutes.js:1-18`, `frontend/src/pages/Dsa.jsx:388`, `frontend/src/data/mockData.js:38`.
- **Frontend route:** `/dsa`.
- **Backend API:** `GET /api/dsa/problems`, `GET /api/dsa/progress`, `GET /api/dsa/problems/:id/submissions`, `POST /api/dsa/submit`.
- **Database tables:** `coding_questions`, `coding_submissions`, `coding_test_results`.
- **External provider:** Judge0 CE via RapidAPI (`judge0Service.js`, JS ID `63` & Python ID `71` only).
- **Actual runtime evidence:** `dsa-runner.test.js` (`15/15 passed`), `problems-seed.test.js` (`8/8 passed` verifying 47 JSON problems + `ALLOW_PRODUCTION_SEED=true` + TLS guard), `phase7-dsa.test.js` (`3/3 passed`), `migrations-integration.test.js` (`50` active rows seeded with zero duplicates). `.env` confirms Judge0 flags off & keys empty.
- **Demo or mock dependencies:** None inside Express routes (safely returns `EXECUTION_DISABLED` or missing credentials error when off); however **`mockData.js:38` falsely advertises Monaco Editor**, and **`mcp/server.js:374-388` fakes `"Accepted"` / `42ms`**.
- **Missing functionality:** Live Judge0 key activation, sample vs. hidden test split, true Monaco Editor (`@monaco-editor/react`), C++/Java/Go/TypeScript support, Socratic AI hints, complexity analyzer, SQL & System Design arenas, timed contests.
- **Proposed real implementation:** See [ADVANCED_CODING_ENGINE_PLAN.md](./ADVANCED_CODING_ENGINE_PLAN.md) — start by fixing `mockData.js:38` truthfulness immediately + activating Judge0 keys + splitting sample vs. hidden tests before adding Monaco & multi-language runners.
- **Security implications:** Never execute untrusted candidate code inside the API process (`vm` / `eval` / `child_process` strictly banned); enforce per-user submission quotas on RapidAPI calls so one user cannot burn paid execution quota; keep `hidden_cases` out of `Dsa.jsx` and bounded `stderr` (`400` chars).
- **Estimated cost:** RapidAPI Judge0 CE (`$0` 50 calls/day basic -> `$10–$30/mo` Pro) or self-hosted isolated Judge0 Docker on dedicated worker VM (`$20–$40/mo`).
- **Development effort:** `S` (`1 day` Judge0 config + honest pricing text) up to `L` (`10–15 days` Monaco + multi-lang + hidden split + AI hints + SQL/System Design).
- **Acceptance criteria:** Live `"Two Sum"` submission executes on Judge0, returns per-case verdict without exposing hidden test inputs/outputs, and respects per-user daily limits; `mockData.js` reflects actual editor.
- **Priority:** `P0` (Activate Judge0 / fix false Monaco text) & `P1` (Hidden tests + Monaco + Hints).

### Feature 8: MCP Developer Tools (`mcp/server.js`)
- **Current implementation status:** `MOCK` / `HARDCODED` (100% synthetic across all 10 tools).
- **Exact source file and line number:** `mcp/server.js:15, 212-466`, `mcp/test-mcp.js:1-53`.
- **Frontend route:** None (STDIO JSON-RPC 2.0 developer server).
- **Backend API:** `BACKEND_BASE_URL` defined on `mcp/server.js:15` (`"http://localhost:5000"`) — **never called**.
- **Database tables:** **None** (does not import `pg` or call backend HTTP endpoints).
- **External provider:** None (claims `"Gemini 2.5 Flash"` and `"connected (PostgreSQL)"` statically on `L424-434`).
- **Actual runtime evidence:** Live execution of `node mcp/test-mcp.js` in this session (`MCP_EXIT=0`) printed hardcoded `{ "database": "connected (PostgreSQL)", "apiLatencyMs": 118, "dsaExecutionEngine": "operational" }` while backend `:5000` was not even running and `DSA_EXECUTION_ENABLED=false`! `nexa_submit_candidate_answer` (`L285-288`) uses `Math.random()`.
- **Demo or mock dependencies:** Entire tool handler switch in `mcp/server.js:212-466` is fake/static/random.
- **Missing functionality:** Authenticated HTTP client or shared read-only DB pool connecting all 10 tools to PostgreSQL/Express (with proper service-token scoping or deprecation).
- **Proposed real implementation:** Either wire `mcp/server.js` via authenticated service requests to `/api/health`, `/api/dsa/problems`, `/api/interviews` etc. (reading `NEXA_SERVICE_TOKEN` or user JWT) OR mark `mcp/` as experimental/dev stub and do not market `"10 production MCP tools"` until wired.
- **Security implications:** Any future real MCP wiring MUST enforce explicit user/tenant authorization — never expose one user's interviews/resumes over unauthenticated local STDIO.
- **Estimated cost:** `$0` infrastructure.
- **Development effort:** `M` (`3–4 days` to wire cleanly via authenticated backend client + real assertions in `mcp/test-mcp.js`).
- **Acceptance criteria:** `nexa_get_system_health` hits `GET /api/health` and reflects real `SELECT 1` status/latency; zero `Math.random()` in tool outputs; `mcp/test-mcp.js` asserts non-mock response payloads.
- **Priority:** `P0` (Critical integrity fix before external technical due diligence).

### Feature 9: Admin Dashboard & RBAC
- **Current implementation status:** `REAL AND LIVE VERIFIED`.
- **Exact source file and line number:** `backend/routes/adminRoutes.js:1-17`, `backend/controllers/adminController.js:1-67`, `backend/models/Admin.js:1-120`, `backend/middleware/authMiddleware.js:56-66`, `frontend/src/pages/Admin.jsx`, `frontend/src/components/Sidebar.jsx:93-100`.
- **Frontend route:** `/admin` (`AdminRoute.jsx`).
- **Backend API:** `GET /api/admin/overview`, `GET /api/admin/users`, `PATCH /api/admin/users/:id`.
- **Database tables:** Reads aggregates/metadata from `users`, `interviews`, `resumes`, `resume_documents`, `coding_submissions`, `ai_usage_events`.
- **External provider:** None.
- **Actual runtime evidence:** `admin.test.js` (`4/4 passed` checking `401`/`403` RBAC, privacy-safe aggregate queries, self-demotion & last-admin protection).
- **Demo or mock dependencies:** None.
- **Missing functionality:** Commercial SaaS MRR/churn/payment event KPIs, organization/cohort management, audit log table for admin role/tier changes.
- **Proposed real implementation:** Extend `Admin.getOverview()` in [SAAS_MONETIZATION_PLAN.md](./SAAS_MONETIZATION_PLAN.md) with `subscriptions`/`payment_events` revenue metrics and add `admin_audit_logs` on role/tier edits.
- **Security implications:** Privacy boundary verified strong (zero resume text, code, or interview answers exposed). Keep self-demotion & last-admin locks.
- **Estimated cost:** `$0`.
- **Development effort:** `S–M` (`2–3 days` alongside SaaS billing).
- **Acceptance criteria:** Non-admins receive `403`; every admin mutation writes `admin_audit_logs`; revenue overview aggregates strictly without exposing customer PII beyond metadata.
- **Priority:** `P2`.

### Feature 10: Commercial SaaS Billing, OAuth & Enterprise Multi-Tenancy
- **Current implementation status:** `MISSING` (`Billing/Subscriptions/Webhooks/Invoices/Referrals/Notifications/B2B Orgs`); `HARDCODED` pricing showcase in `frontend/src/data/mockData.js`.
- **Exact source file and line number:** `frontend/src/data/mockData.js:1-124`, `backend/services/quotaService.js:14-61`, `backend/middleware/originCheckMiddleware.js:50` (already reserves `/api/billing/webhook` exception), `backend/migrations/004_user_tier.sql:1-7`, `backend/scripts/migrate.js:1-260` (no billing or org tables).
- **Frontend route:** `#pricing` on `/`, disabled buttons on `/login` & `/register`.
- **Backend API:** **None** (zero `/api/billing/*`, `/api/auth/google`, `/api/organizations/*`).
- **Database tables:** Only `users.tier` (`free` default via `004`) exists; zero `subscriptions`, `invoices`, `payment_events`, `oauth_accounts`, `organizations`, `cohorts`.
- **External provider:** Target Razorpay (Subscriptions + HMAC-SHA256 webhooks) & Google OAuth 2.0 (neither installed or wired).
- **Actual runtime evidence:** `phase9-release-hardening.test.js` & `quota-concurrency.test.js` confirm `users.tier` (`free`/`pro`/`team`) quota limits enforce cleanly when set in DB, with zero payment path to upgrade a user.
- **Demo or mock dependencies:** Pricing cards (`Pro`/`Team`) exist statically in UI with `"Coming soon"` markers on unbuilt billing/team items.
- **Missing functionality:** Complete payment, webhook sync, proration/cancellation, invoice generation, referral attribution, notification inbox, enterprise multi-tenant RBAC.
- **Proposed real implementation:** Detailed in [SAAS_MONETIZATION_PLAN.md](./SAAS_MONETIZATION_PLAN.md) and [ENTERPRISE_ARCHITECTURE.md](./ENTERPRISE_ARCHITECTURE.md).
- **Security implications:** Webhook raw-body HMAC signature verification + idempotent `payment_events` key; strict tenant `organization_id` isolation & candidate consent grants before B2B launch.
- **Estimated cost:** Razorpay ~2% INR / ~3% international transaction fee; `$0` extra infra until BullMQ/R2 scale.
- **Development effort:** `L` (`10–14 days` B2C SaaS billing + OAuth; `15–21 days` Enterprise B2B layer).
- **Acceptance criteria:** Real checkout transitions `users.tier` atomically via signed webhook; idempotent replay never double-grants; enterprise evaluators see only consented cohort submissions.
- **Priority:** `P1` (B2C Billing + Google OAuth) / `P3` (Enterprise B2B).

### Feature 11: Marketing Hero Simulation & Legal Draft Pages
- **Current implementation status:** `DEMO` (intentionally interactive product showcase on Landing page) & `REAL AND LIVE VERIFIED` (accurate Privacy/Terms draft disclosures).
- **Exact source file and line number:** `frontend/src/components/HoloHero.jsx:181, 203-213`, `frontend/src/components/HeroDemoModal.jsx:90, 217`, `frontend/src/components/InterviewSimulationPreview.jsx:34-139, 318`, `frontend/src/pages/Legal.jsx:1-80`.
- **Frontend route:** `/`, `/privacy`, `/terms`.
- **Backend API:** None (pure client components).
- **Database tables:** None.
- **External provider:** None.
- **Actual runtime evidence:** `vite build` (`149` modules) & `eslint` (`0` errors/warnings); `phase8-ui-audit.test.js` verifies `Legal.jsx` discloses Gemini, Judge0, Resend, non-anonymous `ai_usage_events`, and `"Draft — needs review"`.
- **Demo or mock dependencies:** `HeroDemoModal` (`"94 / 100"`, `"Sample Rubric Evaluation (Demo)"`), `HoloHero` (`"92% Sample Readiness"`), `InterviewSimulationPreview` (`SIMULATION_TRACKS`, `"Demo preview"`) — **Preserve cleanly labeled as marketing demonstrations**.
- **Missing functionality:** Legal counsel review before commercial launch (updating `"Draft — needs review"` badge, GDPR/DPDP Data Processing Addendum & refund policy once billing launches).
- **Proposed real implementation:** Keep marketing hero showcase untouched; update Privacy/Terms alongside Razorpay, Google OAuth, and Live Voice launches.
- **Security implications:** `Legal.jsx` accurately reflects processors today; must stay synchronized whenever new sub-processors (Razorpay, R2/S3, Live Voice, Sentry) are added.
- **Estimated cost:** `$0` engineering; external legal review fee pre-commercial launch.
- **Development effort:** `S` (`1 day` copy updates per rollout).
- **Acceptance criteria:** Every hero preview retains explicit `"Demo"` / `"Sample"` labeling; Privacy Policy lists 100% of active external sub-processors.
- **Priority:** `P0` (Compliance gate before commercial traffic).

---

## 4. Infrastructure & Platform Reliability Reality Snapshot

| Subsystem | Source Evidence | Current State | Production Risk / Gap | Priority |
|---|---|---|---|---|
| **DB Migrations** | `backend/scripts/run-migrations.js:1-100`, `001..005` | `REAL AND LIVE VERIFIED` (`pg_advisory_lock`, checksums, `--dry-run`) | Prod TLS `rejectUnauthorized: true` cert chain unverified locally (`DEPLOY-CHECKLIST.md`) | `P0` pre-launch |
| **Quota Locking** | `quotaService.js`, `interviewController.js`, `resumeController.js`, `resumeBuilderController.js` | `REAL AND LIVE VERIFIED` (`SELECT ... FOR UPDATE` serialized concurrency) | Monthly token limit (`monthlyTokenQuota`) only enforced on `retry-evaluations`, not checked on `create`/`nextQuestion`/`roadmap`/`improve` pre-call | `P1` |
| **Rate Limiting** | `backend/middleware/rateLimitMiddleware.js:1-51` | `REAL BUT SINGLE-INSTANCE` (in-memory JS `Map`) | Resets on restart and does not share counters across horizontally scaled instances | `P2` |
| **File Storage** | `backend/middleware/uploadMiddleware.js:1-89`, `resumeController.js` | `REAL LOCAL DISK` (`backend/uploads/resumes`) | Ephemeral container disk loss on Render/Railway free deploy (`DEPLOY-CHECKLIST.md:82-83`) | `P0` pre-PaaS deploy |
| **Gemini Timeouts** | `backend/utils/geminiTimeout.js:1-38` | `REAL AND LIVE VERIFIED` (`Promise.race` `20s`) | Does not abort underlying HTTP socket on timeout (`AbortController` missing) | `P2` |
| **Bundle & E2E** | `task-2720.log` (`vite build`, `ci.yml`) | `149` modules built cleanly; `1.22 MB` JS bundle warning (`>500 kB`) | No route-level `React.lazy` splitting; **zero** Playwright E2E tests | `P1` |
