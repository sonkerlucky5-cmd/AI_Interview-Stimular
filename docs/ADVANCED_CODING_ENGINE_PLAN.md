# ADVANCED_CODING_ENGINE_PLAN — Judge0 Live Execution, Hidden Tests & Assessment Expansion

> **Objective:** Preserve all 50 active stdin/stdout DSA problems (`001_dsa_runner.sql` + `backend/data/problems/problems_01..08.json`) and security isolation gates, activate live sandboxed execution safely, fix the false Monaco claim in `mockData.js:38`, introduce sample vs. hidden tests, and design commercial coding assessments (multi-language, AI Socratic hints, complexity estimator, SQL playground, System Design canvas, and contests).

---

## 1. Current Implementation Audit (15-Field Baseline)

- **Current implementation status:** `REAL AND LIVE VERIFIED` (50 DB-backed problems, per-user solved/attempted progress, submission history); `CONFIGURATION REQUIRED` (live Judge0 execution disabled by `DSA_EXECUTION_ENABLED=false` & missing `JUDGE0_API_*`); `BROKEN` copy (`mockData.js:38` advertises `"Monaco editor"` while `Dsa.jsx:388` renders plain `<textarea>`).
- **Exact source file and line number:** `backend/migrations/001_dsa_runner.sql:1-49`, `backend/data/problems/problems_01..08.json` (47 problems), `backend/scripts/seed-problems.js`, `backend/services/judge0Service.js:4` (`javascript: 63`, `python: 71`), `backend/services/dsaService.js:1-92`, `backend/models/Dsa.js:1-88`, `backend/controllers/dsaController.js:1-58`, `backend/routes/dsaRoutes.js:1-18`, `frontend/src/pages/Dsa.jsx:388`, `frontend/src/data/mockData.js:38`, `mcp/server.js:374-388` (`MOCK` hardcoded `"Accepted"` / `42ms`).
- **Frontend route:** `/dsa`, `/#pricing`.
- **Backend API:** `GET /api/dsa/problems`, `GET /api/dsa/progress`, `GET /api/dsa/problems/:id/submissions`, `POST /api/dsa/submit`.
- **Database tables:** `coding_questions`, `coding_submissions`, `coding_test_results`.
- **External provider:** Judge0 CE via RapidAPI (`judge0Service.js`, currently unset in `.env`).
- **Actual runtime evidence:** `dsa-runner.test.js` (`15/15 passed`), `problems-seed.test.js` (`8/8 passed`), `phase7-dsa.test.js` (`3/3 passed`), `migrations-integration.test.js` (seeded 50 active problems cleanly on real Postgres), `quota-concurrency.test.js`. Verified `.env` flags: `dsaExecutionEnabled: false`, `dsaSecurityReviewApproved: false`, `hasJudge0Url: false`, `hasJudge0Key: false`.
- **Demo or mock dependencies:** None inside Express routes; however `mockData.js:38` misrepresents `<textarea>` as Monaco, and `mcp/server.js:374-388` mocks execution results.
- **Missing functionality:**
  1. Live Judge0 credentials + per-user daily Judge0 submission rate/quota guard (prevent RapidAPI billing spike from one user).
  2. Separation between **Run Sample Tests** (`examples`) and **Submit Hidden Tests** (`hidden_test_cases` withheld cleanly from client).
  3. Real `@monaco-editor/react` IDE experience (or honest copy update until approved).
  4. C++17, Java 17, Go, and TypeScript starter templates & stdin/stdout wrappers.
  5. AI Socratic progressive hints (Tier 1 intuition -> Tier 2 edge cases -> Tier 3 complexity check without giving full spoiler solution).
  6. Time/space complexity estimate feedback (`static AST heuristic + AI review`).
  7. SQL Playground, System Design visual workspace, timed Contests, and DSA Topic Mastery Analytics.

---

## 2. Step-by-Step Real Coding Engine Architecture

### Phase A: Preserve 50 Problems + Safe Judge0 Activation & Sample/Hidden Split (`P0`)
1. **Immediate Copy Fix:** Update `frontend/src/data/mockData.js:38` until Monaco is installed (e.g. `"In-browser JavaScript & Python coding arena with 50 problems..."` -> avoids false advertising).
2. **Sample vs. Hidden Case Split (`006_dsa_advanced.sql`):**
   - Preserve existing `coding_questions.examples` (`1–2` visible test cases) and `test_cases` (`5–8` deterministic cases). Add `run_mode` (`'sample' | 'submit'`) on `POST /api/dsa/submit` (or new `POST /api/dsa/run`):
     - `run` mode executes `examples` only and returns full `stdin` / `expected` / `actual` diff so candidates can debug typos rapidly.
     - `submit` mode executes `test_cases` against Judge0 (`wait=true` fail-fast, hiding exact hidden input/expected stdout cleanly on case failure beyond `Passed X / Y tests` + truncated `stderr`).
3. **Abuse & RapidAPI Cost Guard:**
   - Add per-user `dsaSubmitLimiter` (`15 / 15min`) + per-tier daily execution quota (`maxDailyCodeRuns`: Free `20/day`, Pro `200/day`, Team `500/day`) checked inside `dsaController.js` before hitting Judge0!
   - Enforce bounded polling/connection timeout (`15s`), retry-0 on 4xx/403, clear UI error messages on `429` RapidAPI throttle (`judge0Service.js`).

### Phase B: IDE Upgrade (Monaco) & Multi-Language Expansion (`P1`)
1. **Monaco Integration (Requires explicit package approval for `@monaco-editor/react`):**
   - Lazy-load Monaco via `React.lazy` on `/dsa` ONLY so the Landing page bundle doesn't bloat beyond `vite`'s 500 kB warning (`dist/assets/index-Ad_MK_3f.js` is already `1,223 kB`!).
   - Provide dark Obsidian (`#030806`) & light Ice-White (`#F7FAF8`) Monaco themes matched to `ThemeContext`.
2. **Multi-Language Stdin/Stdout Registry:**
   - Extend `LANGUAGE_IDS` in `judge0Service.js:4` (`javascript: 63`, `python: 71`, `cpp: 54`, `java: 62`, `go: 95`, `typescript: 74`).
   - Add automated verification harness (`verify-problems.js` extension) to verify starter templates for new languages cleanly before enabling them per question (`coding_questions.starter_code` JSONB already supports flexible keys!).

### Phase C: AI Hints, Complexity Estimator & Skill Analytics (`P1–P2`)
1. **Socratic AI Hint Endpoint (`POST /api/dsa/problems/:id/hint`):**
   - Takes current `code` (truncated `<= 8 KB`), `language`, and requested `hintLevel` (`1 | 2 | 3`).
   - Prompt strictly enforces *"Guide step-by-step from the candidate's current logic without outputting complete runnable solution code."*
   - Counts toward `ai_usage_events` (`feature='dsa_hint'`) and respects user `monthlyTokenQuota` + `10/15min` limiter.
2. **Complexity Analyzer (`analyzeComplexity`):**
   - Lightweight static pattern summary + optional Gemini audit estimating `timeComplexity` (e.g., `O(n log n)`) and `spaceComplexity` (`O(n)`), explicitly labeled `"Heuristic / AI estimate (not a formal asymptotic proof)"`.
3. **DSA Skill Analytics (`GET /api/dsa/analytics`):**
   - Compute real topic-by-topic acceptance rates (`Arrays`, `DP`, `Graphs`, `Trees`, `Binary Search`, `Two Pointers`, `Stack`) from `coding_submissions` JOIN `coding_questions`, feeding weak topics directly into `LearningRoadmap` (`/roadmap?gaps=...`)!

### Phase D: SQL Playground, System Design & Contests (`P2–P3`)
1. **SQL Playground (`/dsa?track=sql`):**
   - Browser-side **in-memory SQLite WASM** (`sql.js`) for Free/Pro read-only query drills against deterministic seed datasets (employee salaries, order funnels, window functions) -> **zero** server DB injection surface and `$0` compute cost! Compare query result rows deterministically on server/client.
2. **System Design Workspace (`/system-design`):**
   - Structured architecture diagram editor (components JSON graph: Load Balancer, Cache, Sharded SQL, Queue, CDN + capacity estimation form) evaluated against Gemini System Design rubric (`SPoF`, bottleneck math, consistency trade-offs).
3. **Timed Contests (`/contests`):**
   - Weekly 90-minute 3-problem virtual contest mode (`coding_contests`, `contest_entries`), lock-in score by finish time + penalty minutes, strict ownership & anti-spam guards.

---

## 3. Security Implications, Cost, Effort & Acceptance Criteria

- **Security Implications:**
  - **Zero In-Process Execution:** All candidate code stays strictly inside external isolated Judge0 containers (no `vm`, `isolated-vm`, or `child_process` inside Node API!).
  - **Hidden Test Leakage Prevention:** Maintain `Dsa.listProblems()` projection without `test_cases`; ensure Judge0 error outputs continue capping at `400` chars and never echo hidden `expected_output` back to client.
  - **SQL Sandbox Isolation:** Keep initial SQL track strictly in ephemeral client SQLite WASM (or ephemeral per-query Postgres read-only transaction rolled back immediately if server-side PostgreSQL dialect testing is later offered).
- **Estimated Cost:**
  - RapidAPI Judge0 CE: `$0` dev sandbox (50 req/day) -> `$10–$30/mo` Pro tier for initial launch; migrate to self-hosted `$25/mo` dedicated Docker worker node (cgroups + nsjail) once monthly Judge0 spend exceeds `$40/mo`.
  - Gemini hints (`gemini-2.5-flash`): `~$0.0008` per hint (`monthlyTokenQuota`-capped).
- **Development Effort:**
  - Phase A (Live Judge0 activation + quota guard + Sample/Hidden split + `mockData.js` honesty): `S` (`2 days`).
  - Phase B (Lazy Monaco + C++/Java/Go starters): `M` (`4–5 days`).
  - Phase C (AI Socratic hints + complexity + DSA topic analytics): `M` (`4 days`).
  - Phase D (SQLite WASM SQL track + System Design canvas + Contests): `L` (`12–15 days`).
- **Acceptance Criteria:**
  1. All 50 existing DSA problems and `problems-seed.test.js` pass untouched.
  2. Running `"Two Sum"` in `/dsa` against live Judge0 returns real `Accepted` / `Wrong Answer` / `Time Limit Exceeded` without exposing hidden tests.
  3. Free users exceeding `20` executions/day are cleanly blocked with `429`/`403` before invoking RapidAPI.
  4. `mockData.js` matches exact shipped editor capabilities at every release stage.
- **Priority:** Phase A `P0` / Phase B–C `P1–P2` / Phase D `P3`.
