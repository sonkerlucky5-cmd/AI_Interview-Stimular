# ENTERPRISE_ARCHITECTURE — Multi-Tenant B2B Platform (Modular Monolith)

> **Objective:** Extend NEXA AI seamlessly into B2B support for universities/campuses, bootcamps, recruiters, and engineering mentorship cohorts inside the **existing Node/Express + PostgreSQL modular monolith** — avoiding premature microservices while enforcing strict tenant isolation, multi-tenant RBAC, and candidate consent controls.

---

## 1. Current Baseline & Architectural Decision

- **Current implementation status:** `MISSING` (no `organizations`, `cohorts`, `assignments`, or multi-tenant scoping exist; all data is single-user B2C scoped by `req.user.id`).
- **Exact source file and line number:** `backend/scripts/migrate.js:1-260`, `backend/middleware/authMiddleware.js:56-66` (`role` enum has `candidate` & `admin` globally), `backend/controllers/adminController.js:1-67`, `frontend/src/App.jsx`.
- **Architectural Rule — Modular Monolith (NO Microservices):**
  - Keep one Express API server and one PostgreSQL cluster with clean modular boundaries (`routes/orgRoutes.js`, `services/orgService.js`, `middleware/orgMiddleware.js`).
  - Why: At `<50k` MAU and tens of B2B tenants, distributed services add network hops, distributed transactions, split deployment pipelines, and debugging friction for zero throughput gain. PostgreSQL schemas/foreign keys + Row-Level Security (RLS) provide hard tenant isolation cleanly in one database.

---

## 2. Multi-Tenant Data Model (`009_enterprise_tenants.sql`)

```
organizations ──< organization_members >── users
      │                     │
      ├──< cohorts ──< cohort_memberships
      │
      ├──< assessment_templates ──< assessment_assignments ──< interviews / coding_submissions
      │
      └──< mentor_reviews (anchored to consented candidate_share_grants)
```

### Core Schema Tables
1. **`organizations`:**
   - `id UUID PK`, `name VARCHAR(160)`, `slug VARCHAR(80) UNIQUE`, `org_type VARCHAR(32)` (`'university' | 'bootcamp' | 'recruiter' | 'company'`), `plan_tier VARCHAR(24)` (`'team' | 'enterprise'`), `seat_limit INT`, `sso_domain VARCHAR(120) NULL`, `settings JSONB`, `created_at`.
2. **`organization_members`:**
   - `id UUID PK`, `organization_id FK ON DELETE CASCADE`, `user_id FK ON DELETE CASCADE`, `org_role VARCHAR(24)` (`'org_owner' | 'org_admin' | 'mentor' | 'recruiter' | 'candidate'`), `status VARCHAR(24)` (`'invited' | 'active' | 'suspended'`), `invited_by UUID`, `joined_at`, `UNIQUE(organization_id, user_id)`.
3. **`cohorts` & `cohort_memberships`:**
   - Groups students/applicants (e.g., `"CS 2026 Placement Batch A"`, `"Backend Hiring Loop Q3"`).
4. **`assessment_templates` & `assessment_assignments`:**
   - Org admins/recruiters bundle specific mock interview configs (`target_role`, `interview_type`, `required_rubric`, `jd_id`) + **select coding problems from the 50 DSA catalog** (plus custom org coding problems with `organization_id NOT NULL`), setting due dates, max attempts, and proctoring/copy-paste telemetry flags.
   - Link `interviews.assignment_id UUID NULL` & `coding_submissions.assignment_id UUID NULL` so practice vs. assigned assessment attempts stay clearly separated.
5. **`candidate_share_grants` (Privacy-First Consent Gate):**
   - **Critical Privacy Principle:** Joining a university or recruiter organization MUST NOT automatically expose a candidate's **personal prior interviews, resumes, or practice struggles**!
   - Recruiters/mentors can ONLY view:
     1. Submissions completed specifically under that org's `assessment_assignments`, OR
     2. Personal sessions/resumes where the candidate explicitly created a `candidate_share_grants` consent record for that `organization_id`.
6. **`mentor_reviews`:**
   - Structured time-stamped notes, coaching rubrics, and action items attached by mentors to shared candidate answers/reports (`mentor_reviews` -> `learning_plan_items` follow-up).

---

## 3. Multi-Tenant RBAC & Tenant Isolation

### A. Roles Matrix
| Capability | `candidate` | `mentor` | `recruiter` | `org_admin` | `org_owner` | Global `admin` |
|---|---|---|---|---|---|---|
| Take assigned interviews & DSA tests | Yes | — | — | — | — | Platform ops only |
| Manage personal B2C resumes/interviews privately | Yes | Yes | Yes | Yes | Yes | Never readable by Admin (`Admin.js`) |
| View cohort assigned assessment results | Own only | Assigned cohorts | Assigned jobs | All org cohorts | All org | Never |
| Add mentor coaching feedback | — | Yes | Optional | Yes | Yes | Never |
| Invite/remove members & configure cohorts | — | — | Cohort candidates only | Yes (not owner) | Yes | Suspend org on billing/abuse |
| Manage org billing seats & SSO domain | — | — | — | Optional | Yes | No |

### B. Defense-in-Depth Isolation (`Application + Postgres RLS`)
1. **Route-Scoped Tenant Middleware (`requireOrgMember(allowedRoles)`):**
   - Resolves `req.params.orgId` (strict UUID) alongside `req.user.id` directly from `organization_members` (`status = 'active'`).
   - Rejects with `403 ORG_ACCESS_DENIED` / `404` on any cross-org IDOR attempt.
   - Rejects any `organizationId` passed inside request body unless verified against active membership.
2. **PostgreSQL Row-Level Security (RLS) Policy Layer (on Enterprise tables):**
   - Set transaction-local session context (`SELECT set_config('app.current_org_id', $1, true)`) inside `withOrgTransaction(orgId, userId, fn)` so even an accidental missing `WHERE organization_id = $1` query cannot leak across tenant rows.
3. **Seat Enforcement:**
   - Wrap member invitations / activation inside `SELECT id FROM organizations WHERE id = $1 FOR UPDATE;` (extending the proven `withUserQuotaLock` pattern!) so concurrent invite acceptances cannot exceed `organizations.seat_limit`.

---

## 4. Enterprise Modules & Workflows

1. **Assessment Assignments & Deadlines (`/org/:slug/assessments`):**
   - Recruiter picks role profile, optional uploaded/structured JD, `N` interview rounds + `M` DSA tasks (`2–3` from 50-problem pool), due timestamp -> generates candidate magic invite or in-app inbox notification.
2. **Candidate Recruiter/Mentor Report View (`/org/:slug/reports/:submissionId`):**
   - Displays AI rubric evidence (with explicit `evaluation_source = 'ai'` + non-hiring disclaimer: `"AI-assisted practice/screening signal; human evaluator review required for hiring decisions."`), DSA pass count, time taken, and mentor rubric notes — **never** falls back to synthetic numbers if Gemini errored (`Unavailable` clearly flagged so a candidate isn't penalized by provider outage!).
3. **Organization & Cohort Analytics (`/org/:slug/analytics`):**
   - Cohort score distributions, top recurring skill gaps (aggregates across `answer_evaluations.rubric_details` + `dsa_topic_stats`), completion funnels, and CSV/JSON export for campus placement cells.
4. **Domain Auto-Join / Bulk Roster Import:**
   - Optional CSV invite (`<= 500` emails/batch with email domain validation + Resend invite tokens via `auth_tokens` pattern) cleanly rate-limited.

---

## 5. Security Implications, Cost, Effort & Acceptance Criteria

- **Security Implications:**
  - Zero cross-tenant leakage between Organization A and Organization B via combined app-middleware + Postgres `RLS` + explicit `candidate_share_grants` consent.
  - Platform Global `Admin` (`adminController.js`) stays strictly aggregate/support-metadata-only unless explicit customer support impersonation audit log is ever designed later (do NOT weaken existing privacy boundary!).
  - Campus/EU recruiter usage requires GDPR/DPDP candidate consent modal & org retention SLA (`90/180/365` days auto-archive).
- **Estimated Cost:** Runs inside existing Node/Postgres monolith (`$0` microservice tax; billing switches to B2B per-seat pricing e.g. `$12–$25/active seat/mo` or annual campus contract).
- **Development Effort:** `L` (`15–21 engineering days` cleanly broken into Org/Member RBAC `4d`, Assignments + Candidate Portal `6d`, Consent + Mentor Reviews `4d`, Cohort Analytics + CSV Bulk Invite + RLS `5d`).
- **Acceptance Criteria:**
  1. User in Org A attempting `GET /api/orgs/<orgB>/analytics` or accessing candidate report from Org B receives `403`/`404` under automated cross-tenant tests.
  2. Candidate's private pre-existing interviews remain invisible to Org Recruiters unless taken for an assignment or explicitly shared via `candidate_share_grants`.
  3. Concurrent member invite acceptance respects `seat_limit` strictly under `FOR UPDATE` row locking.
  4. All existing B2C tests (`17` suites) continue passing with zero breaking schema impact (`users.organization_id` NOT added to `users`, preserving 1 user -> multiple orgs via `organization_members`).
- **Priority:** `P3` (Build ONLY after B2C AI intelligence, ATS matching, live Judge0 & SaaS billing prove traction or a real B2B pilot commits).
