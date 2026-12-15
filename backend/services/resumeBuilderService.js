const { GoogleGenerativeAI } = require("@google/generative-ai");
const { env } = require("../config/env");
const ApiError = require("../utils/ApiError");
const { generateContentWithTimeout, DEFAULT_GEMINI_TIMEOUT_MS } = require("../utils/geminiTimeout");

const MAX_RESUME_DATA_BYTES = 50 * 1024;
const ALLOWED_TEMPLATES = new Set(["professional", "classic", "modern", "compact", "fresher"]);
const DEFAULT_TEMPLATE = "professional";
const ALLOWED_TOP_LEVEL_FIELDS = new Set(["title", "template", "data"]);
const ALLOWED_DATA_FIELDS = new Set([
  "personal",
  "summary",
  "experience",
  "projects",
  "education",
  "skills",
  "certifications",
  "design",
]);
const ALLOWED_DESIGN_FIELDS = new Set([
  "preset",
  "accent",
  "fontPair",
  "bodySize",
  "lineHeight",
  "margin",
  "density",
  "headingStyle",
  "bulletStyle",
  "nameAlign",
  "nameSize",
  "sectionOrder",
  "atsMode",
]);
const STANDARD_SECTIONS = [
  "summary",
  "skills",
  "experience",
  "projects",
  "education",
  "certifications",
];
const STANDARD_SECTION_SET = new Set(STANDARD_SECTIONS);
const ALLOWED_DESIGN_PRESETS = new Set([
  "executive-editorial",
  "broadsheet",
  "emerald-slate",
  "cobalt-brief",
  "senior-ledger",
  "campus-breeze",
  "classic-monochrome",
]);
const ALLOWED_FONT_PAIRS = new Set([
  "editorial-serif",
  "modern-sans",
  "humanist-sans",
  "technical-grotesk",
  "newspaper-mix",
  "classic-office",
]);
const ALLOWED_DENSITIES = new Set(["compact", "normal", "airy"]);
const ALLOWED_HEADING_STYLES = new Set(["underline", "rule", "caps", "bar"]);
const ALLOWED_BULLET_STYLES = new Set(["dot", "dash", "square"]);
const ALLOWED_NAME_ALIGNS = new Set(["left", "center"]);
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

const DEFAULT_DESIGN_SETTINGS = {
  preset: "classic-monochrome",
  accent: "#111827",
  fontPair: "humanist-sans",
  bodySize: 10.5,
  lineHeight: 1.38,
  margin: 15,
  density: "normal",
  headingStyle: "underline",
  bulletStyle: "dot",
  nameAlign: "center",
  nameSize: 24,
  sectionOrder: [...STANDARD_SECTIONS],
  atsMode: true,
};
const ALLOWED_PERSONAL_FIELDS = new Set(["name", "headline", "email", "phone", "location", "links"]);
const ALLOWED_EXPERIENCE_FIELDS = new Set(["company", "role", "location", "start", "end", "bullets"]);
const ALLOWED_PROJECT_FIELDS = new Set(["name", "tech", "bullets"]);
const ALLOWED_EDUCATION_FIELDS = new Set(["school", "institution", "degree", "field", "location", "start", "end", "year", "details"]);
const ALLOWED_CERT_FIELDS = new Set(["name", "issuer", "year"]);
const ALLOWED_SKILL_GROUP_FIELDS = new Set(["category", "items"]);
const ALLOWED_IMPROVE_FIELDS = new Set(["kind", "text", "targetRole"]);
const ALLOWED_KEYWORD_CHECK_FIELDS = new Set(["jobDescription", "data"]);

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
    return { name: "", headline: "", email: "", phone: "", location: "", links: [] };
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
    headline: sanitizeString(raw.headline, "personal.headline", 160),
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
      location: sanitizeString(item.location, `experience[${idx}].location`, 120),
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
      const institution = sanitizeString(
        item.institution !== undefined && item.institution !== null && item.institution !== ""
          ? item.institution
          : item.school,
        `education[${idx}].institution`,
        160
      );
      return {
        school: institution,
        institution,
        degree: sanitizeString(item.degree, `education[${idx}].degree`, 160),
        field: sanitizeString(item.field, `education[${idx}].field`, 120),
        location: sanitizeString(item.location, `education[${idx}].location`, 120),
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

/**
 * Normalizes data.skills supporting both flat string arrays and grouped [{ category, items[] }] objects.
 */
const normalizeSkills = (raw) => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new ApiError(400, "data.skills must be an array.", "INVALID_FIELD_TYPE");
  }
  if (raw.length === 0) return [];

  const firstObjIdx = raw.findIndex((item) => isPlainObject(item));
  if (firstObjIdx === -1) {
    return sanitizeStringArray(raw, "data.skills", { maxItems: 100, maxItemLen: 80 });
  }

  if (raw.some((item) => !isPlainObject(item))) {
    throw new ApiError(400, "data.skills cannot mix flat strings and category objects.", "INVALID_FIELD_TYPE");
  }
  if (raw.length > 25) {
    throw new ApiError(400, "data.skills exceeds maximum of 25 skill categories.", "TOO_MANY_ITEMS");
  }

  let totalItems = 0;
  const normalizedGroups = [];
  for (let i = 0; i < raw.length; i += 1) {
    const group = raw[i];
    assertAllowedKeys(group, ALLOWED_SKILL_GROUP_FIELDS, `data.skills[${i}]`);
    const category = sanitizeString(group.category, `data.skills[${i}].category`, 80);
    const items = sanitizeStringArray(group.items, `data.skills[${i}].items`, {
      maxItems: 50,
      maxItemLen: 80,
    });
    totalItems += items.length;
    if (totalItems > 150) {
      throw new ApiError(400, "data.skills exceeds maximum of 150 total skill items.", "TOO_MANY_ITEMS");
    }
    if (category || items.length > 0) {
      normalizedGroups.push({ category, items });
    }
  }
  return normalizedGroups;
};

const validateNumberRange = (val, fieldLabel, min, max) => {
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new ApiError(400, `${fieldLabel} must be a finite number.`, "INVALID_FIELD_TYPE");
  }
  if (val < min || val > max) {
    throw new ApiError(400, `${fieldLabel} must be between ${min} and ${max}.`, "INVALID_DESIGN_VALUE");
  }
  return Math.round(val * 100) / 100;
};

const validateEnumField = (val, fieldLabel, allowedSet) => {
  const cleaned = sanitizeString(val, fieldLabel, 64).toLowerCase();
  if (!allowedSet.has(cleaned)) {
    throw new ApiError(400, `Invalid ${fieldLabel}: "${cleaned || ""}".`, "INVALID_DESIGN_VALUE");
  }
  return cleaned;
};

const normalizeDesign = (rawDesign) => {
  if (rawDesign === undefined || rawDesign === null) return undefined;
  if (!isPlainObject(rawDesign)) {
    throw new ApiError(400, "data.design must be a JSON object.", "INVALID_FIELD_TYPE");
  }
  assertAllowedKeys(rawDesign, ALLOWED_DESIGN_FIELDS, "data.design");

  const preset = Object.hasOwn(rawDesign, "preset")
    ? validateEnumField(rawDesign.preset, "data.design.preset", ALLOWED_DESIGN_PRESETS)
    : DEFAULT_DESIGN_SETTINGS.preset;

  const accentRaw = Object.hasOwn(rawDesign, "accent")
    ? sanitizeString(rawDesign.accent, "data.design.accent", 16)
    : DEFAULT_DESIGN_SETTINGS.accent;
  if (!HEX_COLOR_RE.test(accentRaw)) {
    throw new ApiError(400, "data.design.accent must be a valid 6-digit hex color (#rrggbb).", "INVALID_DESIGN_VALUE");
  }

  const fontPair = Object.hasOwn(rawDesign, "fontPair")
    ? validateEnumField(rawDesign.fontPair, "data.design.fontPair", ALLOWED_FONT_PAIRS)
    : DEFAULT_DESIGN_SETTINGS.fontPair;

  const bodySize = Object.hasOwn(rawDesign, "bodySize")
    ? validateNumberRange(rawDesign.bodySize, "data.design.bodySize", 9, 11.5)
    : DEFAULT_DESIGN_SETTINGS.bodySize;

  const lineHeight = Object.hasOwn(rawDesign, "lineHeight")
    ? validateNumberRange(rawDesign.lineHeight, "data.design.lineHeight", 1.15, 1.6)
    : DEFAULT_DESIGN_SETTINGS.lineHeight;

  const margin = Object.hasOwn(rawDesign, "margin")
    ? validateNumberRange(rawDesign.margin, "data.design.margin", 12, 24)
    : DEFAULT_DESIGN_SETTINGS.margin;

  const density = Object.hasOwn(rawDesign, "density")
    ? validateEnumField(rawDesign.density, "data.design.density", ALLOWED_DENSITIES)
    : DEFAULT_DESIGN_SETTINGS.density;

  const headingStyle = Object.hasOwn(rawDesign, "headingStyle")
    ? validateEnumField(rawDesign.headingStyle, "data.design.headingStyle", ALLOWED_HEADING_STYLES)
    : DEFAULT_DESIGN_SETTINGS.headingStyle;

  const bulletStyle = Object.hasOwn(rawDesign, "bulletStyle")
    ? validateEnumField(rawDesign.bulletStyle, "data.design.bulletStyle", ALLOWED_BULLET_STYLES)
    : DEFAULT_DESIGN_SETTINGS.bulletStyle;

  const nameAlign = Object.hasOwn(rawDesign, "nameAlign")
    ? validateEnumField(rawDesign.nameAlign, "data.design.nameAlign", ALLOWED_NAME_ALIGNS)
    : DEFAULT_DESIGN_SETTINGS.nameAlign;

  const nameSize = Object.hasOwn(rawDesign, "nameSize")
    ? validateNumberRange(rawDesign.nameSize, "data.design.nameSize", 22, 34)
    : DEFAULT_DESIGN_SETTINGS.nameSize;

  let sectionOrder = [...DEFAULT_DESIGN_SETTINGS.sectionOrder];
  if (Object.hasOwn(rawDesign, "sectionOrder")) {
    if (!Array.isArray(rawDesign.sectionOrder)) {
      throw new ApiError(400, "data.design.sectionOrder must be an array.", "INVALID_FIELD_TYPE");
    }
    if (rawDesign.sectionOrder.length !== STANDARD_SECTIONS.length) {
      throw new ApiError(
        400,
        "data.design.sectionOrder must contain all 6 standard sections exactly once.",
        "INVALID_DESIGN_VALUE"
      );
    }
    const cleanedOrder = rawDesign.sectionOrder.map((sec, idx) =>
      sanitizeString(sec, `data.design.sectionOrder[${idx}]`, 32).toLowerCase()
    );
    const unique = new Set(cleanedOrder);
    if (unique.size !== STANDARD_SECTIONS.length || cleanedOrder.some((s) => !STANDARD_SECTION_SET.has(s))) {
      throw new ApiError(
        400,
        "data.design.sectionOrder must be a permutation of summary, skills, experience, projects, education, certifications.",
        "INVALID_DESIGN_VALUE"
      );
    }
    sectionOrder = cleanedOrder;
  }

  let atsMode = DEFAULT_DESIGN_SETTINGS.atsMode;
  if (Object.hasOwn(rawDesign, "atsMode")) {
    if (typeof rawDesign.atsMode !== "boolean") {
      throw new ApiError(400, "data.design.atsMode must be a boolean.", "INVALID_FIELD_TYPE");
    }
    atsMode = rawDesign.atsMode;
  }

  return {
    preset,
    accent: accentRaw.toLowerCase(),
    fontPair,
    bodySize,
    lineHeight,
    margin,
    density,
    headingStyle,
    bulletStyle,
    nameAlign,
    nameSize,
    sectionOrder,
    atsMode,
  };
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
    skills: normalizeSkills(rawData.skills),
    certifications: normalizeCertifications(rawData.certifications),
  };

  if (Object.hasOwn(rawData, "design") && rawData.design !== undefined && rawData.design !== null) {
    normalized.design = normalizeDesign(rawData.design);
  }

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
      throw new ApiError(
        400,
        "Template must be professional, classic, modern, compact, or fresher.",
        "INVALID_TEMPLATE"
      );
    }
  } else {
    template = existing?.template || DEFAULT_TEMPLATE;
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
  if (data.personal.headline) lines.push(data.personal.headline);

  const contactParts = [
    data.personal.email,
    data.personal.phone,
    data.personal.location,
    ...data.personal.links,
  ].filter(Boolean);
  if (contactParts.length > 0) {
    lines.push(contactParts.join(" | "));
  }

  const sectionOrder = data.design?.sectionOrder || STANDARD_SECTIONS;

  for (const section of sectionOrder) {
    if (section === "summary" && data.summary) {
      lines.push("", "SUMMARY", data.summary);
    } else if (section === "skills" && data.skills.length > 0) {
      lines.push("", "SKILLS");
      if (typeof data.skills[0] === "string") {
        lines.push(data.skills.join(", "));
      } else {
        for (const group of data.skills) {
          const itemsText = group.items.join(", ");
          if (group.category && itemsText) {
            lines.push(`${group.category}: ${itemsText}`);
          } else if (itemsText) {
            lines.push(itemsText);
          } else if (group.category) {
            lines.push(group.category);
          }
        }
      }
    } else if (section === "experience" && data.experience.length > 0) {
      lines.push("", "EXPERIENCE");
      for (const exp of data.experience) {
        const companyPlace = [exp.company, exp.location].filter(Boolean).join(", ");
        const titleLine = [exp.role, companyPlace].filter(Boolean).join(" at ");
        const dates = [exp.start, exp.end].filter(Boolean).join(" - ");
        const heading = [titleLine, dates ? `(${dates})` : ""].filter(Boolean).join(" ");
        if (heading) lines.push(heading);
        for (const b of exp.bullets) {
          lines.push(`- ${b}`);
        }
      }
    } else if (section === "projects" && data.projects.length > 0) {
      lines.push("", "PROJECTS");
      for (const proj of data.projects) {
        const heading = [proj.name, proj.tech ? `[${proj.tech}]` : ""].filter(Boolean).join(" ");
        if (heading) lines.push(heading);
        for (const b of proj.bullets) {
          lines.push(`- ${b}`);
        }
      }
    } else if (section === "education" && data.education.length > 0) {
      lines.push("", "EDUCATION");
      for (const edu of data.education) {
        if (typeof edu === "string") {
          lines.push(`- ${edu}`);
        } else {
          const degreeLine = [edu.degree, edu.field].filter(Boolean).join(" in ");
          const schoolPlace = [edu.institution || edu.school, edu.location].filter(Boolean).join(", ");
          const dates = [edu.start, edu.end].filter(Boolean).join(" - ");
          const parts = [degreeLine, schoolPlace, dates ? `(${dates})` : "", edu.details].filter(Boolean);
          if (parts.length > 0) lines.push(`- ${parts.join(" - ")}`);
        }
      }
    } else if (section === "certifications" && data.certifications.length > 0) {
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

const improveResumeText = async ({
  kind,
  text,
  targetRole = "",
  geminiClient = defaultGenAI,
  timeoutMs = DEFAULT_GEMINI_TIMEOUT_MS,
}) => {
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

      const response = await generateContentWithTimeout(model, prompt, timeoutMs);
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

/**
 * Flattens flat or grouped skills into a deduplicated string array.
 */
const flattenSkillsList = (skills) => {
  if (!Array.isArray(skills)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of skills) {
    const items = typeof entry === "string" ? [entry] : Array.isArray(entry?.items) ? entry.items : [];
    for (const item of items) {
      const clean = typeof item === "string" ? item.trim() : "";
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        out.push(clean);
      }
    }
  }
  return out;
};

const validateKeywordCheckPayload = (body) => {
  if (!isPlainObject(body)) {
    throw new ApiError(400, "Request body must be a JSON object.", "INVALID_PAYLOAD");
  }
  assertAllowedKeys(body, ALLOWED_KEYWORD_CHECK_FIELDS, "keyword check request");

  const jobDescription = sanitizeString(body.jobDescription, "jobDescription", 20000);
  if (!jobDescription) {
    throw new ApiError(400, "jobDescription is required.", "MISSING_JOB_DESCRIPTION");
  }

  const data = Object.hasOwn(body, "data") && body.data !== undefined && body.data !== null
    ? normalizeResumeData(body.data)
    : null;

  return { jobDescription, data };
};

const SECTION_HEADING_PATTERNS = [
  { key: "summary", re: /^(?:professional\s+summary|career\s+summary|executive\s+summary|summary|profile|about(?:\s+me)?|objective)$/i },
  { key: "skills", re: /^(?:technical\s+skills|core\s+competencies|skills(?:\s*(?:&|and)\s*tools)?|technologies|tech\s+stack)$/i },
  { key: "experience", re: /^(?:work\s+experience|professional\s+experience|experience|employment(?:\s+history)?|internships?)$/i },
  { key: "projects", re: /^(?:personal\s+projects|key\s+projects|academic\s+projects|selected\s+projects|projects?)$/i },
  { key: "education", re: /^(?:education|academic\s+background|education\s*(?:&|and)\s*qualifications|qualifications?)$/i },
  { key: "certifications", re: /^(?:certifications?|licenses?\s*(?:&|and)\s*certifications?|certificates?)$/i },
];

const BULLET_LINE_RE = /^(?:[•●▪▫▸◦*-]|\u2022|\u25cf)\s+/;
const DATE_RANGE_RE = /(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+)?\b(?:19|20)\d{2}\b\s*(?:[-–—]|to)\s*(?:(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+)?\b(?:19|20)\d{2}\b|Present|Current|Ongoing)|(?:0?[1-9]|1[0-2])\/(?:19|20)\d{2}\s*(?:[-–—]|to)\s*(?:(?:0?[1-9]|1[0-2])\/(?:19|20)\d{2}|Present|Current)/i;

const matchSectionHeading = (line) => {
  const cleaned = line.replace(/^[\s•●▪*-]+|[:\-–—_\s]+$/g, "").trim();
  if (!cleaned || cleaned.length > 48) return null;
  for (const { key, re } of SECTION_HEADING_PATTERNS) {
    if (re.test(cleaned)) return key;
  }
  return null;
};

const clip = (str, maxLen) => String(str || "").trim().slice(0, maxLen);

const splitDateRange = (rawRange) => {
  const parts = String(rawRange || "").split(/\s*(?:[-–—]|\bto\b)\s*/i);
  return {
    start: clip(parts[0] || "", 50),
    end: clip(parts[1] || "", 50),
  };
};

const extractHeaderFromLines = (headerLines) => {
  const fullBlock = headerLines.join("\n");
  const emailMatch = fullBlock.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = fullBlock.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);

  const linkSet = new Set();
  const urlMatches = fullBlock.match(/(?:https?:\/\/[^\s|,;<>()]+|(?:linkedin\.com|github\.com|gitlab\.com|portfolio)[^\s|,;<>()]*)/gi) || [];
  for (const rawUrl of urlMatches) {
    const trimmed = rawUrl.replace(/[.,;)]+$/, "");
    if (!trimmed || /^\s*(javascript|data|vbscript):/i.test(trimmed)) continue;
    const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    if (linkSet.size < 10) linkSet.add(clip(normalizedUrl, 290));
  }

  const email = emailMatch ? clip(emailMatch[0], 160) : "";
  const phone = phoneMatch ? clip(phoneMatch[0].trim(), 60) : "";

  let name = "";
  let headline = "";
  let location = "";

  for (const rawLine of headerLines) {
    const line = rawLine.trim();
    if (!line) continue;
    const segments = line.split(/\s*[|•·]\s*/).map((s) => s.trim()).filter(Boolean);
    const nonContactSegments = segments.filter((seg) => {
      if (/@/.test(seg) || /https?:\/\/|(?:linkedin|github)\.com/i.test(seg)) return false;
      if (phone && seg.includes(phone)) return false;
      if (/^[+]?[\d\s()-]{7,}$/.test(seg)) return false;
      return true;
    });

    if (!name && nonContactSegments.length === 1 && !/@|\d/.test(line) && segments.length === 1 && line.length <= 70) {
      name = clip(line, 120);
      continue;
    }

    for (const seg of nonContactSegments) {
      if (!headline && seg.length > 4 && !/^[A-Za-z .'-]+,\s*[A-Za-z .'-]{2,15}$/.test(seg)) {
        headline = clip(seg, 160);
      } else if (!location && seg.length <= 60 && (/^[A-Za-z .'-]+,\s*[A-Za-z .'-]{2,20}$/.test(seg) || /\b(remote|india|usa|uk|ca|ny|tx|bangalore|bengaluru|delhi|mumbai|hyderabad|pune|london|austin|francisco)\b/i.test(seg))) {
        location = clip(seg, 120);
      }
    }
  }

  return {
    name,
    headline,
    email,
    phone,
    location,
    links: Array.from(linkSet),
  };
};

const parseSkillsFromSection = (lines, fallbackSkills) => {
  const grouped = [];
  const flat = [];

  for (const rawLine of lines) {
    const line = rawLine.replace(BULLET_LINE_RE, "").trim();
    if (!line) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx > 0 && colonIdx <= 48 && !/^https?:/i.test(line)) {
      const category = clip(line.slice(0, colonIdx), 80);
      const items = line
        .slice(colonIdx + 1)
        .split(/[,|•·]/)
        .map((s) => clip(s, 80))
        .filter(Boolean)
        .slice(0, 50);
      if (category && items.length > 0 && grouped.length < 25) {
        grouped.push({ category, items });
        continue;
      }
    }
    const splitItems = line
      .split(/[,|•·]/)
      .map((s) => clip(s, 80))
      .filter(Boolean);
    for (const item of splitItems) {
      if (flat.length < 100 && !flat.some((x) => x.toLowerCase() === item.toLowerCase())) {
        flat.push(item);
      }
    }
  }

  if (grouped.length > 0) {
    if (flat.length > 0 && grouped.length < 25) {
      grouped.push({ category: "Additional Skills", items: flat.slice(0, 50) });
    }
    return grouped;
  }

  if (flat.length > 0) {
    return flat;
  }

  return Array.isArray(fallbackSkills) ? fallbackSkills.slice(0, 100).map((s) => clip(s, 80)).filter(Boolean) : [];
};

const parseExperienceFromSection = (lines) => {
  const entries = [];
  let current = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (BULLET_LINE_RE.test(line)) {
      const bullet = clip(line.replace(BULLET_LINE_RE, ""), 580);
      if (bullet) {
        if (!current) {
          current = { role: "", company: "", location: "", start: "", end: "", bullets: [] };
        }
        if (current.bullets.length < 15) current.bullets.push(bullet);
      }
      continue;
    }

    const dateMatch = line.match(DATE_RANGE_RE);
    const hasNewHeaderSignal = Boolean(dateMatch) || !current || current.bullets.length > 0 || !current.company;
    if (hasNewHeaderSignal && (!current || current.bullets.length > 0 || dateMatch)) {
      if (current && (current.role || current.company || current.bullets.length > 0)) {
        entries.push(current);
      }
      const cleanHeader = dateMatch ? line.replace(dateMatch[0], "").replace(/[()|,\s]+$/g, "").trim() : line;
      const dates = dateMatch ? splitDateRange(dateMatch[0]) : { start: "", end: "" };
      let role = cleanHeader;
      let company = "";
      let location = "";

      const splitAt = cleanHeader.split(/\s+(?:at|@|[-–—|])\s+/i);
      if (splitAt.length >= 2) {
        role = clip(splitAt[0], 140);
        const restParts = splitAt.slice(1).join(" - ").split(",").map((s) => s.trim()).filter(Boolean);
        company = clip(restParts[0] || "", 140);
        location = clip(restParts.slice(1).join(", "), 120);
      } else {
        const commaParts = cleanHeader.split(",").map((s) => s.trim()).filter(Boolean);
        if (commaParts.length >= 2) {
          role = clip(commaParts[0], 140);
          company = clip(commaParts[1], 140);
          location = clip(commaParts.slice(2).join(", "), 120);
        } else {
          role = clip(cleanHeader, 140);
        }
      }

      current = { role, company, location, start: dates.start, end: dates.end, bullets: [] };
    } else if (current && !current.company) {
      const parts = line.split(",").map((s) => s.trim()).filter(Boolean);
      current.company = clip(parts[0] || line, 140);
      if (parts.length > 1 && !current.location) {
        current.location = clip(parts.slice(1).join(", "), 120);
      }
    } else if (current && current.bullets.length < 15) {
      current.bullets.push(clip(line, 580));
    }
  }

  if (current && (current.role || current.company || current.bullets.length > 0)) {
    entries.push(current);
  }
  return entries.slice(0, 25);
};

const parseProjectsFromSection = (lines) => {
  const entries = [];
  let current = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^(?:tech(?:\s+stack)?|technologies|tools|stack)\s*:/i.test(line)) {
      const tech = clip(line.replace(/^(?:tech(?:\s+stack)?|technologies|tools|stack)\s*:/i, ""), 240);
      if (current && tech) {
        current.tech = tech;
        continue;
      }
    }

    if (BULLET_LINE_RE.test(line)) {
      const bullet = clip(line.replace(BULLET_LINE_RE, ""), 580);
      if (bullet) {
        if (!current) current = { name: "", tech: "", bullets: [] };
        if (current.bullets.length < 15) current.bullets.push(bullet);
      }
      continue;
    }

    if (current && (current.name || current.bullets.length > 0)) {
      entries.push(current);
    }

    const bracketMatch = line.match(/^(.*?)\s*[\[(]([^\]()]{2,80})[\])]\s*$/);
    if (bracketMatch) {
      current = {
        name: clip(bracketMatch[1], 140),
        tech: clip(bracketMatch[2], 240),
        bullets: [],
      };
    } else {
      const pipeParts = line.split(/\s*\|\s*/);
      current = {
        name: clip(pipeParts[0], 140),
        tech: clip(pipeParts.slice(1).join(", "), 240),
        bullets: [],
      };
    }
  }

  if (current && (current.name || current.tech || current.bullets.length > 0)) {
    entries.push(current);
  }
  return entries.slice(0, 20);
};

const parseEducationFromSection = (lines) => {
  const entries = [];
  let current = null;

  for (const rawLine of lines) {
    const line = rawLine.replace(BULLET_LINE_RE, "").trim();
    if (!line) continue;

    const dateMatch = line.match(DATE_RANGE_RE);
    const singleYearMatch = !dateMatch && line.match(/\b(19|20)\d{2}\b/);
    const cleanText = dateMatch
      ? line.replace(dateMatch[0], "").replace(/[()|,\s]+$/g, "").trim()
      : singleYearMatch
      ? line.replace(singleYearMatch[0], "").replace(/[()|,\s]+$/g, "").trim()
      : line;
    const dates = dateMatch
      ? splitDateRange(dateMatch[0])
      : { start: "", end: singleYearMatch ? singleYearMatch[0] : "" };

    const looksLikeDegree = /\b(?:b\.?s\.?|b\.?sc|b\.?tech|b\.?e\.?|m\.?s\.?|m\.?sc|m\.?tech|bachelor|master|ph\.?d|diploma|associate|bba|mba)\b/i.test(cleanText);
    const looksLikeSchool = /\b(?:university|college|institute|school|academy|iit|nit)\b/i.test(cleanText);

    if (current && looksLikeDegree && !looksLikeSchool && !current.degree) {
      current.degree = clip(cleanText, 160);
      if (!current.start && dates.start) current.start = dates.start;
      if (!current.end && dates.end) current.end = dates.end;
      continue;
    }

    if (current && (current.institution || current.degree)) {
      entries.push(current);
    }

    const parts = cleanText.split(/\s*[|–—]\s*/).map((s) => s.trim()).filter(Boolean);
    let institution = clip(parts[0] || cleanText, 160);
    let degree = clip(parts[1] || "", 160);
    let location = "";

    const commaParts = institution.split(",").map((s) => s.trim()).filter(Boolean);
    if (commaParts.length >= 2) {
      institution = clip(commaParts[0], 160);
      location = clip(commaParts.slice(1).join(", "), 120);
    }

    current = {
      school: institution,
      institution,
      degree: degree || (looksLikeDegree && !looksLikeSchool ? clip(cleanText, 160) : ""),
      field: "",
      location,
      start: dates.start,
      end: dates.end,
      details: "",
    };
  }

  if (current && (current.institution || current.degree)) {
    entries.push(current);
  }
  return entries.slice(0, 15);
};

const parseResumeTextDeterministically = (parsedText, fallbackSkills = []) => {
  const rawLines = String(parsedText || "")
    .replace(/\r\n/g, "\n")
    .split("\n");

  const headerLines = [];
  const sections = {
    summary: [],
    skills: [],
    experience: [],
    projects: [],
    education: [],
    certifications: [],
  };

  let activeSection = null;
  for (const line of rawLines) {
    const matched = matchSectionHeading(line);
    if (matched) {
      activeSection = matched;
      continue;
    }
    if (!activeSection) {
      headerLines.push(line);
    } else {
      sections[activeSection].push(line);
    }
  }

  const personal = extractHeaderFromLines(headerLines);
  const summary = clip(sections.summary.map((l) => l.trim()).filter(Boolean).join(" "), 2400);
  const skills = parseSkillsFromSection(sections.skills, fallbackSkills);
  const experience = parseExperienceFromSection(sections.experience);
  const projects = parseProjectsFromSection(sections.projects);
  const education = parseEducationFromSection(sections.education);
  const certifications = sections.certifications
    .map((l) => clip(l.replace(BULLET_LINE_RE, ""), 175))
    .filter(Boolean)
    .slice(0, 50);

  return normalizeResumeData({
    personal,
    summary,
    experience,
    projects,
    education,
    skills,
    certifications,
  });
};

const importResumeFromParsedText = async ({
  parsedText,
  fallbackSkills = [],
  geminiClient = defaultGenAI,
  timeoutMs = DEFAULT_GEMINI_TIMEOUT_MS,
}) => {
  const cleanedSource = String(parsedText || "").trim();
  const inputTokensEst = Math.max(1, Math.ceil(cleanedSource.length / 4));
  const deterministicData = parseResumeTextDeterministically(cleanedSource, fallbackSkills);

  if (geminiClient && cleanedSource.length > 0) {
    try {
      const model = geminiClient.getGenerativeModel({ model: "gemini-2.5-flash" });
      const truncatedSource = cleanedSource.slice(0, 18000);
      const prompt = [
        "Map the following candidate resume text strictly into JSON for an ATS resume builder.",
        "CRITICAL RULES:",
        "- NEVER invent, assume, or add any facts, numbers, employers, job titles, dates, projects, or skills not explicitly in the source text.",
        "- Copy exact wording from the source text; leave missing fields empty strings or empty arrays.",
        "- Return ONLY valid JSON matching this schema:",
        '{ "personal": { "name": "", "headline": "", "email": "", "phone": "", "location": "", "links": [] }, "summary": "", "experience": [{ "role": "", "company": "", "location": "", "start": "", "end": "", "bullets": [] }], "projects": [{ "name": "", "tech": "", "bullets": [] }], "education": [{ "institution": "", "degree": "", "field": "", "location": "", "start": "", "end": "", "details": "" }], "skills": [{ "category": "", "items": [] }], "certifications": [] }',
        "",
        "Source resume text:",
        truncatedSource,
      ].join("\n");

      const response = await generateContentWithTimeout(model, prompt, timeoutMs);
      const rawText = response?.response?.text?.() || "";
      const cleanJson = rawText.replace(/```json/gi, "").replace(/```/g, "").trim();
      const parsed = JSON.parse(cleanJson);
      const normalizedGemini = normalizeResumeData(parsed);

      const hasAnySection =
        Boolean(normalizedGemini.personal.name) ||
        Boolean(normalizedGemini.summary) ||
        normalizedGemini.experience.length > 0 ||
        normalizedGemini.projects.length > 0 ||
        normalizedGemini.education.length > 0 ||
        normalizedGemini.skills.length > 0;

      if (hasAnySection) {
        const usage = response?.response?.usageMetadata;
        const outputSize = JSON.stringify(normalizedGemini).length;
        return {
          data: normalizedGemini,
          source: "gemini-2.5-flash",
          provider: "google",
          model: "gemini-2.5-flash",
          inputTokens: usage?.promptTokenCount || inputTokensEst,
          outputTokens: usage?.candidatesTokenCount || Math.max(1, Math.ceil(outputSize / 4)),
        };
      }
    } catch {
      // Fall back deterministically on any Gemini or schema validation failure
    }
  }

  return {
    data: deterministicData,
    source: "deterministic_fallback",
    provider: "fallback",
    model: "deterministic_parser_v1",
    inputTokens: inputTokensEst,
    outputTokens: Math.max(1, Math.ceil(JSON.stringify(deterministicData).length / 4)),
  };
};

module.exports = {
  MAX_RESUME_DATA_BYTES,
  ALLOWED_TEMPLATES,
  DEFAULT_TEMPLATE,
  STANDARD_SECTIONS,
  ALLOWED_DESIGN_PRESETS,
  ALLOWED_FONT_PAIRS,
  DEFAULT_DESIGN_SETTINGS,
  normalizeDesign,
  normalizeResumeData,
  flattenSkillsList,
  validateAndSanitizeDocumentPayload,
  renderResumeToPlainText,
  validateImprovePayload,
  validateKeywordCheckPayload,
  rephraseDeterministically,
  improveResumeText,
  parseResumeTextDeterministically,
  importResumeFromParsedText,
};
