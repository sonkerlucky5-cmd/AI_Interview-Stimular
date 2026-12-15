# PRIORITIZED_PRODUCT_ROADMAP — Production Infrastructure & Commercial Launch Sequence

> **Scope:** Synthesizes all findings from Documents `01–09`, defines **measured-trigger production infrastructure** (avoiding premature complexity like microservices or unused queues), and establishes a crisp `P0 -> P3` execution roadmap with cost, effort, security gates, and acceptance criteria.

---

## 1. Section 8 — Measured Production Infrastructure Plan (Right-Sized, Not Over-Engineered)

Do **not** deploy Redis, BullMQ, S3 workers, or multi-service clusters blindly on Day 1. Adopt each piece strictly when its **measured trigger** hits:

| Component | Current Reality (`file:line`) | Immediate Action (0–500 Users) | Measured Scale Trigger (Adopt When...) | Security & Cost Notes |
|---|---|---|---|---|
| **Cloud Object Storage (Cloudflare R2 / S3)** | Local disk `backend/uploads/resumes` (`uploadMiddleware.js:1-89`, `DEPLOY-CHECKLIST.md:82-83`) | **MIGRATE NOW (`P0` pre-PaaS deploy)** unless hosting on a single VM with a mounted persistent volume. Ephemeral container restarts delete uploaded PDFs/DOCX files silently. | Always required on Render/Railway free/container deploys; `r2://` keeps server stateless (`DELETE /api/auth/account` purges bucket objects too). | Signed short-TTL keys scoped strictly to `userId`; **$0/mo** R2 free tier (`<= 10 GB`). |
| **Redis + BullMQ Job Queues** | Synchronous parsing (`resumeController.js`), in-memory `Map` limiter (`rateLimitMiddleware.js:1-51`) | **DEFER Redis & BullMQ (`P2`)** while running `1` Node process (`<= 500 MAU`). PDF parsing (`<300ms`) + `generateContentWithTimeout` work cleanly without Redis ops overhead. | Trigger when: **(a)** scaling to `>= 2` backend replicas (in-memory rate limit drifts across instances -> move rate limiting to Redis/Upstash), OR **(b)** P95 PDF/Whisper/embedding ingestion exceeds `2.5s` or ties up Node workers -> move heavy jobs to BullMQ. | Upstash Redis `$0–$10/mo`; never dump raw resume text/PII in unencrypted Redis keys without TTL (`<= 1h`). |
| **Distributed Rate Limiting** | In-memory `Map` (`rateLimitMiddleware.js:1-51`) | Adequate for single instance dev/staging; **add daily Judge0 & strict monthly token budgets in PostgreSQL (`P0`/`P1`)** now so container restarts can't reset expensive AI/Judge0 caps. | Scaling beyond `1` API container (`>1` worker / horizontal autoscaling) -> swap store adapter to Redis sliding window. | `rateLimitMiddleware.js` stays unchanged in interface; clean adapter swap later. |
| **Observability & Error Tracking** | `console.error` redacted logs (`errorMiddleware.js:94-97`), `run-migrations.js` structured JSON logs, `/api/health` (`SELECT 1`) | **Add Sentry (free tier) + structured request JSON logger (Pino) (`P1`)** before opening beta signups so `5xx` stack traces, Gemini timeout rates, and Judge0 `429` spikes are visible without SSHing into containers. Keep PII/answers redacted! | Upgrade logs/APM metrics only when P95 endpoints or Live Voice WebSockets exceed SLA targets (`OpenTelemetry`). | Sentry Developer Free (`$0`, `5k errors/mo`); configure `beforeSend` scrubbing `cookie`, `authorization`, `answerText`, `parsedText`. |
| **Backups & Migration Verification** | `run-migrations.js` (`pg_advisory_lock`, checksums); local Postgres `0` SSL (`DEPLOY-CHECKLIST.md`) | **Enable managed PostgreSQL PITR / daily snapshots + run live TLS test (`rejectUnauthorized: true`) (`P0`)** against staging/Neon URL before onboarding real users; test restore drill quarterly. | Mandatory on Day 1 of staging/production DB. | Neon Free/Launch (`$0–$19/mo` incl. PITR branches); **$0** extra backup daemon needed. |
| **Staging Environment & Secret Hygiene** | `.github/workflows/ci.yml:1-111` + `DEPLOY-CHECKLIST.md` | Provision 1 low-cost **Staging branch + DB** mirroring production (`CLIENT_URL`, reverse-proxy `/api` cookie rewrite, Resend test domain, Razorpay Test Mode, Gemini low-quota key). | Mandatory before accepting live payments (`SAAS_MONETIZATION_PLAN.md`) or opening public beta. | Keeps production keys/DB isolated from QA experiments. |
| **Security Scanning in CI** | Strict CI runs `eslint`, `17` backend suites, throwaway DB migrations, `mcp/test-mcp.js` | **Add `npm audit --audit-level=high` + Secret Scanning (`gitleaks` / GitHub native push protection) + periodic `DEPENDABOT` PRs (`P1`)** cleanly inside `.github/workflows/ci.yml`. | Zero runtime cost (`$0` on GitHub Actions); immediately catches vulnerable npm updates or accidental committed `.env`. | Ensure no audit step leaks `.env` or uses fake `|| true`. |
| **Playwright E2E Testing** | **0 E2E browser tests** (Chrome remote debugging currently blocked) | **Add minimal 6-flow Playwright Chromium smoke suite (`P1`)** in CI against built Vite + ephemeral Postgres (Landing Dark/Light contrast, Signup/Login, Resume upload/ATS check, Mock interview + Unavailable fallback, Resume Builder PDF preview, DSA workspace). Require explicit package approval for `@playwright/test`. | Needed before continuous commercial shipping because React unit/backend tests cannot catch runtime Vite router/CSS/layout regressions. | Runs inside existing GitHub Actions (`$0`); keeps total CI run under `~5 min`. |

---

## 2. Prioritized Commercial Product Roadmap (`P0 -> P3`)

### Phase P0 — Credibility, Honesty, Security & Cloud Pre-Flight (`Week 1`, Effort: `M` / ~5–7 days, Infra Cost: `$0–$5/mo`)
*Fix every discrepancy between what NEXA AI promises/claims and what executes at runtime before inviting recruiters or external users.*
1. **Fix or Quarantine Synthetic MCP Server (`mcp/server.js:15, 212-466`, `mcp/test-mcp.js`):**
   - Wire all 10 tools via authenticated HTTP calls to `/api/health`, `/api/dsa/problems`, etc., OR remove `Math.random()` / fake `"connected (PostgreSQL)"` / `"118ms"` claims and rewrite `mcp/test-mcp.js` with real assertions (`PRODUCT_REALITY_AUDIT.md`).
2. **Fix False Pricing Copy (`frontend/src/data/mockData.js:38`):**
   - Change `"In-browser Monaco editor..."` to accurately match the shipped JS/Python code editor until `@monaco-editor/react` is approved and bundled.
3. **Eliminate Flattering Fallback `75` in ATS Matching (`backend/services/matchingService.js:43`) & Label Fallbacks:**
   - Return `score: null` + explicit guidance when JD lacks recognizable requirements; add `generation_source` provenance badge in `LearningRoadmap.jsx` when `VETTED_RESOURCES` fallback fires (`AI_INTELLIGENCE_GAP_ANALYSIS.md`, `ATS_INTELLIGENCE_PLAN.md`).
4. **Activate Configuration-Gated Core Services & Cloud Pre-Flight:**
   - Configure `RESEND_API_KEY` + verified sender domain (`emailService.js`), `JUDGE0_API_URL` + `JUDGE0_API_KEY` + `DSA_EXECUTION_ENABLED=true` + `DSA_SECURITY_REVIEW_APPROVED=true` (add per-user daily Judge0 submission cap & enforce `monthlyTokenQuota` pre-call on ALL Gemini routes!), migrate `backend/uploads/resumes` off ephemeral disk to **Cloudflare R2 / S3**, verify live **PostgreSQL TLS (`rejectUnauthorized: true`)** + Staging reverse-proxy cookie topology, and unblock **Live Browser Verification** (Chrome DevTools / Playwright + fix `ThreeSphereCanvas.jsx:295` `prefers-reduced-motion` + Vite `React.lazy` code splitting).
- **Phase P0 Exit Gate:** Zero mock/synthetic outputs in any reachable path; `"Two Sum"` executes live via Judge0; password reset emails send via Resend; file uploads persist across server restarts; Chrome verification checklist passes 100% across `375/768/1280px` in Dark & Light modes.

### Phase P1 — Real AI Interview & Smart ATS Differentiation (`Weeks 2–3`, Effort: `L` / ~10–14 days, Marginal Cost: Gemini tokens `~$0.003–$0.01`/session)
*Turn the core product experience into something visibly smarter than a generic GPT wrapper.*
1. **Real AI Interview Intelligence (`AI_INTELLIGENCE_GAP_ANALYSIS.md`):**
   - Replace `1000`/`800`/`150` char truncations (`aiService.js:172-177`) with structured `session_context` brief; pass full prior turn + rubric into `evaluateAnswer`; implement `behavioral_star_v2` vs `technical_v2` vs `system_design_v2` rubrics with `expectedConcepts`; enable `1`-hop dynamic follow-up cross-questioning on shallow answers + adaptive `1–5` difficulty scaling while preserving zero score fabrication (`005_evaluation_provenance.sql`).
2. **Real WebAudio Waveform & Entitlement Honesty (`REALTIME_VOICE_ARCHITECTURE.md` Step 1):**
   - Replace fake boolean CSS animation in `AudioWaveform.jsx` with live `AudioContext` + `AnalyserNode` mic visualization; wire `voiceEnabled` quota/labeling cleanly.
3. **Smart ATS Engine (`ATS_INTELLIGENCE_PLAN.md`):**
   - Canonical 500+ skill synonym ontology (`k8s` -> `Kubernetes`), Required vs Preferred JD classification, YOE timeline parser, PostgreSQL `pgvector` embeddings (`text-embedding-004` + deterministic TF-IDF fallback), PDF parseability hygiene check, non-hiring disclaimer UI, and `resume_document_versions` history in Resume Builder.
4. **Playwright E2E + Sentry + Security Audit CI (`Section 8`):**
   - Add Playwright critical-path E2E suite, Sentry PII-scrubbed monitoring, and `npm audit` CI gate.
- **Phase P1 Exit Gate:** Behavioral interviews grade explicit STAR dimensions; weak technical answers trigger contextual follow-up probes; synonym/semantic ATS test suite beats heuristic `v1`; Playwright E2E passes cleanly in CI.

### Phase P2 — Commercial SaaS Launch & Coding IDE Upgrade (`Weeks 4–6`, Effort: `L` / ~12–16 days, Cost: Razorpay ~2% TX + RapidAPI `$10–$30/mo` Judge0)
*Turn NEXA AI into a revenue-generating SaaS with frictionless onboarding and high-value Pro entitlements.*
1. **Google OAuth + Razorpay Billing (`SAAS_MONETIZATION_PLAN.md`):**
   - Ship Google OAuth 2.0 + PKCE (`oauth_accounts` verified-email safe linking), activate Login/Register social buttons cleanly; integrate Razorpay Checkout + HMAC-SHA256 `/api/billing/webhook/razorpay` + idempotent `payment_events` + `subscriptions` + GST/tax invoice HTML/PDF + failed-payment grace/dunning + referral rewards + Admin MRR/churn aggregate dashboard + real usage meter in `/profile`.
2. **Advanced Coding IDE (`ADVANCED_CODING_ENGINE_PLAN.md` Phases A–B–C):**
   - Sample vs. hidden test case split (`Run Sample` vs `Submit`), lazy-loaded Monaco Editor (`@monaco-editor/react`) matched to Obsidian & Ice-White themes, C++17 / Java 17 / Go / TypeScript Judge0 runners, Socratic progressive AI Hints, complexity estimation badge, and DSA Topic Mastery Analytics feeding `/roadmap`.
3. **Observability & Redis Trigger Check:**
   - Monitor P95 latency & memory rate limits; provision Upstash Redis + BullMQ only if multi-instance scaling or async queue pressure demands it.
- **Phase P2 Exit Gate:** End-to-end test purchase upgrades Free -> Pro via webhook and unlocks paid quotas cleanly; candidate solves DSA problem in Monaco using C++/Python/JS against hidden tests with Socratic AI hints.

### Phase P3 — Live Bidirectional Voice, SQL/System Design & Enterprise B2B (`Months 2–3+`, Effort: `L` / `25–35 days`)
*Expand TAM cleanly once B2C retention and unit economics stabilize.*
1. **Real-Time Conversational Voice Interview (`REALTIME_VOICE_ARCHITECTURE.md` Step 2):**
   - Node WS Voice Gateway + Gemini Live API (`BidiGenerateContent`) + OpenAI Realtime fallback, `server_vad` + `<250ms` barge-in, reconnect replay, P95 TTFA tracking, and `120 min/mo` Pro metering (`007_voice_sessions.sql`).
2. **SQL Playground, System Design Canvas & Virtual Contests (`ADVANCED_CODING_ENGINE_PLAN.md` Phase D):**
   - Client SQLite WASM SQL track (`$0` server cost), interactive architecture whiteboard + AI capacity/SPoF review, and timed 90-min DSA contests.
3. **Enterprise / University / Recruiter Multi-Tenancy (`ENTERPRISE_ARCHITECTURE.md`):**
   - Extend modular monolith with `organizations`, `organization_members`, `cohorts`, `assessment_assignments`, Postgres RLS isolation, explicit `candidate_share_grants` consent gate, mentor reviews, and cohort placement analytics (`009_enterprise_tenants.sql`).
- **Phase P3 Exit Gate:** Live voice round achieves P95 TTFA `<1.1s` with working barge-in & graceful text fallback; Pilot organization runs assigned interview + DSA cohort with verified zero cross-tenant leakage.

---

## 3. Master Sequencing & Cost Summary Table

| Priority | Deliverable Cluster | Est. Effort | Added Monthly Infra / API Cost (100–500 Active Users) | Primary Risk Eliminated |
|---|---|---|---|---|
| **P0** | MCP truth fix, `mockData` Monaco copy fix, sparse-JD `75` score removal, live Resend + Judge0 activation, R2 upload storage, Staging cookie + Postgres TLS test, Live Chrome E2E unblocked | `5–7 days` | `$0–$10/mo` (R2 Free + RapidAPI Judge0 basic + Resend Free) | Integrity embarrassment, silent data loss on deploy, unverified browser regressions |
| **P1** | AI full-context/follow-up/STAR/adaptive engine, live `AudioWaveform`, `pgvector` semantic ATS + Builder versions, Sentry + Playwright CI | `10–14 days` | `$5–$25/mo` (Gemini Flash + `text-embedding-004`, Sentry Free) | Commodity wrapper quality, fake waveform UI, weak ATS keyword recall |
| **P2** | Google OAuth PKCE, Razorpay Subscriptions + Webhooks + Invoices + Admin MRR, Sample/Hidden DSA split, Lazy Monaco + C++/Java/Go + AI Hints | `12–16 days` | Razorpay `2–3%` fee + `$10–$30/mo` Judge0 Pro | Zero monetization path, un-monetized AI burn, missing IDE languages |
| **P3** | Gemini Live Real-Time Voice WS, SQLite WASM SQL + System Design Canvas + Contests, Modular-Monolith Multi-Tenant B2B Orgs + RLS | `25–35 days` | `$20–$80/mo` scaled by paid voice minutes (covered by Pro/Enterprise ARPU) | WebSpeech failure outside Chrome, B2B campus/recruiter revenue expansion |
