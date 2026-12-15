# NEXA AI — Model Context Protocol (MCP) Server

STDIO JSON-RPC 2.0 MCP server providing LLM clients (Claude Desktop, Cursor, Antigravity) with **real, authenticated HTTP/HTTPS access** to the NEXA AI Express backend API. Zero mock/synthetic outputs are produced: user authentication, ownership, and tier quotas are enforced identically to web requests.

---

## 1. Environment Configuration

| Variable | Required | Purpose |
|---|---|---|
| `NEXA_BACKEND_URL` | No (default `http://localhost:5000`) | Base URL of the running NEXA AI Express API (`http://` or `https://`). |
| `NEXA_MCP_TOKEN` | Yes (or Email + Password) | Candidate Bearer JWT sent in `Authorization: Bearer <token>` (never logged or returned). |
| `NEXA_MCP_EMAIL` / `NEXA_MCP_PASSWORD` | Alternative to `NEXA_MCP_TOKEN` | Logs in lazily via `POST /api/auth/login`, extracts the JWT from `Set-Cookie`, and uses Bearer auth thereafter. |
| `NEXA_MCP_TIMEOUT_MS` | No (default `15000`) | HTTP request timeout per Express API call in milliseconds. |

---

## 2. Cursor / Claude Desktop Configuration

```json
{
  "mcpServers": {
    "nexa-ai": {
      "command": "node",
      "args": ["mcp/server.js"],
      "env": {
        "NEXA_BACKEND_URL": "http://localhost:5000",
        "NEXA_MCP_TOKEN": "<your-user-jwt>"
      }
    }
  }
}
```

---

## 3. Available Tools (10 Backend-Backed Tools)

| Tool Name | Express Backend Endpoint(s) | Auth & Integrity Guarantees |
| :--- | :--- | :--- |
| `nexa_get_interview_categories` | `GET /api/auth/profile`, `GET /api/interviews/status` | Verifies active session, tier, and real AI vs. sample mode. |
| `nexa_start_mock_interview` | `POST /api/interviews`, `POST /api/interviews/:id/start` | Enforces monthly quota lock (`FOR UPDATE`), resume/JD ownership, and question limit clamping. |
| `nexa_submit_candidate_answer` | `POST /api/interviews/:id/answers` (+ `/next-question`) | Persists answer + AI rubric or explicit `evaluationStatus: "unavailable"` with `practiceMetrics` only. |
| `nexa_get_evaluation_rubric` | `GET /api/interviews/status` | Returns actual `standard_rubric_v1` schema and live `aiConfigured` flag. |
| `nexa_get_dsa_problems` | `GET /api/dsa/problems`, `GET /api/dsa/progress` | Returns PostgreSQL problem catalogue (never `test_cases`) + user status + real Judge0 readiness. |
| `nexa_run_code_execution` | `POST /api/dsa/submit` | Runs JS/Python submissions on configured Judge0 or fails explicitly (`CONFIGURATION_REQUIRED`). |
| `nexa_analyze_resume_ats` | `POST /api/resume-matches`, `POST /api/job-descriptions`, `POST /api/resume-builder/:id/keyword-check` | Ownership-checked ATS matching using owned `resumeId` or `resumeDocumentId`. |
| `nexa_generate_learning_roadmap` | `POST /api/learning-plans` | Persists roadmap and enforces `sourceInterviewId` ownership. |
| `nexa_get_system_health` | `GET /api/health` (+ optional auth checks) | Measures real API latency + real PostgreSQL `SELECT 1` status; fails on `503`/unreachable. |
| `nexa_export_interview_report` | `POST /api/interviews/:id/report` | Generates ownership-checked JSON/Markdown reports from AI-verified scores only (`null` if none). |

---

## 4. Verification

Runs a self-contained STDIO child-process + local HTTP Express verification harness across all 10 tools and negative/failure modes (exiting non-zero on failure):

```bash
node mcp/test-mcp.js
```
