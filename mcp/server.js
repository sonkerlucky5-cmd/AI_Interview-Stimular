#!/usr/bin/env node

/**
 * ═══════════════════════════════════════════════════════════════
 * NEXA AI — Model Context Protocol (MCP) Server
 * Real Authenticated Backend Proxy over STDIO JSON-RPC 2.0
 *
 * Security & Integrity Guarantees:
 * - Zero Math.random(), zero hardcoded scores/verdicts/latencies
 * - All 10 tools call real Express backend APIs over HTTP/HTTPS
 * - Enforces Bearer auth, ownership, and tier quota limits via Express
 * - Never opens direct unrestricted PostgreSQL pools
 * - Never silently falls back to synthetic data on provider failure
 * ═══════════════════════════════════════════════════════════════
 */

const readline = require("readline");
const { performance } = require("perf_hooks");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEFAULT_BACKEND_URL = "http://localhost:5000";
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_CODE_BYTES = 50 * 1024;
const MAX_ANSWER_CHARS = 15000;
const MAX_JD_CHARS = 20000;

const ALLOWED_DSA_LANGUAGES = new Set(["javascript", "python"]);
const ALLOWED_DSA_DIFFICULTIES = new Set(["Easy", "Medium", "Hard", "All"]);
const ALLOWED_DSA_STATUSES = new Set(["All", "Solved", "Attempted", "Unsolved"]);
const ALLOWED_INTERVIEW_TYPES = new Set(["technical", "behavioral", "mixed"]);
const ALLOWED_DIFFICULTIES = new Set(["beginner", "intermediate", "advanced"]);
const ALLOWED_LEARNING_STYLES = new Set(["balanced", "hands_on", "theory_first"]);
const ALLOWED_REPORT_FORMATS = new Set(["json", "markdown"]);

const SENIORITY_TO_DIFFICULTY = {
  junior: "beginner",
  beginner: "beginner",
  "mid-level": "intermediate",
  mid: "intermediate",
  intermediate: "intermediate",
  senior: "advanced",
  staff: "advanced",
  principal: "advanced",
  advanced: "advanced",
};

class McpToolError extends Error {
  constructor(
    errorCode,
    message,
    { rpcCode = -32000, statusCode = null, backendCode = null, apiLatencyMs = null } = {}
  ) {
    super(message);
    this.name = "McpToolError";
    this.errorCode = errorCode;
    this.rpcCode = rpcCode;
    this.statusCode = statusCode;
    this.backendCode = backendCode;
    this.apiLatencyMs = apiLatencyMs;
  }
}

const redactSensitive = (text) =>
  String(text || "")
    .replace(/(Bearer\s+)[A-Za-z0-9._~-]+/gi, "$1[REDACTED]")
    .replace(/(password|token|secret|api[_-]?key|authorization)(\s*[:=]\s*)[^\s&"']+/gi, "$1$2[REDACTED]")
    .replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]+@/gi, "$1[REDACTED]@");

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const assertPlainObject = (args, toolName, allowedKeys = null) => {
  if (args !== undefined && !isPlainObject(args)) {
    throw new McpToolError(
      "VALIDATION_ERROR",
      `Arguments for '${toolName}' must be a JSON object.`,
      { rpcCode: -32602 }
    );
  }
  const obj = args || {};
  if (allowedKeys) {
    const allowedSet = new Set(allowedKeys);
    const unexpected = Object.keys(obj).filter((k) => !allowedSet.has(k));
    if (unexpected.length > 0) {
      throw new McpToolError(
        "VALIDATION_ERROR",
        `Unexpected arguments for '${toolName}': ${unexpected.join(", ")}.`,
        { rpcCode: -32602 }
      );
    }
  }
  return obj;
};

const TOOL_ALLOWED_ARGS = {
  nexa_get_interview_categories: [],
  nexa_start_mock_interview: [
    "targetRole",
    "role",
    "interviewType",
    "difficulty",
    "seniority",
    "questionLimit",
    "language",
    "resumeId",
    "jobDescriptionId",
  ],
  nexa_submit_candidate_answer: [
    "interviewId",
    "position",
    "answerText",
    "candidateAnswer",
    "transcript",
    "durationSeconds",
    "advanceToNextQuestion",
  ],
  nexa_get_evaluation_rubric: ["track"],
  nexa_get_dsa_problems: ["difficulty", "topic", "status", "limit"],
  nexa_run_code_execution: ["problemId", "language", "code"],
  nexa_analyze_resume_ats: [
    "resumeId",
    "jobDescriptionId",
    "resumeDocumentId",
    "jobDescription",
    "jobTitle",
  ],
  nexa_generate_learning_roadmap: [
    "targetRole",
    "skillGaps",
    "weaknesses",
    "availableMinutesPerDay",
    "learningStyle",
    "sourceInterviewId",
  ],
  nexa_get_system_health: [],
  nexa_export_interview_report: ["interviewId", "format"],
};

const assertUuid = (value, fieldName) => {
  if (typeof value !== "string" || !UUID_RE.test(value.trim())) {
    throw new McpToolError(
      "VALIDATION_ERROR",
      `'${fieldName}' must be a valid UUID.`,
      { rpcCode: -32602 }
    );
  }
  return value.trim();
};

const assertNonEmptyString = (value, fieldName, maxLen = 5000) => {
  if (typeof value !== "string" || !value.trim()) {
    throw new McpToolError(
      "VALIDATION_ERROR",
      `'${fieldName}' must be a non-empty string.`,
      { rpcCode: -32602 }
    );
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new McpToolError(
      "VALIDATION_ERROR",
      `'${fieldName}' exceeds maximum length (${maxLen} characters).`,
      { rpcCode: -32602 }
    );
  }
  return trimmed;
};

const normalizeBackendBaseUrl = (rawUrl) => {
  const value = String(rawUrl || DEFAULT_BACKEND_URL).trim().replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new McpToolError(
      "CONFIGURATION_REQUIRED",
      `Invalid NEXA_BACKEND_URL configured.`,
      { rpcCode: -32001 }
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new McpToolError(
      "CONFIGURATION_REQUIRED",
      "NEXA_BACKEND_URL must use http or https protocol.",
      { rpcCode: -32001 }
    );
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, "");
};

// ── 1. Tool Definitions ──
const TOOLS = [
  {
    name: "nexa_get_interview_categories",
    description:
      "Authenticates with the NEXA AI backend and returns supported interview tracks, role presets, difficulty levels, account tier, and live AI question mode.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "nexa_start_mock_interview",
    description:
      "Creates and starts a persisted mock interview session via Express API (enforces user auth, monthly tier quotas, optional resume/JD ownership, and opening question generation).",
    inputSchema: {
      type: "object",
      properties: {
        targetRole: {
          type: "string",
          description: "Target role (e.g., 'Backend Engineer', 'Frontend', 'FullStack', 'SystemDesign')",
        },
        role: {
          type: "string",
          description: "Alias for targetRole",
        },
        interviewType: {
          type: "string",
          enum: ["technical", "behavioral", "mixed"],
          description: "Interview track type (default: technical)",
        },
        difficulty: {
          type: "string",
          enum: ["beginner", "intermediate", "advanced"],
          description: "Session difficulty level",
        },
        seniority: {
          type: "string",
          enum: ["Junior", "Mid-Level", "Senior", "Staff"],
          description: "Optional seniority alias mapped cleanly to difficulty",
        },
        questionLimit: {
          type: "number",
          description: "Requested questions [3..10]; capped to tier limit (3 on Free)",
        },
        language: {
          type: "string",
          description: "Interview language (default: English)",
        },
        resumeId: {
          type: "string",
          description: "Optional owned resume UUID for context",
        },
        jobDescriptionId: {
          type: "string",
          description: "Optional owned job description UUID for context",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "nexa_submit_candidate_answer",
    description:
      "Submits an answer for a persisted interview session to Express API and returns real persisted evaluation provenance (or explicit unavailable/practiceMetrics when AI is offline).",
    inputSchema: {
      type: "object",
      properties: {
        interviewId: {
          type: "string",
          description: "Persisted interview session UUID returned by nexa_start_mock_interview",
        },
        position: {
          type: "number",
          description: "Question position (1-based integer, default: 1)",
        },
        answerText: {
          type: "string",
          description: "Candidate written or transcribed response",
        },
        candidateAnswer: {
          type: "string",
          description: "Alias for answerText",
        },
        transcript: {
          type: "string",
          description: "Optional raw voice transcript text",
        },
        durationSeconds: {
          type: "number",
          description: "Optional time spent answering in seconds (0-7200)",
        },
        advanceToNextQuestion: {
          type: "boolean",
          description: "When true, also calls /next-question on the backend and returns the next question or completion state",
        },
      },
      required: ["interviewId"],
      additionalProperties: false,
    },
  },
  {
    name: "nexa_get_evaluation_rubric",
    description:
      "Verifies live backend AI configuration status and returns the exact backend evaluation rubric schema (standard_rubric_v1) and honest provenance rules.",
    inputSchema: {
      type: "object",
      properties: {
        track: {
          type: "string",
          description: "Optional track context label (technical, behavioral, mixed)",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "nexa_get_dsa_problems",
    description:
      "Fetches live PostgreSQL DSA problems from /api/dsa/problems alongside the authenticated user's progress and Judge0 execution readiness from /api/dsa/progress (omits hidden test cases).",
    inputSchema: {
      type: "object",
      properties: {
        difficulty: {
          type: "string",
          enum: ["Easy", "Medium", "Hard", "All"],
          description: "Optional difficulty filter",
        },
        topic: {
          type: "string",
          description: "Optional topic substring filter (e.g. 'Arrays', 'Graphs', 'Dynamic Programming')",
        },
        status: {
          type: "string",
          enum: ["All", "Solved", "Attempted", "Unsolved"],
          description: "Optional user progress filter",
        },
        limit: {
          type: "number",
          description: "Maximum problems to return (1-50, default: 20)",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "nexa_run_code_execution",
    description:
      "Submits candidate JavaScript or Python solution for a persisted problem UUID through POST /api/dsa/submit. Explicitly fails with CONFIGURATION_REQUIRED when Judge0 is disabled or unconfigured.",
    inputSchema: {
      type: "object",
      properties: {
        problemId: {
          type: "string",
          description: "Persisted DSA problem UUID",
        },
        language: {
          type: "string",
          enum: ["javascript", "python"],
          description: "Execution language supported by Judge0 runner",
        },
        code: {
          type: "string",
          description: "Source code solution (stdin/stdout contract, <= 50 KB)",
        },
      },
      required: ["problemId", "language", "code"],
      additionalProperties: false,
    },
  },
  {
    name: "nexa_analyze_resume_ats",
    description:
      "Computes real ownership-enforced ATS matching via POST /api/resume-matches (for uploaded resumeId + jobDescriptionId/jobDescription) or POST /api/resume-builder/:id/keyword-check (for resumeDocumentId + jobDescription).",
    inputSchema: {
      type: "object",
      properties: {
        resumeId: {
          type: "string",
          description: "Owned uploaded resume UUID in resumes table",
        },
        jobDescriptionId: {
          type: "string",
          description: "Owned job description UUID in job_descriptions table",
        },
        resumeDocumentId: {
          type: "string",
          description: "Owned Resume Builder document UUID in resume_documents table",
        },
        jobDescription: {
          type: "string",
          description: "Job description text (required with resumeDocumentId, or creates a scoped JD when paired with resumeId)",
        },
        jobTitle: {
          type: "string",
          description: "Title used when creating a JD from inline jobDescription alongside resumeId",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "nexa_generate_learning_roadmap",
    description:
      "Generates and persists a personalized learning roadmap via POST /api/learning-plans (enforcing ownership when sourceInterviewId is supplied).",
    inputSchema: {
      type: "object",
      properties: {
        targetRole: {
          type: "string",
          description: "Target engineering role",
        },
        skillGaps: {
          type: "array",
          items: { type: "string" },
          description: "Skill gaps to address",
        },
        weaknesses: {
          type: "array",
          items: { type: "string" },
          description: "Alias for skillGaps",
        },
        availableMinutesPerDay: {
          type: "number",
          description: "Daily study budget in minutes [15..480]",
        },
        learningStyle: {
          type: "string",
          enum: ["balanced", "hands_on", "theory_first"],
          description: "Preferred study focus",
        },
        sourceInterviewId: {
          type: "string",
          description: "Optional owned interview session UUID to extract improvement gaps from",
        },
      },
      required: ["targetRole"],
      additionalProperties: false,
    },
  },
  {
    name: "nexa_get_system_health",
    description:
      "Probes real Express /api/health (SELECT 1 Postgres check), measures actual HTTP round-trip latency, and checks AI / Judge0 readiness when authenticated.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "nexa_export_interview_report",
    description:
      "Generates and exports an ownership-enforced interview performance report from POST /api/interviews/:id/report (AI-only verified averages, zero fabricated hiring verdicts).",
    inputSchema: {
      type: "object",
      properties: {
        interviewId: {
          type: "string",
          description: "Owned interview session UUID",
        },
        format: {
          type: "string",
          enum: ["json", "markdown"],
          description: "Export output format (default: json)",
        },
      },
      required: ["interviewId"],
      additionalProperties: false,
    },
  },
];

// ── 2. Authenticated Backend API Client & Validation ──
const mapHttpErrorToMcp = ({ status, parsed, fallbackMessage, latencyMs }) => {
  const backendCode = parsed?.error?.code || parsed?.code || parsed?.errorCode || null;
  const rawMessage = parsed?.message || parsed?.error?.message || fallbackMessage || `Backend HTTP ${status}`;
  const message = redactSensitive(rawMessage);

  if (status === 401) {
    return new McpToolError("AUTHENTICATION_REQUIRED", message, {
      rpcCode: -32002,
      statusCode: status,
      backendCode,
      apiLatencyMs: latencyMs,
    });
  }

  if (status === 403 && backendCode === "QUOTA_EXCEEDED") {
    return new McpToolError("QUOTA_EXCEEDED", message, {
      rpcCode: -32004,
      statusCode: status,
      backendCode,
      apiLatencyMs: latencyMs,
    });
  }

  if (status === 403) {
    return new McpToolError("AUTHORIZATION_DENIED", message, {
      rpcCode: -32003,
      statusCode: status,
      backendCode,
      apiLatencyMs: latencyMs,
    });
  }

  if (status === 404) {
    return new McpToolError("NOT_FOUND", message, {
      rpcCode: -32007,
      statusCode: status,
      backendCode,
      apiLatencyMs: latencyMs,
    });
  }

  if (status === 429) {
    return new McpToolError("QUOTA_EXCEEDED", message, {
      rpcCode: -32004,
      statusCode: status,
      backendCode,
      apiLatencyMs: latencyMs,
    });
  }

  if (
    status === 503 &&
    ["DSA_EXECUTION_DISABLED", "DSA_SECURITY_REVIEW_REQUIRED", "MISSING_RUNNER_CONFIG"].includes(backendCode)
  ) {
    return new McpToolError("CONFIGURATION_REQUIRED", message, {
      rpcCode: -32001,
      statusCode: status,
      backendCode,
      apiLatencyMs: latencyMs,
    });
  }

  if (status === 400 || status === 409 || status === 413 || status === 422) {
    return new McpToolError("VALIDATION_ERROR", message, {
      rpcCode: -32602,
      statusCode: status,
      backendCode,
      apiLatencyMs: latencyMs,
    });
  }

  return new McpToolError(
    status >= 500 ? "DEPENDENCY_UNAVAILABLE" : "BACKEND_ERROR",
    message,
    {
      rpcCode: status >= 500 ? -32005 : -32603,
      statusCode: status,
      backendCode,
      apiLatencyMs: latencyMs,
    }
  );
};

const extractTokenFromSetCookie = (headers, cookieName = "rais_token") => {
  if (!headers) return null;
  const cookieHeaders =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : headers.get?.("set-cookie")
      ? [headers.get("set-cookie")]
      : [];
  for (const rawCookie of cookieHeaders) {
    const match = String(rawCookie || "").match(new RegExp(`(?:^|[;,\\s])${cookieName}=([^;]+)`));
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return null;
};

const createMcpContext = ({
  fetchImpl = globalThis.fetch,
  envConfig = process.env,
  timeoutMs = Number(process.env.NEXA_MCP_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
} = {}) => {
  if (typeof fetchImpl !== "function") {
    throw new McpToolError(
      "CONFIGURATION_REQUIRED",
      "Global fetch API unavailable; Node.js >= 18 is required.",
      { rpcCode: -32001 }
    );
  }

  const baseUrl = normalizeBackendBaseUrl(envConfig.NEXA_BACKEND_URL);
  const cookieName = String(envConfig.COOKIE_NAME || "rais_token").trim() || "rais_token";
  let cachedToken = String(envConfig.NEXA_MCP_TOKEN || "").trim() || null;

  const requestBackend = async (
    endpoint,
    { method = "GET", body = undefined, requireAuth = true } = {}
  ) => {
    const startMs = performance.now();

    if (requireAuth && !cachedToken) {
      const loginEmail = String(envConfig.NEXA_MCP_EMAIL || "").trim();
      const loginPassword = String(envConfig.NEXA_MCP_PASSWORD || "");
      if (loginEmail && loginPassword) {
        const loginResult = await requestBackend("/api/auth/login", {
          method: "POST",
          body: { email: loginEmail, password: loginPassword },
          requireAuth: false,
        });
        const tokenFromLogin =
          loginResult?.data?.token ||
          loginResult?.data?.data?.token ||
          extractTokenFromSetCookie(loginResult?.headers, cookieName);
        if (typeof tokenFromLogin !== "string" || !tokenFromLogin.trim()) {
          throw new McpToolError(
            "AUTHENTICATION_REQUIRED",
            "Backend /api/auth/login succeeded without returning a session token or Bearer cookie.",
            { rpcCode: -32002 }
          );
        }
        cachedToken = tokenFromLogin.trim();
      } else {
        throw new McpToolError(
          "CONFIGURATION_REQUIRED",
          "Authentication required: configure NEXA_MCP_TOKEN (or NEXA_MCP_EMAIL and NEXA_MCP_PASSWORD) to call authenticated NEXA AI endpoints.",
          { rpcCode: -32001 }
        );
      }
    }

    const headers = {
      Accept: "application/json",
    };

    if (cachedToken && (requireAuth || endpoint === "/api/interviews/status" || endpoint === "/api/dsa/progress")) {
      headers.Authorization = `Bearer ${cachedToken}`;
    }

    let serializedBody;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(body);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response;
    let rawText = "";
    try {
      response = await fetchImpl(`${baseUrl}${endpoint}`, {
        method,
        headers,
        body: serializedBody,
        signal: controller.signal,
      });
      rawText = await response.text();
    } catch (err) {
      const latencyMs = Math.round(performance.now() - startMs);
      const isTimeout = err?.name === "AbortError";
      throw new McpToolError(
        "BACKEND_UNAVAILABLE",
        isTimeout
          ? `NEXA AI backend request to ${endpoint} timed out after ${timeoutMs}ms.`
          : `Unable to reach NEXA AI backend at ${baseUrl}${endpoint}: ${redactSensitive(err?.message || "Network error")}`,
        { rpcCode: -32006, apiLatencyMs: latencyMs }
      );
    } finally {
      clearTimeout(timer);
    }

    const latencyMs = Math.round(performance.now() - startMs);

    let parsed = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new McpToolError(
          "BACKEND_UNAVAILABLE",
          `Invalid non-JSON response received from ${endpoint} (HTTP ${response.status}).`,
          { rpcCode: -32006, statusCode: response.status, apiLatencyMs: latencyMs }
        );
      }
    }

    if (!response.ok || !isPlainObject(parsed)) {
      throw mapHttpErrorToMcp({
        status: response.status,
        parsed,
        fallbackMessage: `HTTP ${response.status} from ${endpoint}`,
        latencyMs,
      });
    }

    if (parsed.success !== true) {
      throw mapHttpErrorToMcp({
        status: response.status || 500,
        parsed,
        fallbackMessage: parsed.message || `Request to ${endpoint} did not succeed.`,
        latencyMs,
      });
    }

    return { data: parsed, headers: response.headers, latencyMs, endpoint };
  };

  // ── 3. Real Tool Implementations (All 10 Tools) ──
  const handleToolCall = async (name, rawArgs = {}) => {
    const allowedKeys = Object.hasOwn(TOOL_ALLOWED_ARGS, name) ? TOOL_ALLOWED_ARGS[name] : null;
    const args = assertPlainObject(rawArgs, name, allowedKeys);

    switch (name) {
      case "nexa_get_interview_categories": {
        const [profileRes, statusRes] = await Promise.all([
          requestBackend("/api/auth/profile", { method: "GET", requireAuth: true }),
          requestBackend("/api/interviews/status", { method: "GET", requireAuth: true }),
        ]);

        const user = profileRes.data?.data?.user || profileRes.data?.data;
        const statusData = statusRes.data?.data;
        if (!isPlainObject(user) || !user.id || !isPlainObject(statusData)) {
          throw new McpToolError("BACKEND_UNAVAILABLE", "Invalid profile/status payload from backend.", {
            rpcCode: -32006,
          });
        }

        return {
          authenticatedUser: {
            id: user.id,
            tier: user.tier || "free",
            role: user.role || "candidate",
          },
          liveStatus: {
            aiConfigured: Boolean(statusData.aiConfigured),
            questionMode: statusData.questionMode || "sample_only",
          },
          interviewTypes: ["technical", "behavioral", "mixed"],
          difficulties: ["beginner", "intermediate", "advanced"],
          supportedRoles: [
            { id: "Frontend", title: "Frontend Engineering" },
            { id: "Backend", title: "Backend Engineering" },
            { id: "FullStack", title: "Full Stack Engineering" },
            { id: "SystemDesign", title: "System Design" },
            { id: "Behavioral", title: "Behavioral & Engineering Leadership" },
          ],
          meta: {
            apiLatencyMs: profileRes.latencyMs + statusRes.latencyMs,
            endpoints: ["/api/auth/profile", "/api/interviews/status"],
            timestamp: new Date().toISOString(),
          },
        };
      }

      case "nexa_start_mock_interview": {
        const targetRole = assertNonEmptyString(args.targetRole ?? args.role, "targetRole", 120);
        const interviewType = String(args.interviewType || "technical").trim().toLowerCase();
        if (!ALLOWED_INTERVIEW_TYPES.has(interviewType)) {
          throw new McpToolError(
            "VALIDATION_ERROR",
            "interviewType must be one of: technical, behavioral, mixed.",
            { rpcCode: -32602 }
          );
        }

        let difficulty = "intermediate";
        if (args.difficulty !== undefined) {
          difficulty = String(args.difficulty).trim().toLowerCase();
          if (!ALLOWED_DIFFICULTIES.has(difficulty)) {
            throw new McpToolError(
              "VALIDATION_ERROR",
              "difficulty must be one of: beginner, intermediate, advanced.",
              { rpcCode: -32602 }
            );
          }
        } else if (args.seniority !== undefined) {
          const mapped = SENIORITY_TO_DIFFICULTY[String(args.seniority).trim().toLowerCase()];
          if (!mapped) {
            throw new McpToolError("VALIDATION_ERROR", "Unsupported seniority value.", { rpcCode: -32602 });
          }
          difficulty = mapped;
        }

        let questionLimit = 5;
        if (args.questionLimit !== undefined) {
          const parsedLimit = Number(args.questionLimit);
          if (!Number.isInteger(parsedLimit) || parsedLimit < 3 || parsedLimit > 10) {
            throw new McpToolError("VALIDATION_ERROR", "questionLimit must be an integer between 3 and 10.", {
              rpcCode: -32602,
            });
          }
          questionLimit = parsedLimit;
        }

        const language = args.language ? assertNonEmptyString(args.language, "language", 40) : "English";
        const resumeId = args.resumeId !== undefined ? assertUuid(args.resumeId, "resumeId") : undefined;
        const jobDescriptionId =
          args.jobDescriptionId !== undefined ? assertUuid(args.jobDescriptionId, "jobDescriptionId") : undefined;

        const createRes = await requestBackend("/api/interviews", {
          method: "POST",
          body: {
            targetRole,
            interviewType,
            difficulty,
            questionLimit,
            language,
            resumeId,
            jobDescriptionId,
          },
          requireAuth: true,
        });

        const created = createRes.data?.data;
        if (!isPlainObject(created) || !created.id) {
          throw new McpToolError("BACKEND_UNAVAILABLE", "Invalid interview creation payload from backend.", {
            rpcCode: -32006,
          });
        }

        const startRes = await requestBackend(`/api/interviews/${created.id}/start`, {
          method: "POST",
          body: {},
          requireAuth: true,
        });

        const startedPayload = startRes.data?.data;
        const interview = startedPayload?.interview;
        const question = startedPayload?.currentQuestion;
        if (!isPlainObject(interview) || !isPlainObject(question) || !question.question_text) {
          throw new McpToolError("BACKEND_UNAVAILABLE", "Invalid interview start payload from backend.", {
            rpcCode: -32006,
          });
        }

        const questionSource = question.metadata?.source || "unknown";

        return {
          sessionId: interview.id,
          status: interview.status,
          targetRole: interview.target_role,
          interviewType: interview.interview_type,
          difficulty: interview.difficulty,
          questionLimit: interview.question_limit,
          currentQuestion: {
            id: question.id,
            position: question.position,
            category: question.category,
            difficulty: question.difficulty,
            questionText: question.question_text,
            source: questionSource,
          },
          sampleModeNotice:
            questionSource === "curated_catalogue"
              ? "Sample questions, not AI-generated (AI provider unavailable or unconfigured)."
              : null,
          meta: {
            apiLatencyMs: createRes.latencyMs + startRes.latencyMs,
            endpoints: ["/api/interviews", `/api/interviews/${created.id}/start`],
            timestamp: new Date().toISOString(),
          },
        };
      }

      case "nexa_submit_candidate_answer": {
        const interviewId = assertUuid(args.interviewId, "interviewId");
        const answerText = assertNonEmptyString(
          args.answerText ?? args.candidateAnswer,
          "answerText",
          MAX_ANSWER_CHARS
        );

        let position = 1;
        if (args.position !== undefined) {
          const parsedPos = Number(args.position);
          if (!Number.isInteger(parsedPos) || parsedPos < 1) {
            throw new McpToolError("VALIDATION_ERROR", "position must be a positive integer.", {
              rpcCode: -32602,
            });
          }
          position = parsedPos;
        }

        let durationSeconds;
        if (args.durationSeconds !== undefined) {
          const parsedDur = Number(args.durationSeconds);
          if (!Number.isFinite(parsedDur) || parsedDur < 0 || parsedDur > 7200) {
            throw new McpToolError("VALIDATION_ERROR", "durationSeconds must be between 0 and 7200.", {
              rpcCode: -32602,
            });
          }
          durationSeconds = Math.round(parsedDur);
        }

        const transcript =
          args.transcript !== undefined ? String(args.transcript).slice(0, MAX_ANSWER_CHARS) : undefined;

        const submitRes = await requestBackend(`/api/interviews/${interviewId}/answers`, {
          method: "POST",
          body: {
            position,
            answerText,
            transcript,
            durationSeconds,
          },
          requireAuth: true,
        });

        const payload = submitRes.data?.data;
        if (!isPlainObject(payload) || !isPlainObject(payload.answer) || !isPlainObject(payload.evaluation)) {
          throw new McpToolError("BACKEND_UNAVAILABLE", "Invalid evaluation response from backend.", {
            rpcCode: -32006,
          });
        }

        const evalRow = payload.evaluation;
        let nextQuestionPayload = null;
        let extraLatencyMs = 0;

        if (args.advanceToNextQuestion === true) {
          const nextRes = await requestBackend(`/api/interviews/${interviewId}/next-question`, {
            method: "POST",
            body: {},
            requireAuth: true,
          });
          extraLatencyMs = nextRes.latencyMs;
          nextQuestionPayload = nextRes.data?.isCompleted
            ? { isCompleted: true, interview: nextRes.data?.interview || null }
            : { isCompleted: false, question: nextRes.data?.data || null };
        }

        return {
          interviewId,
          position,
          answerId: payload.answer.id,
          evaluationStatus: evalRow.evaluation_status ?? null,
          evaluationSource: evalRow.evaluation_source ?? null,
          modelVersion: evalRow.model_version ?? null,
          rubricVersion: evalRow.rubric_version ?? null,
          scores: evalRow.scores || {},
          strengths: Array.isArray(evalRow.strengths) ? evalRow.strengths : [],
          improvements: Array.isArray(evalRow.improvements) ? evalRow.improvements : [],
          evidence: Array.isArray(payload.evidence) ? payload.evidence : [],
          followUpSuggestion: evalRow.follow_up_suggestion || "",
          unavailableReason: payload.unavailableReason || null,
          disclaimer: "Practice feedback generated by AI. Not a hiring decision.",
          nextQuestion: nextQuestionPayload,
          meta: {
            apiLatencyMs: submitRes.latencyMs + extraLatencyMs,
            endpoint: `/api/interviews/${interviewId}/answers`,
            timestamp: new Date().toISOString(),
          },
        };
      }

      case "nexa_get_evaluation_rubric": {
        const statusRes = await requestBackend("/api/interviews/status", {
          method: "GET",
          requireAuth: true,
        });
        const statusData = statusRes.data?.data;
        if (!isPlainObject(statusData)) {
          throw new McpToolError("BACKEND_UNAVAILABLE", "Invalid status response from backend.", {
            rpcCode: -32006,
          });
        }

        return {
          rubricVersion: "standard_rubric_v1",
          track: args.track ? String(args.track).trim() : "all",
          liveStatus: {
            aiConfigured: Boolean(statusData.aiConfigured),
            questionMode: statusData.questionMode || "sample_only",
          },
          scoringRange: { min: 0, max: 100 },
          requiresVerbatimEvidence: true,
          dimensions: [
            { key: "relevance", label: "Relevance" },
            { key: "technical_correctness", label: "Technical Correctness" },
            { key: "completeness", label: "Completeness" },
            { key: "reasoning_structure", label: "Reasoning & Structure" },
            { key: "practical_tradeoffs", label: "Practical Trade-offs" },
          ],
          provenanceGuarantee:
            "When AI evaluation fails, times out, or lacks an API key, the backend persists evaluation_status='unavailable' and objective practiceMetrics only — never synthetic scores.",
          disclaimer: "Practice feedback generated by AI. Not a hiring decision.",
          meta: {
            apiLatencyMs: statusRes.latencyMs,
            endpoint: "/api/interviews/status",
            timestamp: new Date().toISOString(),
          },
        };
      }

      case "nexa_get_dsa_problems": {
        const difficulty = args.difficulty !== undefined ? String(args.difficulty) : "All";
        if (!ALLOWED_DSA_DIFFICULTIES.has(difficulty)) {
          throw new McpToolError("VALIDATION_ERROR", "difficulty must be Easy, Medium, Hard, or All.", {
            rpcCode: -32602,
          });
        }
        const statusFilter = args.status !== undefined ? String(args.status) : "All";
        if (!ALLOWED_DSA_STATUSES.has(statusFilter)) {
          throw new McpToolError("VALIDATION_ERROR", "status must be All, Solved, Attempted, or Unsolved.", {
            rpcCode: -32602,
          });
        }
        const topicFilter = args.topic !== undefined ? String(args.topic).trim().toLowerCase() : "";
        let limit = 20;
        if (args.limit !== undefined) {
          const parsedLimit = Number(args.limit);
          if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
            throw new McpToolError("VALIDATION_ERROR", "limit must be an integer between 1 and 50.", {
              rpcCode: -32602,
            });
          }
          limit = parsedLimit;
        }

        const [problemsRes, progressRes] = await Promise.all([
          requestBackend("/api/dsa/problems", { method: "GET", requireAuth: true }),
          requestBackend("/api/dsa/progress", { method: "GET", requireAuth: true }),
        ]);

        const allProblems = problemsRes.data?.data;
        const progress = progressRes.data?.data;
        if (!Array.isArray(allProblems) || !isPlainObject(progress)) {
          throw new McpToolError("BACKEND_UNAVAILABLE", "Invalid DSA problem or progress response from backend.", {
            rpcCode: -32006,
          });
        }

        const solvedSet = new Set(Array.isArray(progress.solvedIds) ? progress.solvedIds : []);
        const attemptedSet = new Set(Array.isArray(progress.attemptedIds) ? progress.attemptedIds : []);

        const filtered = allProblems
          .map((problem) => {
            const userStatus = solvedSet.has(problem.id)
              ? "solved"
              : attemptedSet.has(problem.id)
              ? "attempted"
              : "unsolved";
            return {
              id: problem.id,
              slug: problem.slug,
              title: problem.title,
              difficulty: problem.difficulty,
              topics: Array.isArray(problem.topics) ? problem.topics : [],
              constraints: Array.isArray(problem.constraints) ? problem.constraints : [],
              examples: Array.isArray(problem.examples) ? problem.examples : [],
              timeLimitMs: problem.time_limit_ms,
              memoryLimitKb: problem.memory_limit_kb,
              userStatus,
            };
          })
          .filter((p) => (difficulty === "All" ? true : p.difficulty === difficulty))
          .filter((p) =>
            !topicFilter ? true : p.topics.some((t) => String(t).toLowerCase().includes(topicFilter))
          )
          .filter((p) => {
            if (statusFilter === "All") return true;
            return p.userStatus === statusFilter.toLowerCase();
          });

        return {
          totalCatalogCount: allProblems.length,
          filteredCount: filtered.length,
          returnedCount: Math.min(limit, filtered.length),
          runnerStatus: {
            executionEnabled: Boolean(progress.executionEnabled),
            securityApproved: Boolean(progress.securityApproved),
            runnerConfigured: Boolean(progress.runnerConfigured),
            executionReady: Boolean(progress.executionReady),
          },
          userProgress: {
            solvedCount: Number(progress.solvedCount || 0),
            attemptedCount: Number(progress.attemptedCount || 0),
          },
          problems: filtered.slice(0, limit),
          meta: {
            apiLatencyMs: problemsRes.latencyMs + progressRes.latencyMs,
            endpoints: ["/api/dsa/problems", "/api/dsa/progress"],
            timestamp: new Date().toISOString(),
          },
        };
      }

      case "nexa_run_code_execution": {
        const problemId = assertUuid(args.problemId, "problemId");
        const language = String(args.language || "").trim();
        if (!ALLOWED_DSA_LANGUAGES.has(language)) {
          throw new McpToolError("VALIDATION_ERROR", "language must be 'javascript' or 'python'.", {
            rpcCode: -32602,
          });
        }
        const code = typeof args.code === "string" ? args.code : "";
        if (!code.trim()) {
          throw new McpToolError("VALIDATION_ERROR", "code is required.", { rpcCode: -32602 });
        }
        if (Buffer.byteLength(code, "utf8") > MAX_CODE_BYTES) {
          throw new McpToolError("VALIDATION_ERROR", "Code exceeds 50 KB maximum payload.", { rpcCode: -32602 });
        }

        const submitRes = await requestBackend("/api/dsa/submit", {
          method: "POST",
          body: { problemId, language, code },
          requireAuth: true,
        });

        const result = submitRes.data?.data;
        if (!isPlainObject(result) || !result.submissionId || !result.verdict) {
          throw new McpToolError("BACKEND_UNAVAILABLE", "Invalid code submission payload from backend.", {
            rpcCode: -32006,
          });
        }

        return {
          submissionId: result.submissionId,
          problemId,
          language,
          verdict: result.verdict,
          passed: result.passed,
          total: result.total,
          executionMs: result.executionMs ?? null,
          memoryKb: result.memoryKb ?? null,
          results: Array.isArray(result.results) ? result.results : [],
          createdAt: result.createdAt || null,
          meta: {
            apiLatencyMs: submitRes.latencyMs,
            endpoint: "/api/dsa/submit",
            timestamp: new Date().toISOString(),
          },
        };
      }

      case "nexa_analyze_resume_ats": {
        const hasResumeId = args.resumeId !== undefined;
        const hasDocId = args.resumeDocumentId !== undefined;

        if (!hasResumeId && !hasDocId) {
          throw new McpToolError(
            "VALIDATION_ERROR",
            "Provide an owned 'resumeId' (uploaded resume UUID) or 'resumeDocumentId' (Resume Builder UUID). Raw unpersisted text is rejected so ownership checks are enforced.",
            { rpcCode: -32602 }
          );
        }

        if (hasDocId) {
          const resumeDocumentId = assertUuid(args.resumeDocumentId, "resumeDocumentId");
          const jobDescription = assertNonEmptyString(args.jobDescription, "jobDescription", MAX_JD_CHARS);
          const checkRes = await requestBackend(`/api/resume-builder/${resumeDocumentId}/keyword-check`, {
            method: "POST",
            body: { jobDescription },
            requireAuth: true,
          });

          const checkData = checkRes.data?.data;
          if (!isPlainObject(checkData)) {
            throw new McpToolError("BACKEND_UNAVAILABLE", "Invalid builder keyword-check response from backend.", {
              rpcCode: -32006,
            });
          }

          return {
            mode: "builder_keyword_check",
            resumeDocumentId,
            scoringVersion: checkData.scoringVersion || null,
            score: checkData.score ?? null,
            summary: checkData.summary || null,
            matchedKeywords: Array.isArray(checkData.matchedKeywords) ? checkData.matchedKeywords : [],
            missingKeywords: Array.isArray(checkData.missingKeywords) ? checkData.missingKeywords : [],
            suggestions: Array.isArray(checkData.suggestions) ? checkData.suggestions : [],
            disclaimer:
              "Deterministic ATS keyword comparison for preparation only — not a hiring guarantee.",
            meta: {
              apiLatencyMs: checkRes.latencyMs,
              endpoint: `/api/resume-builder/${resumeDocumentId}/keyword-check`,
              timestamp: new Date().toISOString(),
            },
          };
        }

        const resumeId = assertUuid(args.resumeId, "resumeId");
        let jobDescriptionId;
        let totalLatencyMs = 0;

        if (args.jobDescriptionId !== undefined) {
          jobDescriptionId = assertUuid(args.jobDescriptionId, "jobDescriptionId");
        } else {
          const description = assertNonEmptyString(args.jobDescription, "jobDescription", MAX_JD_CHARS);
          const title = args.jobTitle
            ? assertNonEmptyString(args.jobTitle, "jobTitle", 160)
            : "MCP Target Role";
          const jobRes = await requestBackend("/api/job-descriptions", {
            method: "POST",
            body: { title, description },
            requireAuth: true,
          });
          totalLatencyMs += jobRes.latencyMs;
          jobDescriptionId = jobRes.data?.data?.id;
          if (!jobDescriptionId) {
            throw new McpToolError("BACKEND_UNAVAILABLE", "Backend did not return created jobDescription id.", {
              rpcCode: -32006,
            });
          }
        }

        const matchRes = await requestBackend("/api/resume-matches", {
          method: "POST",
          body: { resumeId, jobDescriptionId },
          requireAuth: true,
        });
        totalLatencyMs += matchRes.latencyMs;

        const matchRow = matchRes.data?.data;
        const matchData = matchRow?.match_data;
        if (!isPlainObject(matchRow) || !isPlainObject(matchData)) {
          throw new McpToolError("BACKEND_UNAVAILABLE", "Invalid resume-match payload from backend.", {
            rpcCode: -32006,
          });
        }

        return {
          mode: "resume_match",
          matchId: matchRow.id,
          resumeId,
          jobDescriptionId,
          scoringVersion: matchRow.scoring_version || matchData.scoringVersion || null,
          score: matchData.score ?? null,
          matchedSkills: Array.isArray(matchData.matchedSkills) ? matchData.matchedSkills : [],
          missingSkills: Array.isArray(matchData.missingSkills) ? matchData.missingSkills : [],
          summary: matchData.summary || null,
          disclaimer:
            matchData.disclaimer ||
            "Alignment estimate for practice & ATS keyword readiness only — not a hiring probability.",
          meta: {
            apiLatencyMs: totalLatencyMs,
            endpoint: "/api/resume-matches",
            timestamp: new Date().toISOString(),
          },
        };
      }

      case "nexa_generate_learning_roadmap": {
        const targetRole = assertNonEmptyString(args.targetRole, "targetRole", 150);
        const rawGaps = args.skillGaps ?? args.weaknesses ?? [];
        if (!Array.isArray(rawGaps)) {
          throw new McpToolError("VALIDATION_ERROR", "skillGaps must be an array of strings.", {
            rpcCode: -32602,
          });
        }
        const skillGaps = rawGaps
          .map((item) => String(item || "").trim())
          .filter(Boolean)
          .slice(0, 20);

        let availableMinutesPerDay = 45;
        if (args.availableMinutesPerDay !== undefined) {
          const parsedMin = Number(args.availableMinutesPerDay);
          if (!Number.isFinite(parsedMin) || parsedMin < 15 || parsedMin > 480) {
            throw new McpToolError(
              "VALIDATION_ERROR",
              "availableMinutesPerDay must be between 15 and 480.",
              { rpcCode: -32602 }
            );
          }
          availableMinutesPerDay = Math.round(parsedMin);
        }

        const learningStyle = String(args.learningStyle || "balanced").trim();
        if (!ALLOWED_LEARNING_STYLES.has(learningStyle)) {
          throw new McpToolError(
            "VALIDATION_ERROR",
            "learningStyle must be balanced, hands_on, or theory_first.",
            { rpcCode: -32602 }
          );
        }

        const sourceInterviewId =
          args.sourceInterviewId !== undefined
            ? assertUuid(args.sourceInterviewId, "sourceInterviewId")
            : null;

        const planRes = await requestBackend("/api/learning-plans", {
          method: "POST",
          body: {
            targetRole,
            skillGaps,
            availableMinutesPerDay,
            learningStyle,
            sourceInterviewId,
          },
          requireAuth: true,
        });

        const plan = planRes.data?.data;
        if (!isPlainObject(plan) || !plan.id || !Array.isArray(plan.items)) {
          throw new McpToolError("BACKEND_UNAVAILABLE", "Invalid learning plan response from backend.", {
            rpcCode: -32006,
          });
        }

        return {
          planId: plan.id,
          title: plan.title,
          targetRole: plan.target_role,
          learningStyle: plan.learning_style,
          availableMinutesPerDay: plan.available_minutes_per_day,
          sourceInterviewId: plan.source_interview_id || null,
          totalItems: plan.totalItems ?? plan.items.length,
          completedItems: plan.completedItems ?? 0,
          progressPercentage: plan.progressPercentage ?? 0,
          items: plan.items,
          meta: {
            apiLatencyMs: planRes.latencyMs,
            endpoint: "/api/learning-plans",
            timestamp: new Date().toISOString(),
          },
        };
      }

      case "nexa_get_system_health": {
        const healthRes = await requestBackend("/api/health", {
          method: "GET",
          requireAuth: false,
        });

        const healthData = healthRes.data;
        if (healthData.database !== "connected") {
          throw new McpToolError(
            "DEPENDENCY_UNAVAILABLE",
            `Backend database health reported: ${healthData.database || "unknown"}.`,
            { rpcCode: -32005, statusCode: 503, apiLatencyMs: healthRes.latencyMs }
          );
        }

        let aiSimulationEngine = "auth_required (set NEXA_MCP_TOKEN to verify)";
        let dsaExecutionEngine = "auth_required (set NEXA_MCP_TOKEN to verify)";
        let totalLatencyMs = healthRes.latencyMs;

        if (cachedToken || (envConfig.NEXA_MCP_EMAIL && envConfig.NEXA_MCP_PASSWORD)) {
          const [statusRes, progressRes] = await Promise.all([
            requestBackend("/api/interviews/status", { method: "GET", requireAuth: true }),
            requestBackend("/api/dsa/progress", { method: "GET", requireAuth: true }),
          ]);
          totalLatencyMs += statusRes.latencyMs + progressRes.latencyMs;

          const aiConfigured = Boolean(statusRes.data?.data?.aiConfigured);
          const dsaProgress = progressRes.data?.data || {};
          aiSimulationEngine = aiConfigured
            ? "configured (gemini_active)"
            : "unavailable (GEMINI_API_KEY missing — sample questions only)";
          dsaExecutionEngine = dsaProgress.executionReady
            ? "ready (judge0_enabled_and_approved)"
            : `disabled (executionEnabled=${Boolean(dsaProgress.executionEnabled)}, securityApproved=${Boolean(dsaProgress.securityApproved)}, runnerConfigured=${Boolean(dsaProgress.runnerConfigured)})`;
        }

        return {
          status: "healthy",
          database: healthData.database,
          apiLatencyMs: healthRes.latencyMs,
          totalProbeLatencyMs: totalLatencyMs,
          timestamp: new Date().toISOString(),
          services: {
            expressApi: "reachable",
            postgresql: healthData.database,
            aiSimulationEngine,
            dsaExecutionEngine,
          },
        };
      }

      case "nexa_export_interview_report": {
        const interviewId = assertUuid(args.interviewId, "interviewId");
        const format = String(args.format || "json").trim().toLowerCase();
        if (!ALLOWED_REPORT_FORMATS.has(format)) {
          throw new McpToolError("VALIDATION_ERROR", "format must be 'json' or 'markdown'.", {
            rpcCode: -32602,
          });
        }

        const reportRes = await requestBackend(`/api/interviews/${interviewId}/report`, {
          method: "POST",
          body: {},
          requireAuth: true,
        });

        const report = reportRes.data?.data;
        const summary = report?.summary;
        if (!isPlainObject(report) || !isPlainObject(summary)) {
          throw new McpToolError("BACKEND_UNAVAILABLE", "Invalid interview report response from backend.", {
            rpcCode: -32006,
          });
        }

        if (format === "markdown") {
          const scoreLine =
            summary.overallScore !== null && summary.overallScore !== undefined
              ? `${summary.overallScore}/100 (across ${summary.aiEvaluatedCount || 0} AI-evaluated answers)`
              : `Unavailable (0 AI-evaluated answers; ${summary.excludedCount || 0} excluded)`;
          const questionsMd = (summary.questionsFeedback || [])
            .map((item) => {
              const qStatus =
                item.evaluationStatus === "unavailable"
                  ? "Evaluation Unavailable (Practice metrics only)"
                  : item.evaluationSource === "ai" && item.evaluationStatus === "completed"
                  ? `AI Score: ${item.scores?.overall ?? "N/A"}/100`
                  : "Legacy, unverified (excluded from average)";
              return `### Q${item.position}: ${item.category || "General"} (${qStatus})\n${item.questionText}\n`;
            })
            .join("\n");

          const md = [
            `# ${summary.reportTitle || "NEXA AI Interview Report"}`,
            `- **Candidate:** ${summary.candidateName || "Unknown"}`,
            `- **Target Role:** ${summary.targetRole || "N/A"} (${summary.difficulty || "N/A"})`,
            `- **AI-Verified Overall Score:** ${scoreLine}`,
            `- **Generated At:** ${summary.generatedAt || report.generated_at || ""}`,
            "",
            questionsMd,
            `> ${summary.disclaimer || "Practice feedback generated by AI. Not a hiring decision."}`,
          ].join("\n");

          return {
            format: "markdown",
            reportId: report.id,
            interviewId,
            content: md,
            meta: {
              apiLatencyMs: reportRes.latencyMs,
              endpoint: `/api/interviews/${interviewId}/report`,
              timestamp: new Date().toISOString(),
            },
          };
        }

        return {
          format: "json",
          reportId: report.id,
          interviewId,
          summary,
          meta: {
            apiLatencyMs: reportRes.latencyMs,
            endpoint: `/api/interviews/${interviewId}/report`,
            timestamp: new Date().toISOString(),
          },
        };
      }

      default:
        throw new McpToolError("UNKNOWN_TOOL", `Unknown tool: ${name}`, { rpcCode: -32601 });
    }
  };

  const handleRpcMessage = async (request) => {
    if (!isPlainObject(request)) {
      return null;
    }

    const { id, method, params } = request;

    if (method === "notifications/initialized") {
      return null;
    }

    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "nexa-ai-mcp", version: "2.0.0" },
        },
      };
    }

    if (method === "tools/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: { tools: TOOLS },
      };
    }

    if (method === "tools/call") {
      const { name, arguments: toolArgs = {} } = params || {};
      try {
        const output = await handleToolCall(name, toolArgs);
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify(output, null, 2),
              },
            ],
          },
        };
      } catch (err) {
        const toolErr =
          err instanceof McpToolError
            ? err
            : new McpToolError("INTERNAL_ERROR", redactSensitive(err?.message || "Internal Tool Execution Error"));
        return {
          jsonrpc: "2.0",
          id,
          error: {
            code: toolErr.rpcCode,
            message: `[${toolErr.errorCode}] ${toolErr.message}`,
            data: {
              errorCode: toolErr.errorCode,
              statusCode: toolErr.statusCode,
              backendCode: toolErr.backendCode,
              apiLatencyMs: toolErr.apiLatencyMs,
            },
          },
        };
      }
    }

    if (id !== undefined) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32601,
          message: `Method '${method}' not found`,
        },
      };
    }

    return null;
  };

  return {
    TOOLS,
    handleToolCall,
    handleRpcMessage,
  };
};

// ── 4. JSON-RPC STDIO Protocol Loop (CLI entrypoint only) ──
if (require.main === module) {
  const ctx = createMcpContext();
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false,
  });

  rl.on("line", async (line) => {
    if (!line || !line.trim()) return;

    let request;
    try {
      request = JSON.parse(line);
    } catch {
      process.stderr.write("Invalid JSON-RPC frame received on stdin.\n");
      return;
    }

    const response = await ctx.handleRpcMessage(request);
    if (response) {
      process.stdout.write(JSON.stringify(response) + "\n");
    }
  });

  process.stderr.write("NEXA AI MCP Server v2.0.0 initialized on STDIO transport.\n");
}

module.exports = {
  TOOLS,
  McpToolError,
  redactSensitive,
  createMcpContext,
};
