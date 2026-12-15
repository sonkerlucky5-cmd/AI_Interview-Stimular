# AI_INTELLIGENCE_GAP_ANALYSIS — Real AI Interview Engine

> **Objective:** Transform NEXA AI's working-but-shallow Gemini interview loop (`aiService.js` + `interviewController.js`) into an adaptive, resume/JD-grounded, STAR- and rubric-specialized interviewer with strict technical correctness provenance and zero fabricated scoring.

---

## 1. Current Implementation Audit (15-Field Baseline)

- **Current implementation status:** `REAL BUT UNVERIFIED` (live Gemini call) / `PARTIALLY IMPLEMENTED` (intelligence depth). Honest fallback provenance (`005_evaluation_provenance.sql`) is `REAL AND LIVE VERIFIED`.
- **Exact source file and line number:** `backend/services/aiService.js:144-256` (`generateInterviewQuestion`), `172-177` (truncation slices), `289-348` (`validateEvaluationPayload`), `354-556` (`evaluateAnswer`), `backend/controllers/interviewController.js:1-661`, `backend/controllers/reportController.js:1-250`, `backend/models/Interview.js:154-185`, `backend/models/InterviewQuestion.js:1-52`, `backend/models/AnswerEvaluation.js:1-95`, `backend/utils/geminiTimeout.js:1-38`, `backend/migrations/005_evaluation_provenance.sql:1-27`, `frontend/src/pages/InterviewSetup.jsx:189`, `InterviewRoom.jsx:270-271`, `InterviewResult.jsx:88-105, 798-1012`.
- **Frontend route:** `/interviews/new`, `/interviews/:id`, `/interviews/:id/result`.
- **Backend API:** `POST /api/interviews`, `POST /api/interviews/:id/next-question`, `POST /api/interviews/:id/answers`, `POST /api/interviews/:id/retry-evaluations`, `POST /api/interviews/:id/complete`, `GET/POST /api/interviews/:id/report`.
- **Database tables:** `interviews`, `interview_questions`, `interview_answers`, `answer_evaluations`, `interview_reports`, `ai_usage_events`.
- **External provider:** Google Gemini (`@google/generative-ai ^0.24.1`, `gemini-2.5-flash`, `20s` timeout via `geminiTimeout.js`).
- **Actual runtime evidence:** `phase3-interview.test.js` (`12/12 passed`), `phase4-analytics.test.js` (`5/5 passed`), `quota-concurrency.test.js` (`7/7 passed`). Live Gemini API inference latency/quality unverified without paid test call (`hasGeminiKey: true`).
- **Demo or mock dependencies:** Question-bank fallback cleanly displays `"Sample questions, not AI-generated"`. Unavailable AI returns `evaluation_status: "unavailable"`, `practiceMetrics` only — zero synthetic rubric numbers.
- **Missing functionality (Exact Gaps Verified in `aiService.js`):**
  1. **Severe Context Truncation (`aiService.js:172-177`):**
     - `resumeText` sliced to `1000` chars (`L172`) — strips projects, work bullets, and architecture claims beyond page 1 top.
     - `jobDescription` sliced to `800` chars (`L173`) — cuts off core technical requirements.
     - `previousAnswers` sliced to `150` chars each (`L177`) — removes nearly the entire technical argument the candidate just made, making real cross-questioning impossible!
  2. **Evaluation Context Blindness (`aiService.js:354-556`):** `evaluateAnswer()` receives **neither** `resumeText`, **nor** `jobDescription`, **nor** `interviewType`, **nor** `difficulty` expectations!
  3. **One-Size-Fits-All Prompt & Rubric (`aiService.js` + `AnswerEvaluation.js:11`):** Every question (`technical`, `behavioral`, `hr`, `mixed`, `system design`) uses `standard_rubric_v1` with the same 6 fixed rubric keys, with no dedicated **STAR** evaluation (`Situation`, `Task`, `Action`, `Result`) or **question-specific rubric** (expected key concepts per question).
  4. **Zero Dynamic Follow-Ups / Cross-Questioning:** Questions advance sequentially `1 -> N` regardless of whether a candidate contradicted their resume, gave a 1-sentence answer, or showed a misconception.
  5. **Static Session Difficulty:** `interviews.difficulty` stays flat for the whole round (`easy`/`intermediate`/`hard`) instead of adapting up on mastery (`>=85`) or scaffolding down on struggle (`<55`).
  6. **Incomplete Multi-Turn Synthesis in Final Reports (`reportController.js`):** Final report averages dimension scores and aggregates strengths/improvements without cross-checking candidate contradictions or career-level trajectory evidence across turns.
  7. **Prompt Timeout Resource Leak (`backend/utils/geminiTimeout.js:7-33`):** `Promise.race` rejects on 20s timeout without passing an `AbortSignal`, letting stalled sockets finish in the background.

---

## 2. Target Intelligence Architecture (`Phase 2 / AI Upgrade`)

### A. Structured Pre-Session Grounding (`session_context` JSONB on `interviews`)
Instead of slicing raw `1000`/`800` chars per turn:
1. On `POST /api/interviews`, extract or reuse a concise **Interview Context Brief (`<= 1,800 tokens`)**:
   - Candidate target role, experience years, top skills, key claims/metrics from `resumes.extracted_data` (or linked `ResumeDocument`).
   - JD role title, `required_skills[]`, `preferred_skills[]`, core responsibilities.
   - Generate a **Session Interview Blueprint** (plan of `N` core competency slots matched to `question_limit` + `interview_type`), stored in `interviews.config` / new `session_context` JSONB column so every subsequent `generateNextQuestion` and `evaluateAnswer` operates inside one coherent interview arc without sending raw 10 KB texts every call.

### B. Question-Type & Question-Specific Rubrics (`evaluation_rubrics`)
When `generateInterviewQuestion` creates a question (store in `interview_questions.metadata`!):
```json
{
  "source": "ai",
  "rubricType": "technical_deep_dive | behavioral_star | system_design",
  "expectedConcepts": ["idempotency key", "PostgreSQL row lock", "deadlock retry"],
  "redFlags": ["mutating financial state without transaction"],
  "probeTriggers": ["mentions Redis without eviction/persistence tradeoff"],
  "difficultyLevel": 3,
  "followupOfQuestionId": null,
  "isFollowUp": false
}
```
- **Behavioral (`behavioral_star_v2`) Evaluator Rubric:**
  - `situationTask`: clarity of problem/stakes
  - `actionOwnership`: candidate's specific personal engineering actions ("I" vs vague "we")
  - `quantifiedResult`: measurable outcome/trade-offs/postmortem reflection
  - Keeps compatibility with `overall` score & `evidence[]` quotes, while exposing domain-appropriate criteria in UI alongside technical dimensions!
- **Technical / System Design (`technical_v2` / `system_design_v2`) Evaluator Rubric:**
  - Compares `<candidate_answer>` explicitly against `expectedConcepts`, `redFlags`, JD level expectations, and `resume` claim consistency.
  - Requires `evidence[]` citing **exact verbatim substrings** from the candidate's answer OR explicitly recording `"Missing expected concept: <X>"`.

### C. Dynamic Follow-Up & Cross-Questioning State Machine
Trigger an automatic **Dynamic Follow-Up** (capped at max `1` follow-up per core slot to preserve `question_limit` budgets and quota fairness) when ANY of these conditions hold after `submitAnswerHandler`:
1. `overall < 68` or `completeness < 60` while candidate attempted a substantive answer (`wordCount >= 12`) -> probe the missing mechanism or edge case.
2. Answer contradicts or omits depth on a specific technology claimed in `resumes.parsed_text` (e.g., resume claims `"Kafka"` or `"PostgreSQL locking"` and answer uses shallow buzzwords) -> ask *"You mentioned using X in your resume; walk through how X handled..."*.
3. Answer triggers a `probeTriggers` flag -> ask targeted trade-off cross-question.
4. Set `interview_questions.metadata.followupOfQuestionId = parentQuestion.id`, render `"Follow-up Probe"` pill cleanly in `InterviewRoom.jsx`, and pass full un-truncated (`up to 2,000` chars) prior turn `(question + answer + evaluation.improvements + evaluation.scores)` into the prompt.

### D. Adaptive Difficulty Escalator (1–5 Scale)
Track `rollingScore` (AI-verified evaluations only — never `unavailable`!):
- Start `level` from setup difficulty (`easy -> 2`, `intermediate -> 3`, `hard -> 4`).
- If last 2 consecutive AI scores `>= 82`: `level = min(5, level + 1)` (escalate to edge-case scale, failure modes, distributed consistency, or organizational conflict depth).
- If last 2 consecutive AI scores `< 58`: `level = max(1, level - 1)` (scaffold toward fundamentals cleanly to keep practice constructive).
- Persist per-question `difficulty` (already exists on `interview_questions`!) and surface progression in `InterviewResult.jsx`.

### E. Evaluation Provenance & Honest Failure Contract (Non-Negotiable Invariant)
Preserve and strengthen `005_evaluation_provenance.sql`:
- **Never fabricate** scores or partial estimates when Gemini times out, rate-limits, returns invalid JSON/missing `evidence`, or lacks `GEMINI_API_KEY`.
- Add `prompt_version` and `raw_validation_error` (diagnostic enum only, no candidate text) to evaluation metadata so production quality regression is measurable.
- Upgrade `backend/utils/geminiTimeout.js` / Gemini client to pass `AbortController` `signal` (`timeoutMs = 20000`) and expose an `eval_unavailable_rate` telemetry metric cleanly without logging PII.

### F. Evidence-Based Final Report Synthesis (`reportController.js`)
- On `completeInterviewHandler` / `POST /api/interviews/:id/report`:
  - Only score sessions from verified `evaluation_source = 'ai' AND evaluation_status = 'completed'` rows.
  - Synthesize **cross-turn evidence patterns** (e.g., `"Strong system decomposition on Q1 & Q3, consistent gap on database concurrency edge cases across Q2 & Q4"`), citing exact Q-numbers.
  - Keep mandatory disclaimer: `"Practice feedback generated by AI. Not a hiring decision."`

---

## 3. Proposed Schema, Cost, Effort & Acceptance Criteria

- **Proposed Database Additions (`006_ai_intelligence.sql`):**
  - `interviews.session_context JSONB NOT NULL DEFAULT '{}'::jsonb` (distilled resume/JD brief + current difficulty state)
  - `interview_questions.parent_question_id UUID NULL REFERENCES interview_questions(id) ON DELETE SET NULL`
  - `answer_evaluations.rubric_details JSONB NOT NULL DEFAULT '{}'::jsonb` (`expectedConceptHits`, `missedConcepts`, `starBreakdown`, `verdictConfidence`)
- **Security Implications:** Candidate resume/JD/answer strings injected into Gemini prompts MUST keep `<untrusted_data>` tag escaping + strict max token caps (`<= 3,000` chars per answer, `<= 8,000` chars session brief). Enforce user monthly token budget (`quotaService.assertMonthlyTokenQuota`) BEFORE calling Gemini on `create`, `next-question`, and `submitAnswer` (currently only checked on `retry-evaluations`!).
- **Estimated Cost:** Structured `session_context` caching actually **lowers** waste vs re-sending large raw texts; extra follow-up + synthesis call puts a full intelligent 5–6 question session around `~8k–14k` tokens (`~$0.003–$0.009` on Gemini 2.5 Flash).
- **Development Effort:** `M–L` (`5–8 engineering days` across prompt engineering, schema validation, adaptive state machine, UI follow-up/STAR cards, and mocked Gemini regression tests).
- **Acceptance Criteria:**
  1. Behavioral sessions grade explicit `STAR` fields and surface them in `InterviewResult.jsx`.
  2. Weak/incomplete answers trigger a targeted `parent_question_id` follow-up referencing the previous `2,000`-char answer text.
  3. Rolling high/low scores dynamically adjust `interview_questions.difficulty` across turns.
  4. Prompt-injection test payloads inside answers/resumes cannot alter output schema or mint fake `100` scores.
  5. Timeout/malformed Gemini outputs continue saving `evaluation_status = 'unavailable'` with zero fake rubric scores.
- **Priority:** `P0`.
