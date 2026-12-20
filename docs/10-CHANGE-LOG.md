# 10 — Change Log

## [Copy Honesty Fix: Real-Time / Live Claims] — 2026-12-20
- Rewrote misleading `"real-time"` / `"live"` / `"instant"` copy on landing components (`HoloHero.jsx`, `HeroDemoModal.jsx`, `InterviewSimulationPreview.jsx`, `Footer.jsx`, `Home.jsx`, `mockData.js`) to accurately reflect turn-by-turn evaluation and browser WebSpeech dictation / read-aloud, while keeping `"Sample"` and `"Demo preview"` labels on demo widgets.
- Added regression test in `backend/tests/phase8-ui-audit.test.js` blocking `"LIVE AI EVALUATION"` and related overclaims from returning. No backend, package, layout, or style changes.

- **2026-12-19:** Added `"test": "node --test tests/*.test.js"` script to `backend/package.json`.

## [Batch 3B: Live Browser QA Layout, Overflow & Contrast Fixes] — 2026-12-19

### Approved Scope
- Frontend-only layout, mobile overflow (`320px`–`768px`), Light-mode contrast, cross-route hash navigation, and landing/builder polish identified by live Chrome QA, plus docs. No backend logic changes, no migrations, no new packages, no `.env` edits, and no git commit/push.

### Added / Changed
- **1. Design Studio Mobile Bottom Sheet (`components.css`, `pages.css`, `responsive.css`):**
  - Added opacity-only `@keyframes page-fade-in` for `.page` so no residual `transform` traps `position: fixed` descendants; made `.resume-design__sheet-handle` and `.resume-design__header` sticky at top of the mobile sheet with a `36px` `Done` button and clean `320px` 2-column preset wrapping.
- **2. Interview Result AI Feedback Card (`InterviewResult.jsx`):**
  - Removed `maxHeight: "250px"` and `overflowY: "auto"` on the AI Feedback bullets container so feedback grows naturally at all widths (`320`–`1920`); aligned Card 2 (`Skill Breakdown`) bars to top and allowed `Improvements (N)` tab pill text to wrap cleanly at `320px`.
- **3. Cross-Route Hash Navigation (`scrollToSection.js`, `ScrollToTop.jsx`, `Reveal.jsx`):**
  - Added `scrollToSectionWhenReady` (waits for lazy `Home` target + 2 stable layout frames, calls `window.__lenis.resize()`, and dispatches `nexa:reveal-sections`) so `Reveal` sections above and within `/#features` and `/#pricing` reveal immediately when landing from `/privacy` or `/login`.
- **4. Mobile Overflow & Clipping (`320px`–`768px`):**
  - Fixed `Profile.jsx` (`className="page"`, `min(240px, 100%)` grids, wrapping Delete button), `Dsa.jsx` (`#dsa-search` `minWidth: 0`), `ThreeSphereCanvas.jsx` + `HoloHero.css` (`ResizeObserver`, responsive camera `z`, `overflow: hidden` canvas container), `Home.jsx` (`min(320px/280px/260px/240px, 100%)`, `overflowX: "clip"`), `SkillRadarChart.jsx` (`viewBox` padding `padX=66, padY=18`), `Dashboard.jsx` + `pages.css` (`minmax(0, 1fr)` below `1080px`), `Analytics.jsx` + `components.css` (stacked KPI `<strong>` + wrapping timeline `Scorecard →`), `MatchResults.jsx` (wrapping `View Report` row), and `InterviewRoom.jsx` (compact mobile form padding & button wrapping).
- **5. Light Mode Contrast (Dark Mode Preserved):**
  - Added `[data-theme="light"] .navbar__toggle` (`layout.css`), darkened `[data-theme="light"] .btn--danger` (`#9f1239`) and applied `btn btn--danger` to `Exit Session` (`InterviewRoom.jsx`), added readable `[data-theme="light"]` disabled primary button styles (`components.css`), removed invalid double `1px solid var(--border-glass)` on `Login.jsx` & `Register.jsx` cards/inputs, and added `.auth-track-btn` Light/Dark styles (`pages.css`, `Register.jsx`).
- **6. Landing, 404 & Builder Polish:**
  - Kept `Watch Demo` on one row on desktop (`HoloHero.css`), made `InterviewSimulationPreview.jsx` artifact header/filename & sample score follow the selected tab, replaced expanded FAQ `+` with `aria-hidden="true"` `−` (`Home.jsx`), linked `Terms of Service` (`/terms`) and `Privacy Policy` (`/privacy`) on `Register.jsx`, updated `NotFound.jsx` to brand emerald/mint tokens, and added opaque `Toaster` error styling (`App.jsx`) + `role="alert"` 403 quota banner/toast (`ResumeBuilder.jsx`).

### Verification
- **Items 1–5 Browser QA (Chrome DevTools, screenshots-only mode):** Verified PASS across `320x700`, `375x812`, `768x900`, and `1280x800` in both Dark and Light modes.
- **Item 6 Browser QA & Throwaway Account Cleanup:** `UNVERIFIED` (frontend dev server on `http://localhost:5173` was not running after server restart). Exact DOM `scrollWidth` script checks `UNVERIFIED` (`evaluate_script` permission timed out).
- **Frontend ESLint & Build:** `npx eslint src --max-warnings=0` (`0` errors, `0` warnings) and `vite build` (`152` modules, built in `1.05s`).
- **All 18 Backend Suites:** `18/18` passed from both `backend/` and the repo root.
- **GitHub Push / Commit:** **NOT PERFORMED.**

---

## [Batch 3A: Live Browser QA Defect Fixes] — 2026-12-17

### Approved Scope
- Fix the 6 defects identified during live Chrome QA (`Patch roadmap checkbox`, `Lazy route chunk boundary`, `Idempotent interview start`, `Analytics IANA timezone bucketing + real-Postgres integration test`, `Line-level match evidence & roadmap role CTA`, `Production error sanitization & development relative stack paths`), plus unit/integration tests and docs only. No new npm packages, no migrations edited or added, no `.env` edits, and no git commit/push.

### Added / Changed
- **1. Roadmap Task Checkbox Partial Update (`backend/models/LearningPlan.js`, `backend/controllers/learningPlanController.js`, `frontend/src/pages/LearningRoadmap.jsx`, `backend/tests/phase5-roadmap.test.js`):**
  - Updated `LearningPlan.update` and `LearningPlan.updateItem` to omit `undefined` keys when building `SET` clauses so `PATCH /api/learning-plans/:id/items/:itemId` with `{"status":"completed"}` never binds `task = NULL` (`23502`).
  - Updated `updatePlanItemHandler` to validate only provided partial fields (`status`, non-empty `task`, `notes`, `estimatedMinutes`, `targetDate`), enforce ownership (`404 ITEM_NOT_FOUND`), and return updated `planSummary`.
  - Updated `LearningRoadmap.jsx` to guard duplicate in-flight toggles per item, sync server `progressPercentage`/`completedItems` across active plan & plan list, and display both a toast and an inline `role="alert"` banner on failure.
- **2. Lazy Route Chunk Error Boundary (`frontend/src/components/ChunkErrorBoundary.jsx`, `frontend/src/App.jsx`, `backend/tests/phase8-ui-audit.test.js`):**
  - Added `ChunkErrorBoundary` wrapping `<Suspense fallback={<Loader fullscreen label="Loading page..." />}>` around lazy `<Routes>`, performing at most one `sessionStorage`-guarded (`nexa_chunk_reload_attempted`) automatic `window.location.reload()` on dynamic import / chunk failures and rendering an accessible fallback card with a `"Reload page"` button when recovery cannot proceed.
- **3. Idempotent Interview Start (`backend/models/InterviewQuestion.js`, `backend/controllers/interviewController.js`, `frontend/src/services/interviewService.js`, `frontend/src/pages/InterviewRoom.jsx`, `backend/tests/phase3-interview.test.js`):**
  - Added `InterviewQuestion.createOrFind` (`ON CONFLICT (interview_id, position) DO NOTHING`) and updated `startInterviewHandler` with in-flight request deduplication (`inFlightStarts`), `200` idempotent replay for `in_progress` sessions + `23505` fallback recovery, and explicit `409` errors (`INTERVIEW_ALREADY_COMPLETED` / `INTERVIEW_ABANDONED`) for finished interviews.
  - Added `cancelled` cleanup guards in `InterviewRoom.jsx` and in-flight deduplication (`createStartInterviewRequester`) in `interviewService.js` so React StrictMode double-mounts no longer fire concurrent `POST /start` races.
- **4. Analytics Local Timezone Grouping (`backend/controllers/analyticsController.js`, `frontend/src/services/analyticsService.js`, `backend/tests/phase4-analytics.test.js`, `backend/tests/analytics-integration.test.js`):**
  - Added `resolveTimeZone` (validated against safe pattern + `Intl.DateTimeFormat` + `Intl.supportedValuesOf`, defaulting cleanly to `"UTC"` if missing or invalid) and `buildWeeklyDateWindow`, querying `(created_at AT TIME ZONE $2)::date` formatted via `to_char` in `getAnalyticsOverview`.
  - Updated `getAnalyticsOverviewRequest` to send the browser's IANA timezone via `?tz=...` using `Intl.DateTimeFormat().resolvedOptions().timeZone`.
  - Added unit tests (`phase4-analytics.test.js`) and real PostgreSQL throwaway-DB integration tests (`analytics-integration.test.js`) verifying `01:00 IST` and `23:30 IST` Thursday sessions both bucket onto `Thu` under `Asia/Kolkata` and split cleanly across `Wed`/`Thu` under `UTC`.
- **5. Match Evidence Excerpts & Roadmap Role CTA (`backend/services/matchingService.js`, `frontend/src/pages/MatchResults.jsx`, `backend/tests/phase2-matching.test.js`):**
  - Added `extractSkillEvidence` in `matchingService.js` to extract short resume line/sentence excerpts mentioning each matched skill or alias (clipping centered around the match for long lines and omitting unmentioned skills instead of falling back to the top 200 characters).
  - Updated `MatchResults.jsx` to pass `activeMatch.job_role || activeMatch.job_title || ""` in the `/roadmap?role=...&gaps=...` CTA and load full match details when selecting historical match entries.
- **6. Error Response Sanitization (`backend/middleware/errorMiddleware.js`, `backend/tests/security-critical.test.js`):**
  - Updated `errorHandler` to resolve `NODE_ENV` dynamically, suppress `stack`, filesystem paths, and internal messages for `4xx` and `5xx` in `production`, and retain `stack` with absolute filesystem paths converted to repo-relative / scrubbed `<external>` paths in `development`.

### Verification
- **All 18 Backend Suites Passed from BOTH `backend/` AND Repo Root:**
  - `admin.test.js` (4/4), `analytics-integration.test.js` (3/3), `auth-recovery.test.js` (5/5), `dsa-runner.test.js` (16/16), `migrations-integration.test.js` (20/20), `migrations-runner.test.js` (6/6), `phase2-matching.test.js` (7/7), `phase3-interview.test.js` (15/15), `phase4-analytics.test.js` (7/7), `phase5-roadmap.test.js` (8/8), `phase6-voice.test.js` (3/3), `phase7-dsa.test.js` (3/3), `phase8-ui-audit.test.js` (14/14), `phase9-release-hardening.test.js` (11/11), `problems-seed.test.js` (10/10), `quota-concurrency.test.js` (8/8), `resume-builder.test.js` (16/16), `security-critical.test.js` (15/15).
- **Frontend ESLint & Production Build:** `npx eslint src --max-warnings=0` (`0` errors, `0` warnings) and `vite build` (`152` modules, built in `2.32s`).
- **GitHub Push / Commit:** **NOT PERFORMED.**

---

## [Batch 2: Mobile & Responsive QA Fixes, Modal/Reveal Polish & Accessibility] — 2026-12-16

### Approved Scope
- Fix the 6 verified mobile/responsive and accessibility defects from Chrome QA across approved frontend CSS/JSX files and docs only, preserving dark and light themes, existing desktop layouts, and all backend logic/migrations/tests untouched. No new packages, no commit/push, and no real secrets.

### Added / Changed
- **Resume Builder Mobile Sheet, Toggle & Toaster Offset (`frontend/src/css/responsive.css`, `frontend/src/css/pages.css`, `frontend/src/App.jsx`):**
  - Scoped `container-type: inline-size` to `.dashboard-main:not(:has(.resume-builder__design-sheet))` and removed `container-type` from `.resume-builder__editor` so `position: fixed` pins `.resume-builder__design-sheet` to the viewport bottom instead of the scroll container end while keeping `@container` queries working for `.metrics-grid` and `.session-item`.
  - Added mobile overrides (`button.resume-design__toggle`, `swatch`, `icon-btn`) + flex shrinking on `.resume-design__switch-row > div` so the `ATS-safe mode` switch is never stretched/clipped by global mobile `44px` button rules.
  - Added `containerClassName="nexa-toaster"` on `<Toaster>` in `App.jsx` and positioned `.nexa-toaster` below the sticky navbar on `<= 768px` viewports so toasts never overlap the mobile hamburger toggle.
- **Scroll Reveal for Tall Sections (`frontend/src/components/Reveal.jsx`):**
  - Switched `IntersectionObserver` to `threshold: 0` with `rootMargin: "0px 0px -24px 0px"` so sections taller than narrow viewports (`320px`) reveal immediately upon entering view, while lazy state initialization + media-query listener render content immediately under `prefers-reduced-motion: reduce`.
- **DSA Mobile Card Layout (`frontend/src/pages/Dsa.jsx`, `frontend/src/css/responsive.css`):**
  - Added `dsa-table-card`, `dsa-problems-table`, and `data-label` attributes on `/dsa` table cells so viewports `<= 640px` render crisp stacked cards with zero sliced badges or clipped titles while keeping the desktop table untouched.
- **Hero Floating Card Spacing (`frontend/src/components/HoloHero.css`, `frontend/src/css/responsive.css`):**
  - Increased `.hero-3d-stage` width/spacing at `<= 992px` (`768px` tablet clearance above capability cards) and flowed the 4 telemetry cards into a responsive 2-column grid (`<= 640px`) and 1-column stack (`<= 400px`, including `320px`) below the 3D orb so `"92% Sample Readiness"` never overlaps or clips.
- **Dashboard Chip Contrast & HeroDemoModal UX (`frontend/src/css/pages.css`, `frontend/src/components/HeroDemoModal.jsx`):**
  - Updated `[data-theme="light"] .dashboard-user-meta strong` to `var(--title)` on `[data-theme="light"] .dashboard-user-chip` so user names are crisp and legible in Light Mode without altering Dark Mode.
  - Added `flexShrink: 0`, explicit circle dimensions, `aria-label="Close demo modal"`, `role="dialog"`, `aria-modal="true"`, and `Escape` key handler to `HeroDemoModal.jsx`.
- **Accessibility & Form Attributes (`frontend/src/pages/Home.jsx`, `Login.jsx`, `Register.jsx`, `pages.css`, `ResumeDesignPanel.jsx`, `Dashboard.jsx`, `Admin.jsx`, `Dsa.jsx`, `InterviewHistory.jsx`, `JobDescriptions.jsx`, `MatchResults.jsx`, `ResumeManager.jsx`, `ResumeBuilder.jsx`):**
  - Added `aria-expanded`, `aria-controls`, `id`, and `role="region"` to FAQ accordion items on `Home.jsx`.
  - Added visible light-mode borders/pills (`.auth-oauth-btn--disabled`, `.auth-oauth-badge--soon`) on disabled OAuth buttons in `Login.jsx` & `Register.jsx`.
  - Added `id` and `name` attributes across all remaining JSX form controls (`0` missing across `frontend/src`).

---

## [Batch A: Judge0 Daily Quotas, Honest Boundary ATS Matching, Code Splitting & Post-Parse Resume Cleanup] — 2026-12-16

### Approved Scope
- Implement 4 small targeted improvements: (1) UTC-day per-user Judge0 daily submission quota derived from `coding_submissions` under `FOR UPDATE` row lock before external HTTP dispatch, (2) honest `insufficient_data` ATS matching (`score: null`), boundary-safe skill matching, and editable synonym aliases, (3) `React.lazy` + `Suspense` route code splitting and `prefers-reduced-motion` static frame support for `ThreeSphereCanvas`, and (4) immediate post-parse deletion of uploaded resume files. No new packages, no new migrations, no commit/push, no production DB, and no real secrets.

### Added / Changed
- **Judge0 Per-User Daily Quotas (`backend/services/quotaService.js`, `backend/models/Dsa.js`, `backend/services/dsaService.js`, `backend/controllers/dsaController.js`, `frontend/src/pages/Dsa.jsx`):**
  - Added `maxDailyDsaSubmissions` per tier (`free: 15`, `pro: 100`, `team: 500`), `assertDsaDailyQuota`, and `getDsaDailyQuotaStatus` in `quotaService.js`.
  - Added `Dsa.countDailyRunnerSubmissions` counting UTC-day rows in `coding_submissions` where `status <> 'execution_disabled'` and `runner_reference IS DISTINCT FROM 'not_dispatched'` (deriving usage without adding migration `007`).
  - Updated `dsaService.submit` to acquire `withUserQuotaLock` (`SELECT id FROM users WHERE id = $1 FOR UPDATE`) only when execution is enabled & approved, atomically count + assert + insert `'running'`, and release the transaction before calling Judge0; non-dispatched config/network failures (`JUDGE0_CONFIGURATION_MISSING`, `JUDGE0_FETCH_UNAVAILABLE`) mark `runnerReference = 'not_dispatched'` so they do not consume daily quota.
  - Updated `Dsa.jsx` with a daily Judge0 remaining quota header badge and clear `QUOTA_EXCEEDED` remaining-limit UI hint.
- **Honest ATS Matching, Word Boundaries & Synonyms (`backend/services/resumeService.js`, `backend/services/matchingService.js`, `backend/controllers/resumeBuilderController.js`, `frontend/src/pages/MatchResults.jsx`, `frontend/src/pages/ResumeBuilder.jsx`):**
  - Removed the hardcoded `75` fallback in `calculateResumeMatch`; when a JD yields zero extractable skills, it returns `score: null`, `scoringStatus: "insufficient_data"`, `scoringVersion: "heuristic_v2"`, an explicit explanation `message`, and empty `matchedSkills`/`missingSkills` lists while preserving all existing response keys.
  - Added editable `SKILL_ALIASES` map (`Kubernetes: ["k8s"]`, `React: ["reactjs", "react.js"]`, `JavaScript: ["js", ...]`, `PostgreSQL: ["postgres", "psql"]`, etc.) and boundary-safe `matchesSkillToken` in `resumeService.js` supporting symbol tokens (`C++`, `C#`, `.NET`, `Node.js`, `CI/CD`) while preventing false substring matches (`go` in `mongodb`, `java` in `javascript`, `c`/`r` inside words).
  - Updated `MatchResults.jsx` (both active report and match history) and `ResumeBuilder.jsx` JD keyword check panel to display `"Insufficient Data"` instead of `%` when `score` is absent.
- **Route Code Splitting & Reduced-Motion WebGL (`frontend/src/App.jsx`, `frontend/src/components/HoloHero.jsx`, `frontend/src/components/ThreeSphereCanvas.jsx`):**
  - Converted heavy routes (`Home`, `Dashboard`, `Dsa`, `Admin`, `ResumeManager`, `ResumeBuilder`, `JobDescriptions`, `MatchResults`, `InterviewSetup`, `InterviewRoom`, `InterviewResult`, `InterviewHistory`, `Analytics`, `LearningRoadmap`) to `React.lazy` wrapped in `<Suspense fallback={<Loader fullscreen label="Loading page..." />}>`, keeping auth & layout components eager.
  - Lazy-loaded `ThreeSphereCanvas` inside `HoloHero.jsx` with a matching static `.hero-orb-fallback` suspense placeholder, reducing the initial main JS bundle from `1,225.83 kB` (`318.88 kB` gzip) to `384.18 kB` (`116.58 kB` gzip).
  - Updated `ThreeSphereCanvas.jsx` to respect `prefers-reduced-motion: reduce` by rendering a static frame without scheduling `requestAnimationFrame` loops while still repainting on theme/resize/preference changes.
- **Immediate Uploaded Resume File Deletion (`backend/controllers/resumeController.js`, `frontend/src/pages/Legal.jsx`, `docs/DEPLOY-CHECKLIST.md`):**
  - Verified via repo search that zero routes or pages read uploaded files back from `backend/uploads/resumes` after text extraction.
  - Updated `uploadResumeHandler` to delete `req.file.path` in a `finally` block right after DB persistence completes (and on all error paths), preserving `storage_key` for quota counting and safe delete/account wipe even when files are absent.
  - Updated `Legal.jsx` Privacy Policy draft and `docs/DEPLOY-CHECKLIST.md` to disclose immediate file deletion after text extraction.
- **Tests:** Extended `dsa-runner.test.js` (`16/16`), `quota-concurrency.test.js` (`8/8` including 2x22 concurrent Judge0 daily limit races and post-parse file removal assertions), `phase2-matching.test.js` (`6/6`), `resume-builder.test.js` (`16/16`), `security-critical.test.js` (`14/14`), and `phase8-ui-audit.test.js` (`13/13`).

---

## [Shared Gemini Key Usability Guard (`isUsableGeminiKey`) & Honesty Gate] — 2026-12-16

### Approved Scope
- Add one shared helper rejecting empty, whitespace-only, quotes-only, and `.env.example` placeholder `GEMINI_API_KEY` values while trimming surrounding whitespace and quotes before use across `backend/config/env.js`, `backend/services/aiService.js` (including `isAiConfigured` / `/api/interviews/status`), `backend/services/roadmapService.js` (plus normalized boot `env.GEMINI_API_KEY` consumed by `resumeBuilderService.js`), tests, and docs. No commit/push, no packages, and no edits to `backend/.env`.

### Added / Changed
- **`backend/config/env.js`:** Added `normalizeGeminiApiKey`, `isUsableGeminiKey`, and `getUsableGeminiKey` rejecting empty strings, whitespace-only strings, bare surrounding quotes (`""`, `''`), `"your_gemini_api_key_here"`, and all other `.env.example` placeholder strings; normalized `env.GEMINI_API_KEY` through `getUsableGeminiKey(process.env.GEMINI_API_KEY)` at startup (which also protects `resumeBuilderService.js` cleanly without modifying it).
- **`backend/services/aiService.js` & `backend/services/roadmapService.js`:** Added shared `getDefaultGeminiClient()` in `aiService.js` checking `isUsableGeminiKey(env.GEMINI_API_KEY)` dynamically and passing `normalizeGeminiApiKey(env.GEMINI_API_KEY)` to `GoogleGenerativeAI`, used across `generateInterviewQuestion`, `evaluateAnswer`, `isAiConfigured()` (for `/api/interviews/status` -> `aiConfigured` / `"Sample questions, not AI-generated"`), and reused via import inside `roadmapService.js` (`generateLearningRoadmap`).
- **Tests (`phase3-interview.test.js`, `phase5-roadmap.test.js`):** Added tests for empty, whitespace, quotes-only, quoted/unquoted `.env.example` placeholders, and valid-looking quoted/unquoted keys across `isUsableGeminiKey`, `aiService`, `getInterviewStatusHandler`, and `roadmapService`.

---

## [Browser QA Correctness & Honesty Batch: DSA Stub Cleanup, Honest Copy, Analytics Empty State, Router Nav & Privacy Formatting] — 2026-12-16

### Approved Scope
- Fix the 5 verified correctness and honesty defects found during live Chrome QA without touching Resume Builder design, existing migrations `001`–`005`, DSA JSON batch contents (`0` leaks found across all `47` JSON files), production DB, packages, or git commit/push.

### Added / Changed
- **DSA Starter Code Cleanup (`backend/migrations/006_dsa_starter_code_cleanup.sql`, `backend/scripts/verify-problems.js`, `backend/tests/problems-seed.test.js`, `backend/tests/migrations-runner.test.js`, `backend/tests/migrations-integration.test.js`):**
  - Inspected all 50 `coding_questions` rows in local PostgreSQL (`localhost:5432/ai_interview_simulator`) and all 47 problems across `backend/data/problems/problems_01..08.json`. Confirmed 0/47 JSON batch problems leaked solutions (left untouched); only the 3 problems seeded by `001_dsa_runner.sql` (`two-sum`, `valid-parentheses`, `maximum-subarray`) shipped complete JS & Python solutions instead of TODO stubs.
  - Added idempotent `006_dsa_starter_code_cleanup.sql` updating only `starter_code` (`javascript` and `python`) for those 3 slugs to clean stdin/stdout `TODO` stubs; applied locally via `npm --prefix backend run db:migrate:all`.
  - Added `assertNoLeakedSolution` in `verify-problems.js` and extended `problems-seed.test.js` (`10/10`) and `migrations-integration.test.js` (`20/20`, updated dynamically for `6` migrations `001`–`006`) to verify no starter code leaks its solution.
- **Honest Product Copy (`frontend/src/data/mockData.js`, `HoloHero.jsx`, `InterviewSimulationPreview.jsx`, `Home.jsx`, `Footer.jsx`):**
  - Removed false `"In-browser Monaco editor"` and `"progressive hinting"` claims in `mockData.js` (`DSA Coding Lab` now describes the actual JS/Python stdin/stdout editor and submission history), removed false `"vocal pacing, filler words"` / `"analyze live speech delivery"` claims in `HoloHero.jsx`, `Home.jsx`, and `Footer.jsx`, and updated `howItWorksSteps` and `InterviewSimulationPreview.jsx` to match real implemented features.
- **Analytics Neutral Empty State (`frontend/src/pages/Analytics.jsx`):**
  - Derived `hasAnyAiEvaluation` (`aiScoredSessionCount > 0`, `categories.length > 0`, or `aiEvaluatedAnswerCount > 0`) and replaced `"No critical gaps detected. Keep challenging yourself at senior and lead difficulty levels!"` / empty strengths praise with a neutral `"Complete an interview to see your analysis."` card and card states when zero AI evaluations exist (`phase4-analytics.test.js` `6/6`).
- **Router-Aware Section Navigation & Footer Links (`frontend/src/utils/scrollToSection.js`, `ScrollToTop.jsx`, `Navbar.jsx`, `Footer.jsx`, `Home.jsx`):**
  - Replaced `<a href="#...">` links in `Navbar.jsx` (`#features`, `#pricing`, `#how-it-works`, `#rubric-methodology`, `#faq`) and `Footer.jsx` (`#simulation-preview`) with `<Link to="/#...">` paired with hash-aware `ScrollToTop.jsx` + `scrollToSection.js` so homepage section links work cleanly from any route (respecting `prefers-reduced-motion` when Lenis is off).
  - Removed the dead `#testimonials` link from `Navbar.jsx`, removed the public `/admin` link from `Footer.jsx` (keeping Admin role-gated in `Sidebar.jsx`), and pointed Footer `"Rubric Analytics"` to `/analytics` (replacing `/results`).
- **Privacy Inline Code Rendering (`frontend/src/pages/Legal.jsx`):**
  - Replaced literal markdown backticks ``(`ai_usage_events`)`` with `<code>ai_usage_events</code>` (`phase8-ui-audit.test.js` `12/12`).

---

## [Phase 11.4–11.5: Frontend ESLint Zero-Warning Cleanup & Strict GitHub Actions CI] — 2026-12-15

### Approved Scope
- Resolve all remaining frontend ESLint errors (`10`) and warnings (`1`) across 8 files cleanly without `eslint-disable` comments or rule changes, preserve animations/styling/UI behavior, and harden `.github/workflows/ci.yml` with pinned Node `22`, strict lint gate, MCP check, throwaway DB migration + dry-run verification, `permissions: contents: read`, `concurrency` cancellation, and `timeout-minutes`. No new packages, no commit/push, no production DB access.

### Added / Changed
- **Theme Context Split (`frontend/src/context/themeContext.js`, `ThemeContext.jsx`, `hooks/useTheme.js`, + 13 consumer imports):** Separated `ThemeContext` object and `useTheme` hook out of `ThemeContext.jsx` so `ThemeContext.jsx` exports only the `ThemeProvider` component (`react-refresh/only-export-components`), updating component/page imports to `../hooks/useTheme`.
- **Route & Animation State Derivation (`Navbar.jsx`, `ThreeSphereCanvas.jsx`, `useTypewriter.js`):** Replaced route-change `setState` effect in `Navbar.jsx` with path-keyed derived open state (`menuOpenPath === location.pathname`); initialized WebGL detection lazily in `ThreeSphereCanvas.jsx` with microtask fallback only if renderer creation throws; moved `prefers-reduced-motion` detection in `useTypewriter.js` into lazy state + `matchMedia` change listener so `useEffect` never calls `setState` synchronously.
- **Page Load Effects & Cleanup (`JobDescriptions.jsx`, `ResumeManager.jsx`, `LearningRoadmap.jsx`, `Register.jsx`):** Defined async mount loaders inside `useEffect` (updating state only after `await` with unmount cancellation) while keeping refresh helpers intact; removed unused `Link` import and dead `setTargetDate` state in `LearningRoadmap.jsx` and initialized `showCreateModal` lazily from `?role=`; removed the overwritten duplicate `minHeight: "calc(100vh - 80px)"` property in `Register.jsx`.
- **Strict GitHub Actions CI (`.github/workflows/ci.yml`):** Removed `continue-on-error` from ESLint (now `npx eslint src --max-warnings=0`), pinned Node `"22"` (matching local `v22.17.1`) with `npm ci` + lockfile caching, added `permissions: contents: read`, `concurrency` cancellation (`cancel-in-progress: true`), `timeout-minutes: 15`, throwaway CI DB `db:migrate:all` fresh install + `--dry-run` verification step, `node mcp/test-mcp.js`, and strict `set -euo pipefail` across all 17 backend test suites using the health-checked `postgres:16` service container (no `.env` or external secrets required).

---

## [Atomic Per-User Quota Locking Under Concurrency] — 2026-12-15

### Approved Scope
- Fix the quota TOCTOU race condition across interview creation, resume upload, builder document creation, and resume import without adding migrations or packages, and prove stability with repeated 10-way concurrency tests and cross-user lock isolation against a real PostgreSQL throwaway DB. Approved files only: `quotaService.js`, `Interview.js`, `Resume.js`, `ResumeDocument.js`, `interviewController.js`, `resumeController.js`, `resumeBuilderController.js`, related tests, and `docs/*`. No commit/push and no production DB access.

### Added / Changed
- **`backend/services/quotaService.js`:** Added `withUserQuotaLock` and `createUserQuotaLockRunner`, acquiring a transaction-scoped row lock (`SELECT id FROM users WHERE id = $1 FOR UPDATE;`) on the user row via `withTransaction` before counting and inserting when backed by real database models or an injected transaction runner.
- **`backend/models/Interview.js`, `backend/models/Resume.js`, `backend/models/ResumeDocument.js`:** Added optional trailing `db = pool` parameter to `create`, `countMonthlyByUser`, `countMonthlyUploadsByUser`, `findByIdAndUser`, `countByUser`, `countMonthlyImportEvents`, and `recordUsageEvent` so count + quota check + insert share one transaction client.
- **`backend/controllers/interviewController.js`, `backend/controllers/resumeController.js`, `backend/controllers/resumeBuilderController.js`:** Wrapped count + quota assertion + insert (plus `ai_usage_events` recording for `resume_import`) inside `runWithUserLock`, while keeping slow operations (file signature checks, PDF/DOCX text extraction, Gemini `importFn`, optional resume/JD lookups, payload validation) strictly outside transactions and preserving existing error payloads, HTTP status codes, and temp-file cleanup on quota failure.
- **Tests (`quota-concurrency.test.js`, `migrations-integration.test.js`, `phase9-release-hardening.test.js`, `resume-builder.test.js`):** Added unit lock-order/no-slow-work-in-tx verification and real PostgreSQL throwaway-DB concurrency tests across `3` repeated rounds x `10` concurrent requests per endpoint (`2/10` interviews, `3/10` uploads with `7` temp files cleaned on disk, `2/10` builder docs, `2/10` doc-capped imports and `1/10` monthly import-capped bypass attempts) plus `3` rounds confirming User B is never blocked while User A holds `FOR UPDATE`.

---

## [Deployment Gap Check: Migration Runner Hardening & PostgreSQL Integration Suite] — 2026-12-15

### Approved Scope
- Implement missing Task 1 runner hardening features and Task 2 real PostgreSQL integration checks against uniquely named throwaway `nexa_test_*` databases. Approved files only: `backend/scripts/run-migrations.js`, `backend/scripts/seed-problems.js`, `backend/tests/migrations-runner.test.js`, `backend/tests/migrations-integration.test.js`, `.github/workflows/ci.yml`, and `docs/*`. No new npm packages, no git commit/push, and no production DB changes.

### Added / Changed
- **`backend/scripts/run-migrations.js`:** Added session `lock_timeout` (`15000ms` default) and `statement_timeout` (`60000ms` default) via `set_config`; acquired session `pg_advisory_lock(78451203, 1001)` on the same dedicated migration `client` and unlocked it in `finally`; added read-only `--dry-run` mode (`pending`, `verified`, `history_without_checksum` with zero DDL/DML/lock writes); added partial base-schema detection (`Partial base schema detected`); added safe adoption of existing hand-migrated databases (`checksum = NULL`, `"history recorded without checksum (not verified)"`); and switched runner logs to credential-free structured JSON lines (`timestamp`, `event`, `filename`, `duration`, `status`).
- **`backend/scripts/seed-problems.js`:** Added isolated custom-pool transaction execution when an explicit non-`.env` `databaseUrl` or `createPoolFn` is supplied so real throwaway DB seeding runs cleanly without touching `env.DATABASE_URL` or closing shared pools prematurely.
- **`backend/tests/migrations-runner.test.js`:** Updated mock client (`set_config`, `pg_advisory_lock`/`pg_advisory_unlock`, `to_regclass`, `information_schema.columns`) and added mocked unit tests (`6/6`) covering advisory lock/unlock in `finally`, timeouts, `--dry-run` read-only guarantee, partial-schema rejection, and JSON structured logs without credentials.
- **`backend/tests/migrations-integration.test.js`:** Expanded real PostgreSQL throwaway-DB suite (`20/20`) verifying `--dry-run` read-only behavior, partial base-schema rejection, concurrent dual-process advisory-lock coordination (`schema_migrations` has 5 unique rows), copied-fixture checksum mismatch detection, safe adoption of hand-applied DBs (`checksum = NULL` + unverified history message), real Postgres constraints (`idx_users_email_unique` `23505`, `interview_answers` FK `23503`, `answer_evaluations` CHECK `23514`), honest concurrency check of current read-then-insert interview quota flow (`5/6` inserted vs free limit `2`, documenting the `SELECT ... FROM users WHERE id = $1 FOR UPDATE` minimal fix), and double `seedProblems` idempotency (`50` active rows, `0` duplicates, edited titles preserved).
- **`docs/DEPLOY-CHECKLIST.md`, `docs/PROJECT-STATUS.md`, `docs/10-CHANGE-LOG.md`:** Documented `--dry-run` preview command, advisory-lock/timeout behavior, observed non-atomic quota concurrency gap, and `UNVERIFIED` production TLS certificate validation status.

---

## [Deployment Safety: Idempotent Migration Runner & GitHub Actions CI] — 2026-12-15

### Approved Scope
- Add automated schema migration runner `backend/scripts/run-migrations.js` (`"db:migrate:all"` in `backend/package.json`), mocked `pg` client test suite `backend/tests/migrations-runner.test.js`, and GitHub Actions CI workflow `.github/workflows/ci.yml`. No git commit/push, no production DB runs, no new npm packages, no edits to existing migration `.sql` files, and no UI changes.

### Added / Changed
- **`backend/scripts/run-migrations.js` & `backend/package.json` (`db:migrate:all`):** Connects via `DATABASE_URL` (printing target host and DB name without password), creates `schema_migrations(filename PRIMARY KEY, applied_at)`, applies base schema from `backend/scripts/migrate.js` only if any of the 15 base tables are missing, strips top-level `BEGIN;`/`COMMIT;` wrappers cleanly while preserving `DO $$ ... END $$;` blocks, rejects destructive SQL statements (`DROP ...`, `ALTER TABLE ... DROP`, `TRUNCATE`, `DELETE FROM`), enforces explicit `--yes` or `CONFIRM_MIGRATE=true` when `NODE_ENV=production`, and executes `backend/migrations/*.sql` in filename order (`001`–`005`) inside individual transactions while skipping already-recorded files.
- **`backend/tests/migrations-runner.test.js`:** Tests with a mocked `pg` client verifying `NODE_ENV=production` confirmation guard, credential-free target host/DB logging, base-table presence detection, filename sorting & skipping applied migrations, `ROLLBACK` + pool cleanup on failure, destructive SQL blocking, and idempotent parsing of all repo migrations `001`–`005`.
- **`.github/workflows/ci.yml`:** Triggers on `push` and `pull_request` using Node.js LTS, installs dependencies via `npm ci` in `backend/` and `frontend/`, runs every `backend/tests/*.test.js` suite from `backend/` (all 15 suites run with zero external keys, network, or PostgreSQL needed), runs frontend `npx eslint src` report-only (`continue-on-error: true` exposing pre-existing lint issues cleanly without hiding them), and builds the Vite frontend bundle.
- **`docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`:** Documented deployment runner, CI checks, and verification outputs.

---

## [Honest Evaluation Provenance & Removal of Misleading Scoring] — 2026-12-15

### Approved Scope
- Remove heuristic word-count score fabrication across mock interviews, add additive local migration `005_evaluation_provenance.sql` (`evaluation_source`, `evaluation_status` defaulting `NULL`), validate Gemini rubric outputs (all 6 dimensions + non-empty `evidence`, retry once, untrusted candidate-text framing, length caps), add ownership/rate-limited/token-quota-checked `POST /api/interviews/:id/retry-evaluations` + `GET /api/interviews/status`, label fallback sample questions (`"Sample questions, not AI-generated"`), exclude non-AI and legacy `NULL` rows from all averages and expose excluded counts, render `"Legacy, unverified"` for `NULL` rows, and add `"Practice feedback generated by AI. Not a hiring decision."`. No git commit/push, no production DB changes, no new packages.

### Added / Changed
- **Migration (`005_evaluation_provenance.sql` applied locally to `localhost:5432/ai_interview_simulator`):** Added nullable `evaluation_source` (`'ai' | 'practice_estimate'`) and `evaluation_status` (`'completed' | 'unavailable'`) on `answer_evaluations` with `CHECK` constraints (`DEFAULT NULL` so existing rows stay `NULL`).
- **AI Evaluation & Prompt Hardening (`backend/services/aiService.js`):** Removed word-count rubric fallback scoring; added `validateEvaluationPayload` (6 rubric dimensions `0–100` + non-empty `evidence`), single-retry recovery on invalid JSON/schema, `<question>`/`<candidate_answer>` tag neutralization + untrusted-data framing, input length caps, and `isAiConfigured()`. When the model is missing, times out, fails, or produces invalid output twice, returns `evaluationStatus: "unavailable"`, `evaluationSource: "practice_estimate"`, and objective `practiceMetrics` (`answered`, `wordCount`, `charCount`, `timeTakenSeconds`) only.
- **Interview Flow & Retry (`backend/models/AnswerEvaluation.js`, `backend/models/Interview.js`, `backend/services/quotaService.js`, `backend/controllers/interviewController.js`, `backend/routes/interviewRoutes.js`):** Added `GET /api/interviews/status`, `durationSeconds` capture in `submitAnswerHandler`, AI-only average filtering + `excludedCount` + `hasSampleQuestions` in `buildEvaluationsSummary` & `Interview.findByUser`, and `POST /api/interviews/:id/retry-evaluations` protected by ownership check, per-user rate limit (`5/15m`), `ai_usage_events` accounting, and `assertMonthlyTokenQuota` (`AnswerEvaluation.countMonthlyTokens`).
- **Analytics, Reports & Admin (`backend/controllers/analyticsController.js`, `backend/controllers/reportController.js`, `backend/models/Admin.js`):** Filtered `analyticsController`, `reportController`, and `Admin.getOverview` strictly to `evaluation_source = 'ai' AND evaluation_status = 'completed'`; exposed `excludedAnswerCount`/`excludedCount`, rendered objective practice metrics vs `"Legacy, unverified"` vs `"Sample questions, not AI-generated"` in HTML reports, and set report disclaimer `"Practice feedback generated by AI. Not a hiring decision."`.
- **Frontend (`interviewService.js`, `InterviewSetup.jsx`, `InterviewRoom.jsx`, `InterviewResult.jsx`, `InterviewHistory.jsx`, `Analytics.jsx`, `Dashboard.jsx`):** Added pre-session sample-mode notice via `/api/interviews/status`, per-question elapsed time tracking & sample badge in Room, honest `"—"` / `"No AI Score"` / `"Retry Evaluation"` / `Practice Metrics` / `"Legacy, unverified"` / `"Practice feedback generated by AI. Not a hiring decision."` in Result, excluded badges in History, Analytics, and Dashboard, and fixed ESLint hooks/unused issues across changed pages.
- **Tests (`phase3-interview.test.js`, `phase4-analytics.test.js`, `phase9-release-hardening.test.js`) & Docs (`docs/PROJECT-STATUS.md`, `docs/10-CHANGE-LOG.md`):** Verified unavailable status + practiceMetrics, retry-once + fallback to unavailable, prompt injection neutralization & length caps, excluded averages across controller/analytics/reports, retry endpoint ownership/rate-limit/monthly token quota, and safe rendering of legacy `NULL` rows.

### Verification
- **Local Migration `005` (`localhost:5432/ai_interview_simulator`):** Applied cleanly; `evaluation_source` & `evaluation_status` verified `DEFAULT NULL` with CHECK constraints (`2` existing rows preserved as `NULL`).
- **All 14 Backend Test Suites Passed (from BOTH `backend/` and repo root):** `admin.test.js` (4/4), `auth-recovery.test.js` (5/5), `dsa-runner.test.js` (15/15), `phase2-matching.test.js` (4/4), `phase3-interview.test.js` (12/12), `phase4-analytics.test.js` (5/5), `phase5-roadmap.test.js` (6/6), `phase6-voice.test.js` (3/3), `phase7-dsa.test.js` (3/3), `phase8-ui-audit.test.js` (8/8), `phase9-release-hardening.test.js` (10/10), `problems-seed.test.js` (4/4), `resume-builder.test.js` (15/15), `security-critical.test.js` (13/13), plus `node mcp/test-mcp.js` (`10` tools).
- **Frontend Production Build:** `npm --prefix frontend run build` passed in `1.91s` (`147` modules).
- **ESLint (Changed Files):** `0` errors, `0` warnings.
- **GitHub Push / Commit:** **NOT PERFORMED.**

---

## [Blocker Hardening Pack (Steps 1–7)] — 2026-12-15

### Approved Scope
- Approved by Lucky (7 small steps): enforce tier quotas + `users.tier` (`004_user_tier.sql` local DB only) + `ai_usage_events` in `aiService`/`roadmapService`, add per-user rate limits + shared Gemini 20s timeout fallback + Axios timeout, fix `sourceInterviewId` ownership + resume file deletion path containment, remove `req.query.token` auth fallback + harden prod `JWT_SECRET`/`CLIENT_URL`/`CLIENT_URLS`/403 CORS/`/api/health` `SELECT 1`/`SIGTERM` shutdown, fix `23505` email constraint detection + sanitized `ApiError.details` forwarding, update `Legal.jsx` Privacy Policy draft disclosures, and keep `InterviewRoom.jsx` answer drafts in `sessionStorage` until next question succeeds. No git push, no production DB changes, no new packages, and no edits to Resume Builder design, DSA problem data, or UI styling.

### Added / Changed
- **Step 1 (Quotas & Telemetry):** Added `backend/migrations/004_user_tier.sql` *(applied locally to `localhost / ai_interview_simulator`)*; added `tier` to `User.js` (`USER_COLUMNS`, constructor, `create`, `toSafeObject`) and `Admin.js` `listUsers`; added `countMonthlyByUser`, `countMonthlyUploadsByUser`, `countMonthlyImportEvents`, and `assertResumeImportQuota` (`maxMonthlyResumeImports`) across `Interview.js`, `Resume.js`, `ResumeDocument.js`, and `quotaService.js`; wired `assertInterviewQuota` + `clampQuestionsPerTier` in `interviewController.js`, `assertResumeUploadQuota` (with temp file cleanup) in `resumeController.js`, `assertResumeImportQuota` in `resumeBuilderController.js`, and `ai_usage_events` logging in `aiService.js`, `roadmapService.js`, and `learningPlanController.js`.
- **Step 2 (Rate Limits & Timeouts):** Created `backend/utils/geminiTimeout.js` (`generateContentWithTimeout`, default `20000` ms) and wrapped all 5 Gemini `generateContent` calls across `aiService.js`, `roadmapService.js`, and `resumeBuilderService.js`; added per-user `rateLimit` limiters in `interviewRoutes.js`, `learningPlanRoutes.js`, `resumeRoutes.js`, and `resumeBuilderRoutes.js`; added `timeout: 30000` in `frontend/src/services/api.js`.
- **Step 3 (Ownership & Containment):** Validated `sourceInterviewId` UUID/ownership unconditionally when present in `learningPlanController.js` (removing the silent `catch {}`); reused `removeUploadedResumeFiles` from `authController.js` (also skipping `builder:` keys) inside `resumeController.js` `deleteResumeHandler`.
- **Step 4 (Auth, Env, Health, Shutdown):** Removed `req.query.token` from `authMiddleware.js` (confirmed printable report uses `HttpOnly` cookie, no `?token=`); enforced `JWT_SECRET >= 32` chars and non-placeholder check, HTTPS `CLIENT_URL`, and origin normalization for `CLIENT_URLS` in `env.js`; updated `server.js` to return 403 `ApiError` on CORS rejection, run `SELECT 1` in `GET /api/health` (`200`/`503`), and register `SIGTERM` graceful shutdown (`createShutdownHandler`).
- **Step 5 (Errors):** Updated `errorMiddleware.js` so Postgres `23505` returns `"An account with this email already exists."` only for `idx_users_email_unique` / `users_email_key` (returning `DUPLICATE_CONFLICT` otherwise) and forwards sanitized `ApiError.details` with secret/token redaction.
- **Step 6 (Privacy Text):** Updated `frontend/src/pages/Legal.jsx` with a `"Draft — needs review"` badge and accurate disclosures for Google Gemini, RapidAPI/Judge0, Resend, and non-anonymous account-linked `ai_usage_events` telemetry until deletion.
- **Step 7 (InterviewRoom Draft Recovery):** Updated `frontend/src/pages/InterviewRoom.jsx` to persist drafts in `window.sessionStorage` keyed by `interview_draft:${id}:${position}` and clear `answerText` / stored draft only after `nextQuestionRequest` succeeds.
- **Tests & Self-Containment:** Updated `auth-recovery.test.js` and `security-critical.test.js` to run cleanly both inside `backend/` and from repo root without `.env`; added tests across `phase3-interview.test.js`, `phase5-roadmap.test.js`, `phase8-ui-audit.test.js`, `phase9-release-hardening.test.js`, `resume-builder.test.js`, and `security-critical.test.js`; updated `docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`.

---

## [Phase C — Password Reset, Non-Blocking Email Verification & Token Versioning] — 2026-12-14

### Approved Scope
- Approved by Lucky (`Phase C` of locked implementation roadmap): add `backend/migrations/003_auth_recovery.sql` (local DB only), Resend email delivery via native `fetch` (`emailService.js`), single-use SHA-256 `auth_tokens` with 30-minute reset TTL, sibling-token invalidation and per-user `token_version` session invalidation on password reset, anti-enumeration + timing-padded `/forgot-password` with per-IP & per-email `3/hr` rate limits, non-blocking email verification + dismissible workspace banner, `auth_tokens` cleanup on account deletion, tests, and docs. No new npm packages, no production DB changes, and no git push.

### Added / Changed
- `backend/migrations/003_auth_recovery.sql` *(applied locally to `localhost / ai_interview_simulator`)*: Added `email_verified`, `email_verified_at`, and `token_version` (`INT NOT NULL DEFAULT 1`) on `users`, plus hashed `auth_tokens` table with indexes.
- `backend/config/env.js` & `backend/.env.example`: Added `CLIENT_URL`, `RESEND_API_KEY`, and `EMAIL_FROM` (all reset/verify links strictly generated from `CLIENT_URL`, never request `Host` header).
- `backend/services/emailService.js`: Added native `fetch` Resend transactional sender; logs only `"[Email] email skipped (no key)"` without links/tokens outside `development` when `RESEND_API_KEY` is missing (logs link only when `NODE_ENV === "development"`).
- `backend/services/tokenService.js` & `backend/middleware/authMiddleware.js`: Embedded `tv` (`tokenVersion`) claim in JWTs and rejected stale JWTs when `tv !== user.tokenVersion` without extra DB queries (`protect` already loads the user row).
- `backend/middleware/rateLimitMiddleware.js`, `backend/models/User.js`, `backend/controllers/authController.js`, `backend/routes/authRoutes.js`: Added `keyGenerator` support, `POST /forgot-password` (`3/hr` per IP & per email, timing-padded neutral `200`), `POST /reset-password` (32-byte random SHA-256 token, 30m TTL, single use, `>= 8`-char signup password rule, invalidates sibling unused tokens, bumps `token_version`), `POST /verify-email`, `POST /resend-verification`, non-blocking signup email issue + login never blocked, and `DELETE FROM auth_tokens` in `User.deleteAccountAndData`.
- `frontend/src/services/authService.js`, `frontend/src/context/AuthContext.jsx`, `frontend/src/pages/Login.jsx`, `frontend/src/pages/ForgotPassword.jsx`, `frontend/src/pages/ResetPassword.jsx`, `frontend/src/pages/VerifyEmail.jsx`, `frontend/src/pages/Profile.jsx`, `frontend/src/App.jsx`: Added auth recovery pages, StrictMode-safe verification deduplication, `"Forgot password?"` link, Profile verified pill, and non-blocking workspace verification banner.
- `backend/tests/auth-recovery.test.js` & `backend/tests/security-critical.test.js`: Added 5 tests for email/logging security, 32-byte SHA-256/30m/single-use/sibling invalidation, `token_version` JWT invalidation, anti-enumeration + timing parity + `3/hr` rate limits + `Origin` compatibility, and non-blocking verification; verified `auth_tokens` removal in account deletion test.
- `docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`.

### Verification
- **Local Migration `003` (`localhost / ai_interview_simulator`):** Applied cleanly (`users` columns `['email_verified', 'email_verified_at', 'token_version']` and `auth_tokens` verified).
- **All 14 Backend Test Suites Passed (`backend/`):** `admin.test.js` (4/4), `auth-recovery.test.js` (5/5), `dsa-runner.test.js` (15/15), `phase2-matching.test.js` (4/4), `phase3-interview.test.js` (6/6), `phase4-analytics.test.js` (4/4), `phase5-roadmap.test.js` (4/4), `phase6-voice.test.js` (3/3), `phase7-dsa.test.js` (3/3), `phase8-ui-audit.test.js` (6/6), `phase9-release-hardening.test.js` (6/6), `problems-seed.test.js` (4/4), `resume-builder.test.js` (14/14), `security-critical.test.js` (8/8).
- **Frontend Production Build:** `npm --prefix frontend run build` passed in `605ms` (`147` modules).
- **ESLint:** `node node_modules/eslint/bin/eslint.js src/services/authService.js src/context/AuthContext.jsx src/pages/Login.jsx src/pages/ForgotPassword.jsx src/pages/ResetPassword.jsx src/pages/VerifyEmail.jsx src/pages/Profile.jsx src/App.jsx` — `0` errors, `0` warnings.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Phase B Refinement (Judge0 `wait=true` & 429/403 Messaging) + Phase E (Real Admin Panel & Pricing Sync)] — 2026-12-14

### Approved Scope
- Approved by Lucky (`Phase B` refinement + `Phase E`): reduce Judge0 RapidAPI requests via `wait=true` synchronous execution with polling fallback + clear `429`/`403` messages in `Dsa.jsx`; build privacy-safe Admin RBAC (`requireAdmin`, `/api/admin/*`, self-demotion & last-admin guards); wire real `Admin.jsx` & `Sidebar.jsx`; align `mockData.js` pricing copy (`2` free interviews, `50` DSA problems, `Coming soon` labels); delete orphaned `Interview.jsx` & `Results.jsx`. No git push, no production DB changes, no billing code touched.

### Added / Changed
- `backend/services/judge0Service.js`, `frontend/src/pages/Dsa.jsx`, `backend/tests/dsa-runner.test.js`: Switched `POST /submissions` to `wait=true` (falling back to polling only when `status.id <= 2`) while stopping after the first failing test case; mapped HTTP `429` (`JUDGE0_QUOTA_EXCEEDED`) and `401`/`403` (`JUDGE0_AUTH_FAILED`) to explicit error codes and user-facing guidance in `Dsa.jsx`.
- `backend/middleware/authMiddleware.js`, `backend/models/Admin.js`, `backend/controllers/adminController.js`, `backend/routes/adminRoutes.js`, `backend/server.js`: Added `requireAdmin` (`403 FORBIDDEN_ADMIN_ONLY`) and protected `/api/admin/overview`, `/api/admin/users`, and `/api/admin/users/:id` strictly excluding sensitive text/passwords/answers/resumes/code and blocking self-demotion + last-admin demotion atomically.
- `frontend/src/services/adminService.js`, `frontend/src/pages/Admin.jsx`, `frontend/src/components/Sidebar.jsx`: Replaced demo `mockData` reads in `Admin.jsx` with live API queries, search, pagination, and role toggles; added role-gated `Admin Panel` link in `Sidebar.jsx`.
- `frontend/src/data/mockData.js`: Aligned Free tier (`2 AI Mock Interviews / month`, `50 Curated DSA Problems`) with `quotaService.js`, marked unbuilt Pro/Team features and billing `(Coming soon)`, and removed orphaned `mockQuestions`/`mockEvaluationResult`/`adminStats`/`adminUsers`.
- Deleted unreferenced `frontend/src/pages/Interview.jsx` and `frontend/src/pages/Results.jsx`.
- `backend/tests/admin.test.js`: Added 4 tests verifying `401`/`403` RBAC, privacy-safe SQL projection, self-demotion block, last-admin protection, and unexpected-field rejection.
- `docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`.

### Verification
- **All 13 Backend Test Suites Passed (`backend/`):** `admin.test.js` (4/4), `dsa-runner.test.js` (15/15), `phase2-matching.test.js` (4/4), `phase3-interview.test.js` (6/6), `phase4-analytics.test.js` (4/4), `phase5-roadmap.test.js` (4/4), `phase6-voice.test.js` (3/3), `phase7-dsa.test.js` (3/3), `phase8-ui-audit.test.js` (6/6), `phase9-release-hardening.test.js` (6/6), `problems-seed.test.js` (4/4), `resume-builder.test.js` (14/14), `security-critical.test.js` (8/8).
- **Frontend Production Build:** `npm --prefix frontend run build` passed in `561ms` (`144` modules).
- **ESLint:** `node node_modules/eslint/bin/eslint.js src/services/adminService.js src/pages/Admin.jsx src/pages/Dsa.jsx src/components/Sidebar.jsx src/data/mockData.js` — `0` errors, `0` warnings.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Phase A — Security Baseline (Helmet + Report-Only CSP, Origin/Referer Guard, Delete Account & Legal)] — 2026-12-14

### Approved Scope
- Approved by Lucky (`Phase A` of locked implementation roadmap): install `helmet` in `backend`, implement `Origin`/`Referer` allowlist middleware, configure `helmet` security headers with report-only CSP, add protected `"Delete my account and all data"` endpoint and Profile UI (`DELETE` + current password removing all DB rows and resume disk files), clean unused state/imports in `Dashboard.jsx` & `App.jsx`, add `/privacy` + `/terms` legal pages, and extend `security-critical.test.js`. No production DB changes and no git push.

### Added
- `backend/middleware/originCheckMiddleware.js`: Validates `POST`/`PUT`/`PATCH`/`DELETE` against `CLIENT_URLS` (`Origin` or fallback `Referer`); rejects `"null"`/foreign origins (`403`); rejects cookie-authenticated calls with missing `Origin`/`Referer` outside `NODE_ENV=test` (`403`); permits safe methods, cookie-free `Bearer` calls, `NODE_ENV=test`, and webhook paths (`/api/billing/webhook`).
- `DELETE /api/auth/account` (`backend/models/User.js`, `backend/controllers/authController.js`, `backend/routes/authRoutes.js`): Protected endpoint requiring exact `"DELETE"` confirmation + current password verification, atomically deleting `ai_usage_events`, `coding_test_results`, `coding_submissions`, `learning_plan_items`, `learning_plans`, `interview_reports`, `answer_evaluations`, `interview_answers`, `interview_questions`, `interviews`, `resume_matches`, `resume_documents`, `resumes`, `job_descriptions`, and `users`, unlinking uploaded resume files under `backend/uploads/resumes/`, and clearing the auth cookie.
- `frontend/src/pages/Legal.jsx`, `/privacy`, `/terms` in `App.jsx` and clickable links in `Footer.jsx`.

### Modified
- `backend/package.json`, `backend/package-lock.json`, `backend/server.js`: Added `helmet` (`^9.0.0`) with strict security headers and report-only CSP compatible with Vite assets, Google Fonts, Three.js WebGL (`blob:`/`data:`), and printable report HTML; exported Express `app` cleanly with `require.main === module` guard.
- `frontend/src/services/authService.js`, `frontend/src/context/AuthContext.jsx`, `frontend/src/pages/Profile.jsx`: Added Danger Zone `"Delete my account and all data"` flow and refactored Profile state without `setState`-in-effect lint error.
- `frontend/src/pages/Dashboard.jsx` & `frontend/src/App.jsx`: Removed unused `inProgressCount`, `matchCount`, and `Results` imports.
- `backend/tests/security-critical.test.js`: Expanded from 5 to 8 tests covering every Origin/Referer case, Helmet headers + report-only CSP directives, and full multi-table + disk-file account deletion.
- `docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`.

### Verification
- **All 12 Backend Test Suites Passed (`backend/`):** `dsa-runner.test.js` (14/14), `phase2-matching.test.js` (4/4), `phase3-interview.test.js` (6/6), `phase4-analytics.test.js` (4/4), `phase5-roadmap.test.js` (4/4), `phase6-voice.test.js` (3/3), `phase7-dsa.test.js` (3/3), `phase8-ui-audit.test.js` (6/6), `phase9-release-hardening.test.js` (6/6), `problems-seed.test.js` (4/4), `resume-builder.test.js` (14/14), `security-critical.test.js` (8/8).
- **MCP Suite:** `node mcp/test-mcp.js` passed (`10` tools registered).
- **Frontend Production Build:** `npm --prefix frontend run build` passed in `547ms` (`143` modules).
- **ESLint:** `node node_modules/eslint/bin/eslint.js src/services/authService.js src/context/AuthContext.jsx src/pages/Profile.jsx src/pages/Dashboard.jsx src/pages/Legal.jsx src/App.jsx src/components/Footer.jsx` — `0` errors, `0` warnings.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Phase B — DSA Live Progress Tracking, Submission History & Runner Error Diagnostics] — 2026-12-14

### Approved Scope
- Approved by Lucky (`Phase B` of locked implementation roadmap): extend DSA Arena (`backend/models/Dsa.js`, `backend/services/judge0Service.js`, `backend/services/dsaService.js`, `backend/controllers/dsaController.js`, `backend/routes/dsaRoutes.js`, `frontend/src/services/dsaService.js`, `frontend/src/pages/Dsa.jsx`, `frontend/src/pages/Dashboard.jsx`, `backend/tests/dsa-runner.test.js`, `docs/PROJECT-STATUS.md`, `docs/10-CHANGE-LOG.md`). No DB migration, no package install, no `backend/.env` overwrite, no production DB changes, and no git push.

### Added
- `GET /api/dsa/progress`: Protected endpoint (`Dsa.getUserProgress`) aggregating per-user `solvedIds`, `attemptedIds`, `solvedCount`, `attemptedCount`, and `executionReady` readiness booleans without exposing secrets.
- `GET /api/dsa/problems/:id/submissions`: Protected, UUID-validated endpoint (`Dsa.listUserSubmissions`) returning up to 20 of the authenticated user's past attempts joined with `coding_test_results`.
- `Dsa.jsx` & `Dashboard.jsx`: Added `Solved`/`Attempted`/`New` status column + status filter, modal `Problem & Editor` | `Submissions` tabs, compiler/stderr detail panel, live runner readiness badge, and live `"X / 50 solved"` progress on Dashboard.

### Modified
- `backend/services/judge0Service.js`: Added bounded (`<= 400` chars) `errorDetail` from base64 `compile_output` / `stderr` on failed test cases without exposing hidden inputs or `expected_output`.
- `backend/tests/dsa-runner.test.js`: Expanded from 10 to 14 tests covering `errorDetail` truncation/safety, `getUserProgress`, `getProblemSubmissions` UUID/existence checks, and `401` auth + `req.user.id` ownership isolation.
- `docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`.

### Verification
- **All 12 Backend Test Suites Passed:** `dsa-runner.test.js` (14/14), `phase2-matching.test.js` (4/4), `phase3-interview.test.js` (6/6), `phase4-analytics.test.js` (4/4), `phase5-roadmap.test.js` (4/4), `phase6-voice.test.js` (3/3), `phase7-dsa.test.js` (3/3), `phase8-ui-audit.test.js` (6/6), `phase9-release-hardening.test.js` (6/6), `problems-seed.test.js` (4/4), `resume-builder.test.js` (14/14), `security-critical.test.js` (5/5).
- **Frontend Production Build:** `npm --prefix frontend run build` passed in `897ms` (`143` modules).
- **ESLint:** `node node_modules/eslint/bin/eslint.js src/services/dsaService.js src/pages/Dsa.jsx src/pages/Dashboard.jsx` — `0` errors on `dsaService.js` & `Dsa.jsx`; `2` pre-existing unused-var errors (`inProgressCount`, `matchCount`) in `Dashboard.jsx` deferred to Phase A.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Resume Builder — Live Design Customizer Studio] — 2026-12-14

### Approved Scope
- Approved by Lucky: add a live `"Design"` customizer to the Resume Builder (`backend/services/resumeBuilderService.js`, `frontend/src/components/resumeDesignPresets.js`, `frontend/src/components/ResumeDesignPanel.jsx`, `frontend/src/pages/ResumeBuilder.jsx`, `frontend/src/css/pages.css`, `backend/tests/resume-builder.test.js`, `docs/PROJECT-STATUS.md`, `docs/10-CHANGE-LOG.md`) with strict JSONB `data.design` validation/sanitization, zero-latency CSS variable preview updates, 7 curated typography/layout presets, `"ATS-safe mode"` lock + live contrast/readability/1-page overflow warnings, keyboard + drag-and-drop section ordering, debounced autosave, mobile bottom-sheet drawer, and exact `@media print` A4 PDF fidelity. No new migration, no new npm packages, no external font additions, no DB/auth/billing changes, and no git push.

### Added
- `frontend/src/components/resumeDesignPresets.js`: Added 7 curated single-column ATS-safe presets (`executive-editorial`, `broadsheet`, `emerald-slate`, `cobalt-brief`, `senior-ledger`, `campus-breeze`, `classic-monochrome`), system + loaded font pairs (`humanist-sans`, `editorial-serif`, `newspaper-mix`, `classic-office`, `modern-sans`, `technical-grotesk`), 8 high-contrast accent swatches, `buildPreviewDesignVars` (`--resume-*`), WCAG `contrastRatioOnWhite`, and `computeDesignWarnings` (`bodySize < 9.5pt`, contrast `< 4.5:1`, and 1-page A4 line overflow estimate).
- `frontend/src/components/ResumeDesignPanel.jsx`: Hand-designed `Design Studio` UI using existing CSS tokens (`theme.css`), tabular slider readouts, real swatch tiles + custom hex color picker (unlocked only when ATS-safe mode is OFF), segmented controls (`density`, `nameAlign`, `headingStyle`, `bulletStyle`), `"ATS-safe mode"` switch, warning chips, `"Reset to preset"` / `"Default"` actions, and accessible Up/Down + drag-and-drop section reordering.

### Modified
- `backend/services/resumeBuilderService.js`: Added strict `normalizeDesign` validator inside the 50 KB payload budget (`preset`, `#rrggbb` `accent`, `fontPair`, `bodySize` `9–11.5`, `lineHeight` `1.15–1.6`, `margin` `12–24`, `density`, `headingStyle`, `bulletStyle`, `nameAlign`, `nameSize` `22–34`, exact 6-section permutation `sectionOrder`, boolean `atsMode`, rejecting unknown keys), preserved omitted `design` on legacy documents, and updated `renderResumeToPlainText` to follow `data.design.sectionOrder`.
- `frontend/src/pages/ResumeBuilder.jsx` & `frontend/src/css/pages.css`: Added `Content | Design` workspace tabs, zero-latency preview CSS variable binding on `#resume-print-sheet.resume-preview--designed`, scoped `@media print` `@page { size: A4; margin: <margin>mm; }` injection + `print-color-adjust: exact` + `break-inside: avoid` on entries, debounced (`900ms`) autosave on saved documents, desktop two-pane studio layout (`1280px`), and fixed mobile bottom-sheet drawer (`<= 1099px` / `375px` / `768px`) preserving Light/Dark theme legibility while keeping paper white/ink.
- `backend/tests/resume-builder.test.js`: Expanded from 11 to 14 tests covering valid `data.design` normalization/roundtrip, legacy omission without `design`, rejection of unknown keys/invalid enums/out-of-range numbers/bad hex/invalid `sectionOrder`/oversized payloads, and custom `sectionOrder` in `renderResumeToPlainText`.
- `docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`.

### Verification
- **All 12 Backend Test Suites Passed:** `resume-builder.test.js` (14/14), `dsa-runner.test.js` (10/10), `phase2-matching.test.js` (4/4), `phase3-interview.test.js` (6/6), `phase4-analytics.test.js` (4/4), `phase5-roadmap.test.js` (4/4), `phase6-voice.test.js` (3/3), `phase7-dsa.test.js` (3/3), `phase8-ui-audit.test.js` (6/6), `phase9-release-hardening.test.js` (6/6), `problems-seed.test.js` (4/4), `security-critical.test.js` (5/5).
- **Frontend Production Build:** `npm --prefix frontend run build` passed in `8.12s` (`144` modules).
- **ESLint:** `node node_modules/eslint/bin/eslint.js src/pages/ResumeBuilder.jsx src/components/ResumeDesignPanel.jsx src/components/resumeDesignPresets.js` exited `0` (`0` errors, `0` warnings).
- **GitHub Push:** **NOT PERFORMED.**

---

## [Resume Builder — Professional/Fresher Templates, ATS Check & Resume Import] — 2026-12-14

### Approved Scope
- Approved by Lucky: extend the existing Resume Builder (`backend/routes/resumeBuilderRoutes.js`, `backend/controllers/resumeBuilderController.js`, `backend/services/resumeBuilderService.js`, `frontend/src/services/resumeBuilderService.js`, `frontend/src/pages/ResumeBuilder.jsx`, `frontend/src/css/pages.css`, `backend/tests/resume-builder.test.js`, `docs/PROJECT-STATUS.md`, `docs/10-CHANGE-LOG.md`) with new ATS templates (`professional` default, `fresher`), backward-compatible schema additions (`personal.headline`, `experience[].location`, `education[].institution`/`location`, grouped & flat `skills`), client-side ATS readiness checklist + optional JD keyword check endpoint, uploaded resume import endpoint/UI, fictional sample data loader, and expanded tests. No new migration, no new npm packages, no billing/auth changes, and no git push.

### Added
- `POST /api/resume-builder/import-from-resume/:resumeId`: Protected, ownership-checked endpoint parsing existing uploaded resumes deterministically first (sections, bullets, dates, contacts, skill categories) with optional strict non-fabricating Gemini JSON mapping and fallback, quota enforcement (`maxResumeBuilderDocs`), and `ai_usage_events` counter-only logging (`feature: "resume_import"`).
- `POST /api/resume-builder/:id/keyword-check`: Protected, ownership-checked deterministic endpoint reusing `resumeService.extractSkillsAndEntities` and `matchingService.calculateResumeMatch` to compare resume content against pasted job descriptions without Gemini or content logging.
- `ResumeBuilder.jsx` & `pages.css`: Added `professional` (new default) and `fresher` (Education & Projects before Experience) single-column white-paper A4 templates preserving `classic`/`modern`/`compact`, grouped & flat skills editor, `headline`/`location`/`institution` inputs, fictional `"Load sample data"` button, collapsible 11-point client ATS Check panel, JD keyword matcher UI, `"Import from my uploaded resume"` modal + review notice, and `@page { size: A4 }` print styles.

### Modified
- `backend/services/resumeBuilderService.js`, `backend/controllers/resumeBuilderController.js`, `backend/routes/resumeBuilderRoutes.js`
- `frontend/src/services/resumeBuilderService.js`, `frontend/src/pages/ResumeBuilder.jsx`, `frontend/src/css/pages.css`
- `backend/tests/resume-builder.test.js`: Expanded from 7 to 11 tests covering all 5 templates, rejection of unknown templates, grouped/flat skills, `headline`/`location`/`institution` sanitization and plain-text rendering, import ownership/quota/fallback/telemetry, and deterministic JD keyword matching.
- `docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`.

### Verification
- **All 12 Backend Test Suites Passed:** `resume-builder.test.js` (11/11), `dsa-runner.test.js` (10/10), `phase2-matching.test.js` (4/4), `phase3-interview.test.js` (6/6), `phase4-analytics.test.js` (4/4), `phase5-roadmap.test.js` (4/4), `phase6-voice.test.js` (3/3), `phase7-dsa.test.js` (3/3), `phase8-ui-audit.test.js` (6/6), `phase9-release-hardening.test.js` (6/6), `problems-seed.test.js` (4/4), `security-critical.test.js` (5/5).
- **Frontend Production Build:** `npm --prefix frontend run build` passed in `5.43s` (`142` modules).
- **ESLint:** `npx eslint src/pages/ResumeBuilder.jsx src/services/resumeBuilderService.js` passed (`0` errors, `0` warnings).
- **GitHub Push:** **NOT PERFORMED.**

---

## [Resume Builder Feature] — 2026-12-13

### Approved Scope
- Approved by Lucky: add an ATS-safe Resume Builder feature (`002_resume_builder.sql` applied locally only, `/api/resume-builder` backend CRUD/improve/save-as-resume endpoints, `/resume-builder` React UI with live preview & print CSS, quota tracking + `ai_usage_events` logging, and unit/integration tests) without touching existing upload/matching logic, billing, auth, production DB, or pushing to GitHub.

### Added
- `backend/migrations/002_resume_builder.sql`: Idempotent migration adding `resume_documents` table and `(user_id, updated_at DESC)` index (applied to local `ai_interview_simulator` DB only).
- `backend/models/ResumeDocument.js`: PostgreSQL model for `resume_documents` ownership-scoped CRUD and `ai_usage_events` counting/logging.
- `backend/services/resumeBuilderService.js`: Strict whitelist/50 KB JSON validation, sanitization, single-column plain-text renderer, Gemini `gemini-2.5-flash` bullet/summary rephrasing (strictly forbidding invented facts) with deterministic action-verb fallback.
- `backend/controllers/resumeBuilderController.js` & `backend/routes/resumeBuilderRoutes.js`: Protected endpoints (`GET/POST /`, `GET/PATCH/PUT/DELETE /:id`, `POST /:id/improve`, `POST /:id/save-as-resume`).
- `frontend/src/services/resumeBuilderService.js` & `frontend/src/pages/ResumeBuilder.jsx`: Protected `/resume-builder` page with document list, section forms, single-column `classic`/`modern`/`compact` ATS preview, per-bullet AI improve, `@media print` PDF download, and `Use for job match` integration.
- `backend/tests/resume-builder.test.js`: 7 automated tests covering validation, sanitization, ownership isolation, quota limits, deterministic fallback improve, `ai_usage_events` logging, and `save-as-resume`.

### Modified
- `backend/services/quotaService.js`: Added per-tier `maxResumeBuilderDocs` and `maxMonthlyResumeImproves` (`free`: 2 docs / 10 improves/month; `pro`: 25 / 200; `team`: Infinity / 1000).
- `backend/server.js`: Mounted `/api/resume-builder`.
- `frontend/src/App.jsx`, `frontend/src/components/Sidebar.jsx`, `frontend/src/css/pages.css`: Added `/resume-builder` route, Sidebar link, responsive editor/preview styles, and `@media print` CSS.
- `docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`.

### Verification
- **Local Migration:** Applied `backend/migrations/002_resume_builder.sql` to `localhost:5432/ai_interview_simulator`; verified `resume_documents` columns and `idx_resume_documents_user_updated`.
- **All 12 Backend Test Suites Passed:** `resume-builder.test.js` (7/7), `dsa-runner.test.js` (10/10), `phase2-matching.test.js` (4/4), `phase3-interview.test.js` (6/6), `phase4-analytics.test.js` (4/4), `phase5-roadmap.test.js` (4/4), `phase6-voice.test.js` (3/3), `phase7-dsa.test.js` (3/3), `phase8-ui-audit.test.js` (6/6), `phase9-release-hardening.test.js` (6/6), `problems-seed.test.js` (4/4), `security-critical.test.js` (5/5).
- **Frontend:** ESLint passed cleanly on new Resume Builder files (`ResumeBuilder.jsx`, `resumeBuilderService.js`, `Sidebar.jsx`) and `npm run build` verified.
- **GitHub Push:** **NOT PERFORMED.**

---

## [DSA Problem Bank Expansion — 50 Stdin/Stdout Problems] — 2026-12-13

### Approved Scope
- Approved by Lucky: expand the DSA Coding Arena problem bank to 50 stdin/stdout problems (47 new problems across 8 topic batches + 3 existing problems from `001_dsa_runner.sql`), add local verification and idempotent DB seeding scripts, update `frontend/src/pages/Dsa.jsx` with topic filtering and pagination, add non-DB seed tests, and seed the local PostgreSQL database only (no production DB access, no git push).

### Added
- `backend/data/problems/problems_01_arrays.json` through `problems_08_misc.json`: 47 new stdin/stdout problems (`javascript` and `python` starter code with `TODO`, 5–6 deterministic test cases each = 270 test cases, and Python `reference_solution` for local verification only).
- `backend/scripts/verify-problems.js`: Validates batch JSON schema, size limits (`<= 16 KB`), starter code, and executes every `reference_solution` locally against Python (`python` / `py`).
- `backend/scripts/seed-problems.js`: Validates all problem batches and inserts rows inside a single PostgreSQL transaction using `INSERT ... ON CONFLICT (slug) DO NOTHING` (omitting `reference_solution` and refusing production `NODE_ENV`).
- `backend/tests/problems-seed.test.js`: Offline test suite validating all 8 JSON batch files, slug uniqueness, schema limits, and public query column safety.

### Modified
- `backend/package.json`: Added `"seed:problems": "node scripts/seed-problems.js"`.
- `frontend/src/pages/Dsa.jsx`: Added topic filter dropdown, pagination (`20` problems per page), and updated header/modal text for the stdin/stdout runner.
- `docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`: Updated Phase 7 / DSA status and changelog.

### Verification
- **Local Migration Check:** Confirmed `backend/migrations/001_dsa_runner.sql` columns (`test_cases`, `time_limit_ms`, `memory_limit_kb`, `verdict`, `test_results`) and 3 starter rows (`two-sum`, `maximum-subarray`, `valid-parentheses`) were already present in local PostgreSQL (`localhost:5432/ai_interview_simulator`).
- **Problem Verification (`node scripts/verify-problems.js`):** 47/47 new problems and 270/270 test cases passed via `python` (`Python 3.11.9`).
- **Local DB Seed (`npm run seed:problems`):** First run inserted 47, skipped 0; second run inserted 0, skipped 47 (`50` active `coding_questions` rows verified in local DB).
- **Test Suites:**
  - `node tests/problems-seed.test.js` -> 4/4 passed.
  - `node tests/dsa-runner.test.js` -> 10 passed, 0 failed.
  - `node tests/phase7-dsa.test.js` -> 3 passed, 0 failed.
  - `node tests/security-critical.test.js` -> 5 passed, 0 failed.
  - `node mcp/test-mcp.js` -> exited 0 (`10` tools registered, health check succeeded).
- **Frontend Production Build:** `npm run build` in `frontend/` succeeded in `6.73s`.
- **GitHub Push:** **NOT PERFORMED.**

---

## [NEXA AI Transformation — Stages 1–5] — 2026-10-25
 
### Approved Scope
- Full-stack brand transformation to **NEXA AI** ("Your Next Interview, Reimagined by AI.") inspired by the user reference design.
- Implement dual design token system (Deep Obsidian Dark + Neon-Lime `#94FF00` / Futuristic Ice-White Laboratory + Emerald `#059669`).
- Implement 3D Crystalline Neural Core Hero (faceted icosahedron, orbital rings, particle cloud, and mouse parallax inertia).
- Build Interactive Simulation Terminal Preview component with multi-track tabs (Backend, DSA, Frontend, Behavioral), real-time speech waveform, code snippet editor, and rubric scorecard.
- Unify global navigation, footer telemetry badge (`● NEXA v2.5 Engine Operational`), and authentication pages (`/login`, `/register`).
- Build production-ready Model Context Protocol (MCP) server (`mcp/server.js`) with 10 developer tools over STDIO JSON-RPC 2.0.
- Strict adherence to `RULES.md` (Ponytail Mode: Plan ➔ Build ➔ Test ➔ Launch, zero fake statistics, `GitHub push: NOT PERFORMED`).
 
### Added
- `frontend/src/components/NexaLogo.jsx`: 3D isometric ribbon neural logo with SVG gradients and neon glow.
- `frontend/src/components/ThemeToggle.jsx`: Accessible sun/moon theme toggle switch with tactile micro-interactions.
- `frontend/src/context/ThemeContext.jsx` & `frontend/src/hooks/useTheme.js`: React theme engine with local storage persistence and system preference detection.
- `frontend/src/components/InterviewSimulationPreview.jsx`: Real-time interactive simulation preview terminal.
- `mcp/server.js`: Pure Node.js STDIO MCP server implementing JSON-RPC 2.0 with 10 tools.
- `mcp/package.json`: MCP metadata manifest.
- `mcp/README.md`: Integration guide for Claude Desktop, Cursor, and Antigravity.
- `mcp/test-mcp.js`: Standalone test suite for initialization, tool discovery, and health execution.
 
### Modified
- `frontend/src/styles/theme.css`: Dual-theme design tokens for dark and light modes.
- `frontend/src/css/index.css`: Typography, body styling, and selection colors.
- `frontend/src/css/layout.css`: Navbar, mobile drawer, and responsive layouts.
- `frontend/src/components/HoloHero.jsx` & `HoloHero.css`: Rebuilt hero with telemetry badges, dynamic ticker, and 3D canvas.
- `frontend/src/components/ThreeSphereCanvas.jsx`: 3D crystalline neural icosahedron core with orbital rings and particle cloud.
- `frontend/src/components/Navbar.jsx` & `Footer.jsx`: Integrated NexaLogo, ThemeToggle, and telemetry status badge.
- `frontend/src/pages/Home.jsx` & `mockData.js`: Updated feature bento, 3-step pathway, and simulation preview.
- `frontend/src/pages/Login.jsx` & `Register.jsx`: Updated logo, theme tokens, and brand copy.
- `docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`.
 
### Verification
- **Frontend Production Build:** `npm run build` executed via Vite. Built in 610ms, 139 modules transformed with 0 errors.
- **MCP Test Suite:** `node mcp/test-mcp.js` executed with exit code 0; all 10 tools registered and executed successfully.
- **Visual & Multi-Resolution QA:** Verified via browser subagent across 375px mobile, 768px tablet, 1280px desktop, and 1536px large screens.
- **Theme Roundtrip:** Dark ➔ Light ➔ Dark verified with responsive token transitions.
- **GitHub Push:** **NOT PERFORMED** (strictly local on disk per `RULES.md` Rule 2).
 
---

## [DSA Runner Integration — gated] — 2026-10-22

### Approved Scope
- Replace the DSA UI mock catalogue with PostgreSQL-backed problems and add an authenticated Judge0 submission flow, strictly disabled by default.
- Keep the separate security-review gate unapproved; do not make public Judge0 calls, install packages, run migrations, or push.

### Added / Modified
- Added backend DSA list/submit API, persistence model, validation and Judge0 adapter; execution requires both `DSA_EXECUTION_ENABLED=true` and `DSA_SECURITY_REVIEW_APPROVED=true`.
- Added additive SQL migration with test-case columns and a small curated DB catalogue. Migration was not run.
- Replaced DSA page mock data with API loading, code editing, submission status and per-case verdict display.
- Added stubbed unit coverage and DSA environment placeholders.

### Verification
- Test and build outcomes are recorded in the implementation response. Judge0 network access and database-backed curl verification were not performed.
- **GitHub Push:** **NOT PERFORMED.**

> Versioned record of approved modifications, audit findings, and project milestones. Maintained per `RULES.md` Section 6.9.

All changes must record:
- Date and version / phase
- Author / Approver
- Scope and rationale
- Files added, modified, or preserved
- Test and verification results
- Git push status (`GitHub push: NOT PERFORMED` unless approved)

---

## [Redesign] — 2026-10-20 (Full Website Redesign — Obsidian & Mint Aiby Aesthetic)

### Approved Scope
- Redesign the entire application to an ultra-premium, dark emerald/mint futuristic SaaS aesthetic based on the user-provided reference design (Aiby visual style).
- Overhaul core design system tokens (`--bg-primary: #050907`, `--bg-secondary: #0B110F`, `--bg-card: rgba(16, 24, 22, 0.82)`, `--accent-mint: #62F5A0`, `--accent-mint-soft: #9FFFC0`).
- Implement 3D Torus/Orb hero composition with readiness meter (`94%`), floating pill tags, and italicized grotesque typography.
- Unify all 20+ pages across the application: Home, Navbar, Footer, Dashboard, Login, Register, Signup, Profile, Admin, InterviewSetup, InterviewRoom, InterviewResult, InterviewHistory, LearningRoadmap, Analytics, ResumeManager, JobDescriptions, MatchResults, and DSA Arena.
- Preserve 100% of existing Express APIs, PostgreSQL database, authentication, routes, and security constraints.

### Modified
- `frontend/src/styles/theme.css`: Root design tokens overhauled with emerald/mint palette while maintaining backward-compatible aliases.
- `frontend/src/styles/global.css`: Radial ambient emerald backlights, 80px architectural grid, `.pill-tag`, `.pill-btn-primary`, and motion reduction.
- `frontend/src/css/index.css`: Root colors, touch target safety rules, and high-contrast `:focus-visible` ring (`#62F5A0`).
- `frontend/src/css/layout.css`: Frosted obsidian navigation bar, thin emerald glass borders, and mobile panel.
- `frontend/src/css/components.css`: Buttons, cards, form inputs, sidebar, metric cards, and status pills.
- `frontend/src/css/home.css`: Bento grid cards, metric spotlights, workflow timeline, and pricing cards.
- `frontend/src/css/pages.css`: Dashboard hero banners, auth containers, and responsive layouts.
- `frontend/src/components/HoloHero.jsx` & `HoloHero.css`: Rebuilt hero with 3D torus, floating tag cloud, and pill CTAs.
- `frontend/src/components/Navbar.jsx` & `Footer.jsx`: Emerald geometric ribbon logo mark, solid mint action buttons, and dark footer.
- `frontend/src/components/StatCard.jsx` & `HeroDemoModal.jsx`: Color palettes updated to emerald/mint and coral.
- `frontend/src/pages/Home.jsx`, `Register.jsx`, `Dashboard.jsx`, `Dsa.jsx`, `InterviewSetup.jsx`, `InterviewResult.jsx`, `InterviewHistory.jsx`, `LearningRoadmap.jsx`, `Analytics.jsx`, `ResumeManager.jsx`, `JobDescriptions.jsx`, `MatchResults.jsx`, `Profile.jsx`, `Admin.jsx`.
- `docs/PROJECT-STATUS.md` & `docs/10-CHANGE-LOG.md`.

### Verification
- **Frontend Production Build:** `npm run build` executed via Vite. Built in 1.27s (dist: 464.92 kB JS, 60.74 kB CSS; 124 modules transformed cleanly).
- **Phase 8 UI Audit Suite:** `node tests/phase8-ui-audit.test.js` passed (6/6 tests passing).
- **Phase 9 Release Hardening Suite:** `node tests/phase9-release-hardening.test.js` passed (6/6 tests passing).
- **Phase 7 DSA Security Gate:** `node tests/phase7-dsa.test.js` passed (3/3 tests passing, candidate code execution confirmed disabled).
- **GitHub Push:** **NOT PERFORMED** (strictly local on disk per `RULES.md` Rule 2).

---

## [Unreleased] — 2026-10-20 (Phase 0 Audit & SaaS Alignment)

### Approved Scope
- Audit documentation pack from LimeWire shared archive against repository reality.
- Integrate `RULES.md` into master prompt and README index.
- Correct project name formatting (`AI_Interview Simulator`).
- Align `06_UI_UX_Design_System_and_Responsive_Spec.md` with active Dark Futuristic Theme per `RULES.md` Section 3.
- Initialize SaaS commercial tier documentation, project status tracker, and changelog.

### Added
- `docs/08_SaaS_Pricing_Tiers_and_Quota_Limits.md`: Commercial Free vs Pro tier matrix, token quota enforcement, and Stripe/Razorpay billing architecture.
- `docs/PROJECT-STATUS.md`: Phase 0 through Phase 9 tracking table and feature completion matrix.
- `docs/10-CHANGE-LOG.md`: Initialized versioned audit changelog.

### Modified
- `docs/README_FIRST.md`: Added `RULES.md` at top of file list; indexed SaaS & tracking documents.
- `docs/07_Antigravity_Master_Prompt_and_Acceptance_Checklist.md`: Added `RULES.md` as top mandatory reading file; corrected application title.
- `docs/01_PRD_and_Product_Requirements.md`: Corrected product title formatting to `AI_Interview Simulator`.
- `docs/06_UI_UX_Design_System_and_Responsive_Spec.md`: Explicitly documented active Dark Futuristic theme (`#0b0d1a`, cyan `#00ffd0`, violet `#7b61ff`) and Lenis + GSAP smooth scroll stack.

### Preserved (Untouched)
- `docs/RULES.md`: Preserved exactly as committed by Lucky.
- All application source code in `frontend/` and `backend/`.
- All routes, components, database migrations, and configurations.

### Verification
- **Read-back Check:** All Markdown files verified with valid formatting and clean hierarchy.
- **Git Status:** Confirmed only documentation files (`docs/`) were created or edited.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Phase 2] — 2026-10-20 (Resume & Job Matching Hardening)

### Approved Scope
- Repair `pdf-parse@2.4.5` class adapter compatibility in `backend/services/resumeService.js` to prevent runtime crashes during PDF upload.
- Standardize error codes in `backend/utils/ApiError.js`, `backend/controllers/resumeController.js`, and `backend/controllers/resumeMatchController.js`.
- Add unit and integration verification script `backend/tests/phase2-matching.test.js`.
- Update `docs/PROJECT-STATUS.md` and `docs/10-CHANGE-LOG.md`.

### Added
- `backend/tests/phase2-matching.test.js`: Automated test suite for skill extraction, heuristic matching calculations, score bounds, and error codes.

### Modified
- `backend/utils/ApiError.js`: Added support for custom machine-readable error codes (`code`) and details.
- `backend/services/resumeService.js`: Replaced raw function call with `PDFParse` v2 class/function dual compatibility, safe buffer handling, and parser resource cleanup.
- `backend/controllers/resumeController.js`: Added standardized error codes (`NO_FILE_UPLOADED`, `RESUME_NOT_FOUND`).
- `backend/controllers/resumeMatchController.js`: Added standardized error codes (`MISSING_RESUME_ID`, `MISSING_JOB_ID`, `RESUME_NOT_FOUND`, `JOB_NOT_FOUND`, `MATCH_NOT_FOUND`).
- `docs/PROJECT-STATUS.md`: Marked Phase 2 as COMPLETED.

### Preserved (Untouched)
- All PostgreSQL database tables, columns, and records.
- All frontend UI components, styling, and animations.
- DSA execution remains disabled per `RULES.md`.

### Verification
- **Unit & Logic Tests:** `backend/tests/phase2-matching.test.js` verified for skill extraction, scoring [0-100], and error handling.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Phase 3] — 2026-10-20 (Mock Interview Lifecycle & Rubric Evaluation Hardening)

### Approved Scope
- Add session state transition guardrails in `backend/controllers/interviewController.js` to block answering or navigating completed/abandoned interviews.
- Standardize machine-readable error codes (`MISSING_TARGET_ROLE`, `RESUME_NOT_FOUND`, `JOB_NOT_FOUND`, `INTERVIEW_NOT_FOUND`, `MISSING_QUESTION_ID`, `EMPTY_ANSWER_ERROR`, `INTERVIEW_ALREADY_FINISHED`).
- Add unit and integration verification script `backend/tests/phase3-interview.test.js`.
- Update `docs/PROJECT-STATUS.md` and `docs/10-CHANGE-LOG.md`.

### Added
- `backend/tests/phase3-interview.test.js`: Automated test suite for question limit clamping [3, 10], deterministic catalogue fallback across technical & behavioral tracks, rubric score bounds [0, 100], and session guardrail checks.

### Modified
- `backend/controllers/interviewController.js`: Added session state validation preventing mutations on finished interviews, standardized error codes.
- `docs/PROJECT-STATUS.md`: Marked Phase 3 as COMPLETED.

### Preserved (Untouched)
- All PostgreSQL database tables, columns, and records.
- All frontend UI components (`InterviewSetup.jsx`, `InterviewRoom.jsx`, `InterviewResult.jsx`).
- DSA code execution remains disabled per `RULES.md`.

### Verification
- **Unit & Logic Tests:** `backend/tests/phase3-interview.test.js` verified for limit boundaries, multi-dimensional rubric score bounds, and session state machine rules.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Phase 4] — 2026-10-20 (History, Analytics & Assessment Reports Hardening)

### Approved Scope
- Standardize machine-readable error codes in `backend/controllers/reportController.js` (`INTERVIEW_NOT_FOUND`).
- Verify zero-division safety and fallback structure hardening in `backend/controllers/analyticsController.js`.
- Add unit and integration verification script `backend/tests/phase4-analytics.test.js`.
- Update `docs/PROJECT-STATUS.md` and `docs/10-CHANGE-LOG.md`.

### Added
- `backend/tests/phase4-analytics.test.js`: Automated test suite for report summary generation, average score computation, zero-session handling, multi-session dimension averages, and mandatory legal disclaimer verification.

### Modified
- `backend/controllers/reportController.js`: Added standardized error codes on report retrieval and HTML generation.
- `docs/PROJECT-STATUS.md`: Marked Phase 4 as COMPLETED.

### Preserved (Untouched)
- All PostgreSQL database tables, columns, and records.
- All frontend UI components (`Analytics.jsx`, `InterviewHistory.jsx`, `InterviewResult.jsx`).
- DSA code execution remains disabled per `RULES.md`.

### Verification
- **Unit & Logic Tests:** `backend/tests/phase4-analytics.test.js` verified for summary aggregation, metric arithmetic, and zero-state handling.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Phase 5] — 2026-10-20 (Personalized Learning Roadmap Hardening)

### Approved Scope
- Standardize machine-readable error codes in `backend/controllers/learningPlanController.js` (`MISSING_TARGET_ROLE`, `INVALID_MINUTES_PER_DAY`, `PLAN_NOT_FOUND`, `ITEM_NOT_FOUND`, `MISSING_TASK_DATA`).
- Verify multi-stage curriculum synthesis, completion preservation during regeneration, and progress percentage arithmetic.
- Add unit and integration verification script `backend/tests/phase5-roadmap.test.js`.
- Update `docs/PROJECT-STATUS.md` and `docs/10-CHANGE-LOG.md`.

### Added
- `backend/tests/phase5-roadmap.test.js`: Automated test suite for multi-stage curriculum generation, completed task preservation on regeneration, progress percentage calculation, and daily minute bounds [15, 480].

### Modified
- `backend/controllers/learningPlanController.js`: Added standardized error codes on roadmap creation, item updates, custom task additions, and regeneration.
- `docs/PROJECT-STATUS.md`: Marked Phase 5 as COMPLETED.

### Preserved (Untouched)
- All PostgreSQL database tables, columns, and records.
- All frontend UI components (`LearningRoadmap.jsx`, modal forms, progress circles).
- DSA code execution remains disabled per `RULES.md`.

### Verification
- **Unit & Logic Tests:** `backend/tests/phase5-roadmap.test.js` verified for stage-by-stage progression, task preservation, and minute constraints.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Phase 6] — 2026-10-20 (Voice Interview Speech Mode & Privacy Compliance)

### Approved Scope
- Integrate privacy-preserving browser WebSpeech recognition in `frontend/src/pages/InterviewRoom.jsx`.
- Implement live speech-to-text dictation into answer textarea with toggle recording controls and permission denial handling.
- Verify text mode remains 100% functional and unblocked.
- Verify privacy guarantee: zero raw audio files are uploaded or stored on backend servers.
- Add unit and integration verification script `backend/tests/phase6-voice.test.js`.
- Update `docs/PROJECT-STATUS.md` and `docs/10-CHANGE-LOG.md`.

### Added
- `backend/tests/phase6-voice.test.js`: Automated test suite for answer submission transcript payloads, text-only fallback, and zero-audio disk persistence privacy verification.

### Modified
- `frontend/src/pages/InterviewRoom.jsx`: Added WebSpeech recognition hook, listening state, toggle microphone button, real-time transcription appending, and permission error banners.
- `docs/PROJECT-STATUS.md`: Marked Phase 6 as COMPLETED.

### Preserved (Untouched)
- All PostgreSQL database tables, columns, and records.
- Text mode keyboard submission (Ctrl + Enter) remains fully functional.
- DSA code execution remains disabled per `RULES.md`.

### Verification
- **Unit & Logic Tests:** `backend/tests/phase6-voice.test.js` verified for transcript payloads, text fallback, and audio privacy rules.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Phase 7] — 2026-10-20 (DSA Problem Bank, Multi-Language Templates & Security Gating)

### Approved Scope
- Enhance `frontend/src/pages/Dsa.jsx` with problem statement preview modal, input/output examples, constraints, and multi-language starter skeletons (JavaScript / Python).
- Enforce prominent, unbypassable security notice (`🛡️ Execution Sandbox Gated`) confirming in-process candidate code execution is disabled per `RULES.md` Section 5.
- Add unit and integration verification script `backend/tests/phase7-dsa.test.js`.
- Update `docs/PROJECT-STATUS.md` and `docs/10-CHANGE-LOG.md`.

### Added
- `backend/tests/phase7-dsa.test.js`: Automated test suite asserting problem bank structure, schema consistency across difficulties, multi-language template skeletons, and host server security gate compliance.

### Modified
- `frontend/src/pages/Dsa.jsx`: Added problem details modal, example cases, constraint checklist, multi-language starter code viewer, copy-to-clipboard button, and execution gate notice.
- `docs/PROJECT-STATUS.md`: Marked Phase 7 as COMPLETED.

### Preserved (Untouched)
- All candidate code execution inside Express API process remains 100% disabled.
- All PostgreSQL database tables, columns, and records.
- All existing interview and analytics routes.

### Verification
- **Unit & Logic Tests:** `backend/tests/phase7-dsa.test.js` verified for catalogue schema, difficulty levels, template skeletons, and security guardrail assertions.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Phase 8] — 2026-10-20 (UI Polish & Responsive / Accessibility Audit)

### Approved Scope
- Audit design tokens, CSS reset, layout containers, and components across [frontend/src/css/index.css](file:///c:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/frontend/src/css/index.css) and [frontend/src/styles/global.css](file:///c:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/frontend/src/styles/global.css).
- Standardize high-contrast WCAG 2.1 AA `:focus-visible` styling with glowing cyan focus ring and outline offset.
- Ensure `@media (prefers-reduced-motion: reduce)` accessibility rules are strictly declared to disable non-essential animations.
- Enforce mobile touch target minimum height (`min-height: 44px`) across button primitives.
- Add unit and integration verification script `backend/tests/phase8-ui-audit.test.js`.
- Update `docs/PROJECT-STATUS.md` and `docs/10-CHANGE-LOG.md`.

### Added
- `backend/tests/phase8-ui-audit.test.js`: Automated test suite asserting design tokens, focus indicators, motion reduction rules, mobile breakpoints (320px–992px), touch target heights, and security gate compliance.

### Modified
- `frontend/src/css/index.css`: Added WCAG 2.1 AA `:focus-visible` styling, mobile touch target sizes (`min-height: 44px`), and `@media (prefers-reduced-motion: reduce)` rules.
- `docs/PROJECT-STATUS.md`: Marked Phase 8 as COMPLETED.

### Preserved (Untouched)
- All PostgreSQL database tables, columns, and records.
- All Express backend routes, controllers, and services.
- Lenis + GSAP + Framer Motion smooth scroll and animation stack preserved without conflicting libraries.
- Dark 3D Futuristic theme palette (`#0b0d1a`, cyan `#00ffd0`, violet `#7b61ff`, pink `#ff6ec7`) preserved.
- DSA candidate code execution remains strictly disabled.

### Verification
- **Unit & Logic Tests:** `backend/tests/phase8-ui-audit.test.js` verified for token presence, focus indicators, motion reduction, and responsive breakpoints.
- **GitHub Push:** **NOT PERFORMED.**

---

## [Phase 9] — 2026-10-20 (SaaS Release Hardening, Quota Enforcement & Verification)

### Approved Scope
- Implement centralized server-side SaaS quota management service [backend/services/quotaService.js](file:///c:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/backend/services/quotaService.js) enforcing Free vs Pro tier boundaries per [docs/08_SaaS_Pricing_Tiers_and_Quota_Limits.md](file:///c:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/docs/08_SaaS_Pricing_Tiers_and_Quota_Limits.md).
- Enforce question limit clamping (3 max for Free tier, up to 10 for Pro) and monthly session limits (2 max for Free tier).
- Standardize machine-readable error responses (`QUOTA_EXCEEDED` with HTTP 403 status and usage metadata).
- Verify complete test suite coverage across all implementation phases (`phase2` through `phase9`).
- Update [docs/PROJECT-STATUS.md](file:///c:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/docs/PROJECT-STATUS.md) and [docs/10-CHANGE-LOG.md](file:///c:/Users/HP/OneDrive/Desktop/AI_Interview%20Simulator/docs/10-CHANGE-LOG.md).

### Added
- `backend/services/quotaService.js`: Tier definition dictionary (`TIERS`, `TIER_LIMITS`), interview quota validator, question count clamper, and resume upload quota validator.
- `backend/tests/phase9-release-hardening.test.js`: Automated test suite asserting Free vs Pro tier limits, quota boundary violations, question clamping, test suite inventory, and security gate compliance.

### Modified
- `docs/PROJECT-STATUS.md`: Marked Phase 9 as COMPLETED and updated Feature Completion Matrix.

### Preserved (Untouched)
- All PostgreSQL database tables, columns, and records.
- All Express backend routes, controllers, and services.
- All existing authentication and interview lifecycle flows.
- Frontend UI components, styling, and Lenis/GSAP setup.
- Candidate code execution inside Express process remains 100% disabled per `RULES.md` Section 5.

### Verification
- **Unit & Logic Tests:** `backend/tests/phase9-release-hardening.test.js` verified for tier limits, clamping, 403 error formats, test suite inventory, and security gates.
- **GitHub Push:** **NOT PERFORMED.**


