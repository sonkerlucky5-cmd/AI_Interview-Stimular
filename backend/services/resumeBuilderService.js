const { GoogleGenerativeAI } = require("@google/generative-ai");
const { env } = require("../config/env");
const ApiError = require("../utils/ApiError");

const MAX_RESUME_DATA_BYTES = 50 * 1024;
const ALLOWED_TEMPLATES = new Set(["classic", "modern", "compact"]);
const ALLOWED_TOP_LEVEL_FIELDS = new Set(["title", "template", "data"]);
const ALLOWED_DATA_FIELDS = new Set([
  "personal",
  "summary",
  "experience",
  "projects",
  "education",
  "skills",
  "certifications",
]);
const ALLOWED_PERSONAL_FIELDS = new Set(["name", "email", "phone", "location", "links"]);
const ALLOWED_EXPERIENCE_FIELDS = new Set(["company", "role", "start", "end", "bullets"]);
const ALLOWED_PROJECT_FIELDS = new Set(["name", "tech", "bullets"]);
const ALLOWED_EDUCATION_FIELDS = new Set(["school", "institution", "degree", "field", "start", "end", "year", "details"]);
const ALLOWED_CERT_FIELDS = new Set(["name", "issuer", "year"]);
const ALLOWED_IMPROVE_FIELDS = new Set(["kind", "text", "targetRole"]);

let defaultGenAI = null;
if (env.GEMINI_API_KEY && env.GEMINI_API_KEY !== "your_gemini_api_key_here") {
  try {
    defaultGenAI = new GoogleGenerativeAI(env.GEMINI_API_KEY);
  } catch {
    defaultGenAI = null;
  }
}

const isPlainObject = (val) => Boolean(val) && typeof val === "object" && !Array.isArray(val);

const assertAllowedKeys = (obj, allowedSet, contextLabel) => {
  for (const key of Object.keys(obj)) {
    if (!allowedSet.has(key)) {
      throw new ApiError(400, `Unexpected field "${key}" in ${contextLabel}.`, "UNEXPECTED_FIELDS");
    }
  }
};

const sanitizeString = (value, fieldLabel, maxLen) => {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") {
    throw new ApiError(400, `${fieldLabel} must be a string.`, "INVALID_FIELD_TYPE");
  }
  const cleaned = value
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<\/?[a-z!][^>]*>/gi, "")
    .trim();

  if (cleaned.length > maxLen) {
    throw new ApiError(400, `${fieldLabel} exceeds max length of ${maxLen} characters.`, "FIELD_TOO_LONG");
  }
  return cleaned;
};

const sanitizeStringArray = (value, fieldLabel, { maxItems, maxItemLen, keepEmpty = false }) => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new ApiError(400, `${fieldLabel} must be an array.`, "INVALID_FIELD_TYPE");
  }
  if (value.length > maxItems) {
    throw new ApiError(400, `${fieldLabel} exceeds maximum of ${maxItems} items.`, "TOO_MANY_ITEMS");
  }
  const result = [];
  for (let i = 0; i < value.length; i += 1) {
    const cleaned = sanitizeString(value[i], `${fieldLabel}[${i}]`, maxItemLen);
    if (keepEmpty || cleaned.length > 0) {
      result.push(cleaned);
    }
  }
  return result;
};

const normalizePersonal = (raw) => {
  if (raw === undefined || raw === null) {
    return { name: "", email: "", phone: "", location: "", links: [] };
  }
  if (!isPlainObject(raw)) {
    throw new ApiError(400, "personal must be an object.", "INVALID_FIELD_TYPE");
  }
  assertAllowedKeys(raw, ALLOWED_PERSONAL_FIELDS, "personal");
  const links = sanitizeStringArray(raw.links, "personal.links", { maxItems: 10, maxItemLen: 300 });
  for (const link of links) {
    if (/^\s*(javascript|data|vbscript):/i.test(link)) {
      throw new ApiError(400, "Unsafe URL scheme in personal.links.", "UNSAFE_LINK");
    }
  }
  return {
    name: sanitizeString(raw.name, "personal.name", 120),
    email: sanitizeString(raw.email, "personal.email", 160),
    phone: sanitizeString(raw.phone, "personal.phone", 60),
    location: sanitizeString(raw.location, "personal.location", 120),
    links,
  };
};

const normalizeExperience = (raw) => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new ApiError(400, "experience must be an array.", "INVALID_FIELD_TYPE");
  }
  if (raw.length > 25) {
    throw new ApiError(400, "experience exceeds maximum of 25 entries.", "TOO_MANY_ITEMS");
  }
  return raw.map((item, idx) => {
    if (!isPlainObject(item)) {
      throw new ApiError(400, `experience[${idx}] must be an object.`, "INVALID_FIELD_TYPE");
    }
    assertAllowedKeys(item, ALLOWED_EXPERIENCE_FIELDS, `experience[${idx}]`);
    return {
      company: sanitizeString(item.company, `experience[${idx}].company`, 140),
      role: sanitizeString(item.role, `experience[${idx}].role`, 140),
      start: sanitizeString(item.start, `experience[${idx}].start`, 50),
      end: sanitizeString(item.end, `experience[${idx}].end`, 50),
      bullets: sanitizeStringArray(item.bullets, `experience[${idx}].bullets`, {
        maxItems: 15,
        maxItemLen: 600,
      }),
    };
  });
};

const normalizeProjects = (raw) => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new ApiError(400, "projects must be an array.", "INVALID_FIELD_TYPE");
  }
  if (raw.length > 20) {
    throw new ApiError(400, "projects exceeds maximum of 20 entries.", "TOO_MANY_ITEMS");
  }
  return raw.map((item, idx) => {
    if (!isPlainObject(item)) {
      throw new ApiError(400, `projects[${idx}] must be an object.`, "INVALID_FIELD_TYPE");
    }
    assertAllowedKeys(item, ALLOWED_PROJECT_FIELDS, `projects[${idx}]`);
    return {
      name: sanitizeString(item.name, `projects[${idx}].name`, 140),
      tech: sanitizeString(item.tech, `projects[${idx}].tech`, 250),
      bullets: sanitizeStringArray(item.bullets, `projects[${idx}].bullets`, {
        maxItems: 15,
        maxItemLen: 600,
      }),
    };
  });
};

const normalizeEducation = (raw) => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new ApiError(400, "education must be an array.", "INVALID_FIELD_TYPE");
  }
  if (raw.length > 15) {
    throw new ApiError(400, "education exceeds maximum of 15 entries.", "TOO_MANY_ITEMS");
  }
  return raw
    .map((item, idx) => {
      if (typeof item === "string") {
        return sanitizeString(item, `education[${idx}]`, 240);
      }
      if (!isPlainObject(item)) {
        throw new ApiError(400, `education[${idx}] must be a string or object.`, "INVALID_FIELD_TYPE");
      }
      assertAllowedKeys(item, ALLOWED_EDUCATION_FIELDS, `education[${idx}]`);
      return {
        school: sanitizeString(item.school ?? item.institution, `education[${idx}].school`, 160),
        degree: sanitizeString(item.degree, `education[${idx}].degree`, 160),
        field: sanitizeString(item.field, `education[${idx}].field`, 120),
        start: sanitizeString(item.start, `education[${idx}].start`, 40),
        end: sanitizeString(item.end ?? item.year, `education[${idx}].end`, 40),
        details: sanitizeString(item.details, `education[${idx}].details`, 240),
      };
    })
    .filter((item) => (typeof item === "string" ? item.length > 0 : Object.values(item).some(Boolean)));
};

const normalizeCertifications = (raw) => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new ApiError(400, "certifications must be an array.", "INVALID_FIELD_TYPE");
  }
  if (raw.length > 50) {
    throw new ApiError(400, "certifications exceeds maximum of 50 entries.", "TOO_MANY_ITEMS");
  }
  return raw
    .map((item, idx) => {
      if (typeof item === "string") {
        return sanitizeString(item, `certifications[${idx}]`, 180);
      }
      if (!isPlainObject(item)) {
        throw new ApiError(400, `certifications[${idx}] must be a string or object.`, "INVALID_FIELD_TYPE");
      }
      assertAllowedKeys(item, ALLOWED_CERT_FIELDS, `certifications[${idx}]`);
      return {
        name: sanitizeString(item.name, `certifications[${idx}].name`, 140),
        issuer: sanitizeString(item.issuer, `certifications[${idx}].issuer`, 120),
        year: sanitizeString(item.year, `certifications[${idx}].year`, 30),
      };
    })
    .filter((item) => (typeof item === "string" ? item.length > 0 : Object.values(item).some(Boolean)));
};

const normalizeResumeData = (rawData) => {
  if (rawData === undefined || rawData === null) {
    return {
      personal: normalizePersonal(undefined),
      summary: "",
      experience: [],
      projects: [],
      education: [],
      skills: [],
      certifications: [],
    };
  }
  if (!isPlainObject(rawData)) {
    throw new ApiError(400, "data must be a JSON object.", "INVALID_FIELD_TYPE");
  }
  assertAllowedKeys(rawData, ALLOWED_DATA_FIELDS, "data");

  const normalized = {
    personal: normalizePersonal(rawData.personal),
    summary: sanitizeString(rawData.summary, "data.summary", 2500),
    experience: normalizeExperience(rawData.experience),
    projects: normalizeProjects(rawData.projects),
    education: normalizeEducation(rawData.education),
    skills: sanitizeStringArray(rawData.skills, "data.skills", { maxItems: 100, maxItemLen: 80 }),
    certifications: normalizeCertifications(rawData.certifications),
  };

  if (Buffer.byteLength(JSON.stringify(normalized), "utf8") > MAX_RESUME_DATA_BYTES) {
    throw new ApiError(413, "Resume data exceeds 50 KB maximum size.", "PAYLOAD_TOO_LARGE");
  }

  return normalized;
};

const validateAndSanitizeDocumentPayload = (body, { existing = null } = {}) => {
  if (!isPlainObject(body)) {
    throw new ApiError(400, "Request body must be a JSON object.", "INVALID_PAYLOAD");
  }
  assertAllowedKeys(body, ALLOWED_TOP_LEVEL_FIELDS, "request body");

  if (Buffer.byteLength(JSON.stringify(body), "utf8") > MAX_RESUME_DATA_BYTES) {
    throw new ApiError(413, "Resume payload exceeds 50 KB maximum size.", "PAYLOAD_TOO_LARGE");
  }

  let title;
  if (Object.hasOwn(body, "title")) {
    title = sanitizeString(body.title, "title", 160);
    if (!title) {
      throw new ApiError(400, "Resume title cannot be empty.", "INVALID_TITLE");
    }
  } else {
    title = existing?.title || "Untitled Resume";
  }

  let template;
  if (Object.hasOwn(body, "template")) {
    template = sanitizeString(body.template, "template", 32).toLowerCase();
    if (!ALLOWED_TEMPLATES.has(template)) {
      throw new ApiError(400, "Template must be classic, modern, or compact.", "INVALID_TEMPLATE");
    }
  } else {
    template = existing?.template || "classic";
  }

  const data = Object.hasOwn(body, "data")
    ? normalizeResumeData(body.data)
    : normalizeResumeData(existing?.data);

  return { title, template, data };
};

const renderResumeToPlainText = (doc) => {
  const data = normalizeResumeData(doc?.data || {});
  const lines = [];

  const headerName = data.personal.name || doc?.title || "";
  if (headerName) lines.push(headerName);

  const contactParts = [
    data.personal.email,
    data.personal.phone,
    data.personal.location,
    ...data.personal.links,
  ].filter(Boolean);
  if (contactParts.length > 0) {
    lines.push(contactParts.join(" | "));
  }

  if (data.summary) {
    lines.push("", "SUMMARY", data.summary);
  }

  if (data.skills.length > 0) {
    lines.push("", "SKILLS", data.skills.join(", "));
  }

  if (data.experience.length > 0) {
    lines.push("", "EXPERIENCE");
    for (const exp of data.experience) {
      const titleLine = [exp.role, exp.company].filter(Boolean).join(" at ");
      const dates = [exp.start, exp.end].filter(Boolean).join(" - ");
      const heading = [titleLine, dates ? `(${dates})` : ""].filter(Boolean).join(" ");
      if (heading) lines.push(heading);
      for (const b of exp.bullets) {
        lines.push(`- ${b}`);
      }
    }
  }

  if (data.projects.length > 0) {
    lines.push("", "PROJECTS");
    for (const proj of data.projects) {
      const heading = [proj.name, proj.tech ? `[${proj.tech}]` : ""].filter(Boolean).join(" ");
      if (heading) lines.push(heading);
      for (const b of proj.bullets) {
        lines.push(`- ${b}`);
      }
    }
  }

  if (data.education.length > 0) {
    lines.push("", "EDUCATION");
    for (const edu of data.education) {
      if (typeof edu === "string") {
        lines.push(`- ${edu}`);
      } else {
        const degreeLine = [edu.degree, edu.field].filter(Boolean).join(" in ");
        const dates = [edu.start, edu.end].filter(Boolean).join(" - ");
        const parts = [degreeLine, edu.school, dates ? `(${dates})` : "", edu.details].filter(Boolean);
        if (parts.length > 0) lines.push(`- ${parts.join(" - ")}`);
      }
    }
  }

  if (data.certifications.length > 0) {
    lines.push("", "CERTIFICATIONS");
    for (const cert of data.certifications) {
      if (typeof cert === "string") {
        lines.push(`- ${cert}`);
      } else {
        const parts = [cert.name, cert.issuer, cert.year].filter(Boolean);
        if (parts.length > 0) lines.push(`- ${parts.join(" - ")}`);
      }
    }
  }

  return lines.join("\n").trim();
};

const LEAD_PHRASE_REPLACEMENTS = [
  [/^i\s+was\s+responsible\s+for\s+/i, "Owned "],
  [/^responsible\s+for\s+/i, "Owned "],
  [/^worked\s+on\s+building\s+/i, "Engineered "],
  [/^worked\s+on\s+developing\s+/i, "Engineered "],
  [/^worked\s+on\s+/i, "Engineered "],
  [/^worked\s+with\s+/i, "Collaborated using "],
  [/^helped\s+with\s+/i, "Contributed to "],
  [/^helped\s+to\s+/i, "Supported efforts to "],
  [/^helped\s+/i, "Supported "],
  [/^assisted\s+(?:with|in)\s+/i, "Supported "],
  [/^participated\s+in\s+/i, "Contributed to "],
  [/^tasked\s+with\s+/i, "Delivered "],
  [/^did\s+/i, "Executed "],
  [/^made\s+/i, "Developed "],
  [/^built\s+/i, "Architected and built "],
  [/^created\s+/i, "Designed and implemented "],
  [/^fixed\s+/i, "Resolved "],
  [/^improved\s+/i, "Optimized "],
  [/^managed\s+/i, "Led "],
  [/^handled\s+/i, "Coordinated "],
  [/^used\s+/i, "Leveraged "],
  [/^wrote\s+/i, "Authored "],
  [/^tested\s+/i, "Validated "],
];

const rephraseDeterministically = ({ kind, text, targetRole }) => {
  let out = text.replace(/\s+/g, " ").trim();

  if (kind === "summary") {
    out = out
      .replace(/^(?:hello,?\s*)?(?:my name is\s+[^.]+?\.\s*)/i, "")
      .replace(/^i\s+am\s+(?:a|an)\s+/i, "")
      .replace(/^i['’]m\s+(?:a|an)\s+/i, "")
      .replace(/^i\s+have\s+experience\s+(?:in|with)\s+/i, "Experienced in ")
      .replace(/^looking\s+for\s+(?:a\s+)?(?:role|position)\s+(?:as|in)\s+/i, "Focused on ")
      .replace(/\bi\s+worked\s+on\b/gi, "experienced in")
      .replace(/\bi\s+know\b/gi, "proficient in")
      .replace(/\bgood\s+at\b/gi, "proficient in")
      .trim();

    if (out.length > 0) {
      out = out.charAt(0).toUpperCase() + out.slice(1);
      if (!/[.!?]$/.test(out)) out += ".";
    }
    if (targetRole && !out.toLowerCase().includes(targetRole.toLowerCase())) {
      out = `${targetRole} candidate — ${out.charAt(0).toLowerCase()}${out.slice(1)}`;
    }
    return out;
  }

  for (const [pattern, replacement] of LEAD_PHRASE_REPLACEMENTS) {
    if (pattern.test(out)) {
      out = out.replace(pattern, replacement);
      break;
    }
  }

  if (out.length > 0) {
    out = out.charAt(0).toUpperCase() + out.slice(1);
    out = out.replace(/\.+$/, "");
  }
  return out;
};

const validateImprovePayload = (body) => {
  if (!isPlainObject(body)) {
    throw new ApiError(400, "Request body must be a JSON object.", "INVALID_PAYLOAD");
  }
  assertAllowedKeys(body, ALLOWED_IMPROVE_FIELDS, "improve request");

  const kind = sanitizeString(body.kind || "bullet", "kind", 20).toLowerCase();
  if (kind !== "bullet" && kind !== "summary") {
    throw new ApiError(400, 'kind must be "bullet" or "summary".', "INVALID_IMPROVE_KIND");
  }

  const text = sanitizeString(body.text, "text", 2000);
  if (!text) {
    throw new ApiError(400, "text is required for improvement.", "MISSING_TEXT");
  }

  const targetRole = sanitizeString(body.targetRole, "targetRole", 120);
  return { kind, text, targetRole };
};

const improveResumeText = async ({ kind, text, targetRole = "", geminiClient = defaultGenAI }) => {
  const inputTokensEst = Math.max(1, Math.ceil((text.length + targetRole.length) / 4));

  if (geminiClient) {
    try {
      const model = geminiClient.getGenerativeModel({ model: "gemini-2.5-flash" });
      const prompt = [
        `You are an ATS resume editor improving a single ${kind} for a candidate${targetRole ? ` targeting the role "${targetRole}"` : ""}.`,
        "STRICT RULES:",
        "- ONLY rephrase the provided text using strong action verbs and concise ATS-friendly wording.",
        "- NEVER invent, assume, or add new facts, numbers, percentages, metrics, employers, job titles, tools, or timeframes.",
        "- Preserve every factual detail from the input text accurately.",
        '- Return ONLY valid JSON in this exact format: {"improvedText": "..."}',
        "",
        `Original ${kind}:`,
        text,
      ].join("\n");

      const response = await model.generateContent(prompt);
      const rawText = response?.response?.text?.() || "";
      const cleanJson = rawText.replace(/```json/gi, "").replace(/```/g, "").trim();
      const parsed = JSON.parse(cleanJson);
      const improved = sanitizeString(parsed?.improvedText, "improvedText", 2200);

      if (improved) {
        const usage = response?.response?.usageMetadata;
        return {
          improvedText: improved,
          source: "gemini-2.5-flash",
          provider: "google",
          model: "gemini-2.5-flash",
          inputTokens: usage?.promptTokenCount || inputTokensEst,
          outputTokens: usage?.candidatesTokenCount || Math.max(1, Math.ceil(improved.length / 4)),
        };
      }
    } catch {
      // Fall back cleanly to deterministic rephraser without logging user resume text
    }
  }

  const improvedText = rephraseDeterministically({ kind, text, targetRole });
  return {
    improvedText,
    source: "deterministic_fallback",
    provider: "fallback",
    model: "deterministic_rephraser_v1",
    inputTokens: inputTokensEst,
    outputTokens: Math.max(1, Math.ceil(improvedText.length / 4)),
  };
};

module.exports = {
  MAX_RESUME_DATA_BYTES,
  ALLOWED_TEMPLATES,
  normalizeResumeData,
  validateAndSanitizeDocumentPayload,
  renderResumeToPlainText,
  validateImprovePayload,
  rephraseDeterministically,
  improveResumeText,
};
