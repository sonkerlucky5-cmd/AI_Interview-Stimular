# ATS_INTELLIGENCE_PLAN — Structured Extraction, Semantic Matching & Resume Versioning

> **Objective:** Upgrade NEXA AI's ATS & Resume Matching engine from a 75-keyword substring heuristic (`heuristic_v1`, default `75` score on sparse JDs) into an explainable, synonym-aware, `pgvector`-indexed, experience-calibrated matching and versioning platform — while enforcing ephemeral-safe cloud storage and strictly forbidding fake "hiring probability" claims.

---

## 1. Current Implementation Audit (15-Field Baseline)

- **Current implementation status:** `REAL AND LIVE VERIFIED` (Upload pipeline, magic-byte validation, transactional upload quotas, Resume Builder CRUD & Design Studio); `PARTIALLY IMPLEMENTED / HARDCODED` (Skill matching heuristics & ephemeral disk storage); `MISSING` (Embeddings/`pgvector`, YOE/Required-vs-Preferred classification, Builder version history).
- **Exact source file and line number:** `backend/services/resumeService.js:7-33` (`KNOWN_SKILLS` ~75 tech terms), `96` (regex matching), `backend/services/matchingService.js:43` (default `75` score when JD has no matched skills), `89` (`scoringVersion: "heuristic_v1"`), `99` (`disclaimer`), `backend/controllers/resumeController.js:25-95`, `backend/middleware/uploadMiddleware.js:1-89` (local `backend/uploads/resumes`), `backend/models/Resume.js:1-90`, `backend/models/ResumeMatch.js:1-70`, `backend/models/ResumeDocument.js:1-100`, `backend/migrations/002_resume_builder.sql:1-17`, `backend/services/resumeBuilderService.js:704-759, 1163-1228`, `frontend/src/pages/ResumeManager.jsx:1-95`, `frontend/src/pages/ResumeBuilder.jsx:320-495` (`computeAtsEvaluation`).
- **Frontend route:** `/resumes`, `/jobs`, `/matches`, `/resume-builder`.
- **Backend API:** `POST / GET / DELETE /api/resumes`, `/api/job-descriptions/*`, `/api/resume-matches/*`, `/api/resume-builder/*` (`improve`, `import-from-resume`, `keyword-check`, `save-as-resume`).
- **Database tables:** `resumes`, `resume_documents`, `job_descriptions`, `resume_matches`, `ai_usage_events`.
- **External provider:** Local `pdf-parse` + `mammoth` (matching uses **zero** AI/embeddings; Resume Builder uses optional Gemini Flash with deterministic fallback).
- **Actual runtime evidence:** `phase2-matching.test.js` (`4/4 passed`), `resume-builder.test.js` (`16/16 passed`), `quota-concurrency.test.js` (`7/7 passed`: upload + builder + import row locks), `security-critical.test.js` (safe file cleanup containment).
- **Demo or mock dependencies:** Heuristic matching (`matchingService.js:43,89`) defaults sparse/generic JDs to `75` without semantic understanding or skill aliases (`React.js` vs `React` vs `ReactJS`).
- **Missing functionality:**
  1. Canonical skill ontology & synonym normalization (~500+ engineering/cloud/data/AI skills).
  2. Structured extraction of Years of Experience (YOE), seniority titles, timeline gaps, education level, and section headers on uploaded PDF/DOCX (`structured_profile` JSONB).
  3. Job Description segmentation separating **Required (Must-Have)** vs **Preferred (Nice-to-Have)** skills + min YOE.
  4. Semantic vector similarity using PostgreSQL `pgvector` embeddings (Gemini `text-embedding-004` + deterministic BM25/TF-IDF fallback).
  5. Explainable score breakdown with **exact evidence snippets** and actionable missing-keyword recommendations.
  6. Builder **Version History** snapshots (`resume_document_versions`) and contextual JD-gap bullet suggestions inside `/resume-builder`.
  7. Ephemeral-safe object storage (`Cloudflare R2` / `AWS S3`) replacing local `backend/uploads/resumes` disk persistence (`DEPLOY-CHECKLIST.md:82-83`).
  8. Formatting parseability checks for uploaded raw PDFs (detecting multi-column/image-only/low-extractable-text PDFs instead of silently storing sparse text).

---

## 2. Architecture & Scoring Design

### A. Canonical Skill Ontology & Structured Extraction Pipeline
1. **Skill Normalization Engine (`backend/services/skillTaxonomy.js`):**
   - Replace bare 75-word `KNOWN_SKILLS` with a curated canonical dictionary mapping aliases (`k8s` -> `Kubernetes`, `postgres` / `pg` -> `PostgreSQL`, `reactjs` / `react.js` -> `React`, `nextjs` -> `Next.js`, `ts` -> `TypeScript`, `aws ec2/s3/lambda` -> `AWS` + specific sub-skills).
2. **Structured Resume & JD Extractor:**
   - **Stage 1 (Deterministic Regex/Heuristic):** Compute layout hygiene (extracted chars per page to flag scanned/image PDFs, multi-column text interleaving warning), email/phone/URLs, date ranges, calculated `estimatedYearsExperience` (merging overlapping work intervals so concurrent roles aren't double-counted!).
   - **Stage 2 (Optional Gemini Structured JSON + Fallback):** When `GEMINI_API_KEY` is configured and within monthly token quota, parse resume & JD into strict whitelisted JSON:
     - Resume: `{ roleTitles[], estimatedYears, seniorityLevel, skills[{ canonical, evidenceQuote }], education[], formattingRisks[] }`
     - JD: `{ requiredSkills[], preferredSkills[], minYearsExperience, responsibilities[] }`
   - If Gemini is absent or times out (`20s`), seamlessly fall back to Stage 1 deterministic parser (`extraction_source = 'deterministic_v2'`).

### B. Hybrid Semantic + Keyword Matching (`matching_v2`) + `pgvector`
Enable `CREATE EXTENSION IF NOT EXISTS vector;` in future migration (`006_ats_pgvector.sql`):
- Store `embedding vector(768)` on `resumes` and `job_descriptions` (computed via Gemini `text-embedding-004` on upload/create, queued or async-with-fallback, using deterministic cosine TF-IDF similarity when offline).
- **Transparent Weighted Score Formula (`0–100`, clearly labeled `ATS Alignment Index` — NEVER `"Hiring Probability"`):**
  - **50% Required Skill Coverage:** Weighted overlap against JD `requiredSkills` (using canonical synonyms).
  - **20% Semantic Context Similarity:** Cosine similarity between resume work/project chunks & JD responsibilities (`pgvector`).
  - **15% Experience & Seniority Fit:** Candidate merged YOE vs JD `minYearsExperience` (`ratio` capped cleanly at `1.0`, explicit note if short by `>1.5` yrs).
  - **15% Preferred Skills + Parseability Hygiene:** Bonus from `preferredSkills` + clean single-column extractable text check.
  - **Anti-Inflation Fix:** Remove `matchingService.js:43` arbitrary `75` default! If a JD has zero identifiable requirements AND sparse description (`<40` words), return `score: null` with explicit prompt `"Job description is too short to evaluate reliably — paste full requirements."`

### C. Explainable UI & Strict Ethics Guardrail
- **`MatchResults.jsx` Output Structure (`match_data` JSONB):**
  - Breakdown bars (`Required Skills`, `Preferred Skills`, `Semantic Alignment`, `Experience Fit`, `ATS Parseability`) + matched/missing pills + exact evidence quotes from resume & JD.
  - **Mandatory Disclaimer Banner (always visible & stored in `match_data.disclaimer`):**
    `"Alignment estimate for practice & ATS keyword readiness only — not a guarantee or probability of shortlisting or hiring."`

### D. Builder Version History, Contextual Improvement & Object Storage
- **`resume_document_versions` Table:** Auto-capture immutable JSONB snapshots on explicit manual `Save` / major `Import` / `Design Preset Switch` (deduplicated if unchanged; keep latest `20` versions per document, cascade deleted on `DELETE /api/auth/account`). Add History drawer inside `ResumeBuilder.jsx` with 1-click diff & restore.
- **Persistent Object Storage (`backend/services/storageService.js`):** Abstract local disk vs S3-compatible (`Cloudflare R2` / `AWS S3`) behind signed put/delete helpers so `resumes.storage_key` (`r2://resumes/<userId>/<uuid>.pdf`) survives PaaS container redeploys cleanly and `DELETE /api/auth/account` + `deleteResumeHandler` purge cloud objects reliably.

---

## 3. Security Implications, Cost, Effort & Acceptance Criteria

- **Database Additions (`006_ats_pgvector.sql`):**
  - `CREATE EXTENSION IF NOT EXISTS vector;`
  - `resumes`: `structured_profile JSONB`, `extraction_source VARCHAR(32)`, `embedding vector(768)`, `storage_provider VARCHAR(16) DEFAULT 'local'`
  - `job_descriptions`: `parsed_requirements JSONB`, `embedding vector(768)`
  - `HNSW` vector index on `resumes(embedding vector_cosine_ops)` & `job_descriptions(embedding vector_cosine_ops)`
  - `resume_document_versions (id UUID PK, document_id FK ON DELETE CASCADE, user_id FK ON DELETE CASCADE, title, template, data JSONB, created_at)`
- **Security Implications:** Verify `pgvector` availability cleanly in `run-migrations.js` (or keep `embedding` optional if self-hosted Postgres lacks extension); prevent SSRF/bucket-leak on S3/R2 via server-scoped object keys (`users/<userId>/...`) never trusting client-supplied `storage_key`; clean up R2 objects in `DELETE /api/auth/account`.
- **Estimated Cost:** Gemini `text-embedding-004` (`$0.00001–$0.0001` per doc); Cloudflare R2 (`$0` free tier up to `10 GB` storage + `10M` reads, `0` egress fees).
- **Development Effort:** `M–L` (`5–7 days` for taxonomy + `matching_v2` + `pgvector` + Builder versions; `2 days` R2 storage adapter).
- **Acceptance Criteria:**
  1. `"React.js"` matches JD requiring `"React"` and `"k8s"` matches `"Kubernetes"`.
  2. Sparse/generic JDs never return arbitrary `75` (`score: null` + guidance message).
  3. Scanned/image-only PDF triggers explicit parseability warning instead of silently scoring 0 skills as candidate deficiency.
  4. `MatchResults.jsx` shows 4 explainable sub-scores + mandatory non-hiring disclaimer.
  5. Builder saves/restores snapshots and cloud upload/delete survives server restart.
- **Priority:** `P0` (Remove `75` default & move off ephemeral disk) / `P1` (`pgvector` & `matching_v2` + Builder versions).
