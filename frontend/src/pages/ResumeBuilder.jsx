import { useState, useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-hot-toast";
import Sidebar from "../components/Sidebar";
import Loader from "../components/Loader";
import ResumeDesignPanel from "../components/ResumeDesignPanel";
import {
  buildPreviewDesignVars,
  computeDesignWarnings,
  getDefaultDesignForTemplate,
  normalizeClientDesign,
} from "../components/resumeDesignPresets";
import useAuth from "../hooks/useAuth";
import { useTheme } from "../hooks/useTheme";
import { getResumesRequest } from "../services/resumeService";
import {
  listBuilderResumesRequest,
  createBuilderResumeRequest,
  updateBuilderResumeRequest,
  deleteBuilderResumeRequest,
  improveResumeTextRequest,
  saveBuilderAsResumeRequest,
  importResumeFromUploadedRequest,
  keywordCheckResumeRequest,
} from "../services/resumeBuilderService";
import { getApiErrorMessage } from "../services/api";

const TEMPLATES = [
  { id: "professional", label: "Professional" },
  { id: "classic", label: "Classic" },
  { id: "modern", label: "Modern" },
  { id: "compact", label: "Compact" },
  { id: "fresher", label: "Fresher" },
];

const WEAK_BULLET_OPENERS = [
  /^i\b/i,
  /^worked\s+on\b/i,
  /^worked\s+with\b/i,
  /^responsible\s+for\b/i,
  /^helped\b/i,
  /^assisted\b/i,
  /^participated\b/i,
  /^tasked\s+with\b/i,
  /^did\b/i,
  /^made\b/i,
  /^was\b/i,
  /^used\b/i,
];

const SAMPLE_RESUME_DRAFT = {
  title: "Software Engineer Resume (Sample)",
  template: "professional",
  data: {
    personal: {
      name: "Jordan Patel",
      headline: "Software Engineer @ CloudScale Systems",
      email: "jordan.patel@example.com",
      phone: "+1 555-019-4820",
      location: "Austin, TX",
      links: [
        "https://linkedin.com/in/jordan-patel-dev",
        "https://github.com/jordanpatel-dev",
      ],
    },
    summary:
      "Software Engineer specializing in full-stack JavaScript, React.js, and Node.js microservices. Focused on resilient REST APIs, PostgreSQL performance optimization, and automated test coverage.",
    skillMode: "grouped",
    flatSkills: [],
    groupedSkills: [
      { category: "Programming Languages", itemsText: "JavaScript, TypeScript, Python, SQL" },
      { category: "Libraries & Frameworks", itemsText: "React.js, Node.js, Express.js, Next.js" },
      { category: "Databases & Cloud", itemsText: "PostgreSQL, Redis, Docker, AWS, Git" },
    ],
    experience: [
      {
        role: "Software Engineer",
        company: "CloudScale Systems",
        location: "Austin, TX",
        start: "Jan 2024",
        end: "Present",
        bullets: [
          "Engineered modular REST APIs in Node.js and PostgreSQL supporting high-concurrency candidate workflows.",
          "Reduced dashboard query latency by optimizing composite database indexes and Redis read caching.",
          "Implemented automated regression suites covering authentication, validation, and data persistence.",
        ],
      },
    ],
    projects: [
      {
        name: "Distributed Rate Limiter Gateway",
        tech: "Node.js, Express, Redis, Docker",
        bullets: [
          "Built sliding-window rate limiting middleware protecting downstream services against burst traffic.",
          "Containerized local benchmark environment with reproducible load-testing scripts.",
        ],
      },
      {
        name: "Interactive Code Evaluation Workbench",
        tech: "React.js, TypeScript, PostgreSQL",
        bullets: [
          "Developed responsive split-pane problem viewer with topic filtering and keyboard navigation.",
        ],
      },
    ],
    education: [
      {
        institution: "State University of Technology",
        school: "State University of Technology",
        location: "Austin, TX",
        degree: "B.S. in Computer Science",
        field: "",
        start: "2020",
        end: "2024",
        details: "",
      },
    ],
    certifications: [
      "AWS Certified Developer - Associate (May 2024)",
      "PostgreSQL Performance Tuning Certificate (Nov 2023)",
    ],
  },
};

const createEmptyData = (defaultName = "", defaultEmail = "") => ({
  personal: {
    name: defaultName,
    headline: "",
    email: defaultEmail,
    phone: "",
    location: "",
    links: [""],
  },
  summary: "",
  experience: [
    { company: "", role: "", location: "", start: "", end: "", bullets: [""] },
  ],
  projects: [],
  education: [
    { institution: "", school: "", degree: "", field: "", location: "", start: "", end: "", details: "" },
  ],
  skillMode: "grouped",
  flatSkills: [],
  groupedSkills: [
    { category: "Programming Languages", itemsText: "" },
  ],
  certifications: [],
});

const hydrateEditorData = (raw = {}) => {
  const personal = raw.personal || {};
  const rawSkills = Array.isArray(raw.skills) ? raw.skills : [];
  const isGrouped = rawSkills.length > 0 && typeof rawSkills[0] === "object" && rawSkills[0] !== null;
  const isFlatLegacy = rawSkills.length > 0 && typeof rawSkills[0] === "string";

  return {
    personal: {
      name: personal.name || "",
      headline: personal.headline || "",
      email: personal.email || "",
      phone: personal.phone || "",
      location: personal.location || "",
      links: Array.isArray(personal.links) && personal.links.length > 0 ? personal.links : [""],
    },
    summary: raw.summary || "",
    experience: Array.isArray(raw.experience)
      ? raw.experience.map((e) => ({
          company: e.company || "",
          role: e.role || "",
          location: e.location || "",
          start: e.start || "",
          end: e.end || "",
          bullets: Array.isArray(e.bullets) && e.bullets.length > 0 ? e.bullets : [""],
        }))
      : [],
    projects: Array.isArray(raw.projects)
      ? raw.projects.map((p) => ({
          name: p.name || "",
          tech: p.tech || "",
          bullets: Array.isArray(p.bullets) && p.bullets.length > 0 ? p.bullets : [""],
        }))
      : [],
    education: Array.isArray(raw.education)
      ? raw.education.map((ed) => {
          if (typeof ed === "string") {
            return {
              institution: ed,
              school: ed,
              degree: "",
              field: "",
              location: "",
              start: "",
              end: "",
              details: "",
            };
          }
          const inst = ed.institution || ed.school || "";
          return {
            institution: inst,
            school: inst,
            degree: ed.degree || "",
            field: ed.field || "",
            location: ed.location || "",
            start: ed.start || "",
            end: ed.end || "",
            details: ed.details || "",
          };
        })
      : [],
    skillMode: isFlatLegacy ? "flat" : "grouped",
    flatSkills: isFlatLegacy ? rawSkills : [],
    groupedSkills: isGrouped
      ? rawSkills.map((g) => ({
          category: g.category || "",
          itemsText: Array.isArray(g.items) ? g.items.join(", ") : "",
        }))
      : [{ category: "Programming Languages", itemsText: "" }],
    certifications: Array.isArray(raw.certifications)
      ? raw.certifications.map((c) =>
          typeof c === "string" ? c : [c.name, c.issuer, c.year].filter(Boolean).join(" - ")
        )
      : [],
  };
};

const preparePayloadData = (editorData, designConfig = null) => {
  const skills =
    editorData.skillMode === "flat"
      ? (editorData.flatSkills || []).map((s) => s.trim()).filter(Boolean)
      : (editorData.groupedSkills || [])
          .map((g) => ({
            category: (g.category || "").trim(),
            items: String(g.itemsText || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          }))
          .filter((g) => g.category || g.items.length > 0);

  const payload = {
    personal: {
      name: (editorData.personal.name || "").trim(),
      headline: (editorData.personal.headline || "").trim(),
      email: (editorData.personal.email || "").trim(),
      phone: (editorData.personal.phone || "").trim(),
      location: (editorData.personal.location || "").trim(),
      links: (editorData.personal.links || []).map((l) => l.trim()).filter(Boolean),
    },
    summary: (editorData.summary || "").trim(),
    experience: (editorData.experience || [])
      .map((exp) => ({
        company: (exp.company || "").trim(),
        role: (exp.role || "").trim(),
        location: (exp.location || "").trim(),
        start: (exp.start || "").trim(),
        end: (exp.end || "").trim(),
        bullets: (exp.bullets || []).map((b) => b.trim()).filter(Boolean),
      }))
      .filter((exp) => exp.company || exp.role || exp.location || exp.bullets.length > 0),
    projects: (editorData.projects || [])
      .map((proj) => ({
        name: (proj.name || "").trim(),
        tech: (proj.tech || "").trim(),
        bullets: (proj.bullets || []).map((b) => b.trim()).filter(Boolean),
      }))
      .filter((proj) => proj.name || proj.tech || proj.bullets.length > 0),
    education: (editorData.education || [])
      .map((ed) => {
        const inst = (ed.institution || ed.school || "").trim();
        return {
          institution: inst,
          school: inst,
          degree: (ed.degree || "").trim(),
          field: (ed.field || "").trim(),
          location: (ed.location || "").trim(),
          start: (ed.start || "").trim(),
          end: (ed.end || "").trim(),
          details: (ed.details || "").trim(),
        };
      })
      .filter((ed) => ed.institution || ed.degree || ed.field || ed.location || ed.details),
    skills,
    certifications: (editorData.certifications || []).map((c) => c.trim()).filter(Boolean),
  };

  if (designConfig) {
    payload.design = designConfig;
  }

  return payload;
};

const flattenPreviewSkills = (skills) => {
  if (!Array.isArray(skills)) return [];
  if (skills.length === 0) return [];
  if (typeof skills[0] === "string") return skills;
  return skills.flatMap((g) => (Array.isArray(g.items) ? g.items : []));
};

const formatLinkLabel = (rawUrl) => {
  const lower = String(rawUrl || "").toLowerCase();
  if (lower.includes("linkedin.com")) return "LinkedIn";
  if (lower.includes("github.com")) return "GitHub";
  if (lower.includes("gitlab.com")) return "GitLab";
  if (lower.includes("leetcode.com")) return "LeetCode";
  return rawUrl.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/$/, "") || "Link";
};

const classifyDateStyle = (dateStr) => {
  const val = String(dateStr || "").trim();
  if (!val || /^(?:present|current|ongoing)$/i.test(val)) return "ongoing";
  if (/^\d{4}$/.test(val)) return "year";
  if (/^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}$/i.test(val)) {
    return "month_year";
  }
  if (/^\d{1,2}\/\d{4}$/.test(val)) return "numeric";
  return "custom";
};

const computeAtsEvaluation = (prepared, rawEditor) => {
  const flatSkills = flattenPreviewSkills(prepared.skills);
  const allBullets = [
    ...prepared.experience.flatMap((e) => e.bullets),
    ...prepared.projects.flatMap((p) => p.bullets),
  ];

  const hasContact = Boolean(
    prepared.personal.name &&
      prepared.personal.email &&
      prepared.personal.phone &&
      prepared.personal.location
  );

  const summaryWords = prepared.summary ? prepared.summary.split(/\s+/).filter(Boolean).length : 0;
  const summaryGood = summaryWords >= 16 && summaryWords <= 85;

  const hasSkills = flatSkills.length >= 5;
  const hasBullets = allBullets.length >= 1;

  const weakBullets = allBullets.filter((b) => {
    if (!b || !/^[A-Z]/.test(b)) return true;
    return WEAK_BULLET_OPENERS.some((re) => re.test(b));
  });
  const bulletsActionVerb = allBullets.length > 0 && weakBullets.length === 0;

  const longBullets = allBullets.filter((b) => b.length > 190);
  const bulletsConcise = allBullets.length > 0 && longBullets.length === 0;

  const collectSectionDateStyles = (entries, allowSingleEnd = false) => {
    const styles = new Set();
    let hasDates = false;
    entries.forEach((entry) => {
      [entry.start, entry.end].forEach((val, idx) => {
        if (!val) return;
        hasDates = true;
        const style = classifyDateStyle(val);
        if (style === "ongoing") return;
        if (allowSingleEnd && idx === 1 && style === "year") {
          styles.add(styles.has("month_year") ? "year" : style);
        } else {
          styles.add(style);
        }
      });
    });
    return { hasDates, valid: !hasDates || (styles.size <= 1 && !styles.has("custom")) };
  };

  const expDates = collectSectionDateStyles(prepared.experience);
  const eduDates = collectSectionDateStyles(prepared.education);
  const hasAnyDates = expDates.hasDates || eduDates.hasDates;
  const datesConsistent = hasAnyDates && expDates.valid && eduDates.valid;

  const hasEmptyExpRow = (rawEditor.experience || []).some(
    (e) => !e.role.trim() && !e.company.trim() && !(e.bullets || []).some((b) => b.trim())
  );
  const hasEmptySkillCat =
    rawEditor.skillMode === "grouped" &&
    (rawEditor.groupedSkills || []).some((g) => g.category.trim() && !g.itemsText.trim());
  const noEmptySections =
    !hasEmptyExpRow &&
    !hasEmptySkillCat &&
    Boolean(prepared.summary) &&
    flatSkills.length > 0 &&
    (prepared.experience.length > 0 || prepared.projects.length > 0) &&
    prepared.education.length > 0;

  const linksValid = prepared.personal.links.every(
    (link) =>
      !/\s/.test(link) &&
      !/^\s*(javascript|data|vbscript):/i.test(link) &&
      (/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(link))
  );

  // Estimate A4 one-page line budget (~48 lines per A4 sheet at 10pt)
  const estimatedLines =
    4 +
    (prepared.summary ? Math.ceil(prepared.summary.length / 88) + 2 : 0) +
    (prepared.skills.length > 0
      ? (typeof prepared.skills[0] === "string" ? 2 : prepared.skills.length) + 2
      : 0) +
    prepared.experience.reduce(
      (sum, e) => sum + 2 + e.bullets.reduce((bs, b) => bs + Math.max(1, Math.ceil(b.length / 86)), 0),
      prepared.experience.length > 0 ? 2 : 0
    ) +
    prepared.projects.reduce(
      (sum, p) => sum + (p.tech ? 2 : 1) + p.bullets.reduce((bs, b) => bs + Math.max(1, Math.ceil(b.length / 86)), 0),
      prepared.projects.length > 0 ? 2 : 0
    ) +
    prepared.education.length * 2 +
    (prepared.education.length > 0 ? 2 : 0) +
    prepared.certifications.length +
    (prepared.certifications.length > 0 ? 2 : 0);

  const fitsOnePage = estimatedLines > 6 && estimatedLines <= 48;

  const allTextBlob = JSON.stringify(prepared);
  const hasUnsupportedChars =
    /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}│┼╔╗╚╝═]/u.test(allTextBlob) ||
    allBullets.some((b) => /\t/.test(b));

  const checks = [
    {
      id: "contact",
      label: "Contact info complete (name, email, phone, city)",
      passed: hasContact,
      tip: "Fill in full name, email, phone, and city/location so recruiters can reach you.",
    },
    {
      id: "summary",
      label: "Summary present and 2–4 lines long",
      passed: summaryGood,
      tip:
        summaryWords === 0
          ? "Add a crisp 2–4 line summary highlighting your stack and focus."
          : summaryWords < 16
          ? "Expand summary slightly (aim for 20–75 words) with core technologies."
          : "Trim summary to 2–4 concise lines (under 85 words) for faster scanning.",
    },
    {
      id: "skills",
      label: `Skills listed (${flatSkills.length} found)`,
      passed: hasSkills,
      tip: "Add at least 5 relevant technical skills across languages, frameworks, and tools.",
    },
    {
      id: "bullets",
      label: "Experience or Project bullets included",
      passed: hasBullets,
      tip: "Add impact bullets under Experience or Projects explaining what you built.",
    },
    {
      id: "action-verbs",
      label: "Bullets start with strong action verbs",
      passed: bulletsActionVerb,
      tip:
        allBullets.length === 0
          ? "Add bullets starting with verbs like Engineered, Built, Optimized."
          : `Rephrase ${weakBullets.length} bullet(s) starting with weak phrases or lowercase; try "Improve with AI".`,
    },
    {
      id: "bullet-length",
      label: "Bullets stay within ~2 lines",
      passed: bulletsConcise,
      tip: `${longBullets.length || "Some"} bullet(s) exceed 190 characters; tighten them to 1–2 crisp lines.`,
    },
    {
      id: "dates",
      label: "Dates use a consistent format",
      passed: datesConsistent,
      tip: hasAnyDates
        ? 'Use one format everywhere, e.g. "Jan 2024" and "Present", or "2022" and "2026".'
        : "Add consistent start/end dates to your experience and education entries.",
    },
    {
      id: "no-empty",
      label: "No empty sections or blank rows",
      passed: noEmptySections,
      tip: "Complete Summary, Skills, Experience/Projects, and Education, or remove blank placeholder rows.",
    },
    {
      id: "links",
      label: "Profile links look valid",
      passed: linksValid,
      tip: "Ensure every link is a valid URL like https://github.com/username with no spaces.",
    },
    {
      id: "one-page",
      label: `Estimated length fits 1 A4 page (~${estimatedLines}/48 lines)`,
      passed: fitsOnePage,
      tip:
        estimatedLines > 48
          ? "Trim older bullets or switch to Tight spacing / Professional layout to keep it on one A4 page."
          : "Add enough role, project, and skill detail to fill a solid one-page resume.",
    },
    {
      id: "ats-chars",
      label: "No emojis, tabs, or unsupported symbols",
      passed: !hasUnsupportedChars,
      tip: "Remove emojis, decorative Unicode symbols, or tab characters inside bullets.",
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  const score = Math.round((passedCount / checks.length) * 100);

  return { score, passedCount, totalCount: checks.length, checks };
};

export default function ResumeBuilder() {
  const { user } = useAuth();
  const { theme } = useTheme();
  const isLight = theme === "light";

  const [documents, setDocuments] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [title, setTitle] = useState("Software Engineer Resume");
  const [template, setTemplate] = useState("professional");
  const [targetRole, setTargetRole] = useState(user?.targetRole || "");
  const [data, setData] = useState(() => createEmptyData(user?.name || "", user?.email || ""));
  const [skillDraft, setSkillDraft] = useState("");
  const [certDraft, setCertDraft] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [improvingKey, setImprovingKey] = useState(null);
  const [lastSavedResume, setLastSavedResume] = useState(null);

  const [isAtsOpen, setIsAtsOpen] = useState(true);
  const [jdText, setJdText] = useState("");
  const [isCheckingJd, setIsCheckingJd] = useState(false);
  const [jdResult, setJdResult] = useState(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [uploadedResumes, setUploadedResumes] = useState([]);
  const [loadingUploaded, setLoadingUploaded] = useState(false);
  const [importingId, setImportingId] = useState(null);
  const [importNotice, setImportNotice] = useState(false);
  const [quotaError, setQuotaError] = useState("");

  const [design, setDesign] = useState(null);
  const [activePanelTab, setActivePanelTab] = useState("content");
  const [autosaveStatus, setAutosaveStatus] = useState("idle");
  const autosaveTimerRef = useRef(null);
  const latestDocStateRef = useRef(null);

  const reportBuilderError = (err, fallbackMessage) => {
    const msg = getApiErrorMessage(err, fallbackMessage);
    const isQuotaOrForbidden =
      err?.response?.status === 403 || err?.response?.data?.code === "QUOTA_EXCEEDED";
    if (isQuotaOrForbidden) {
      setQuotaError(msg);
      toast.error(msg, { id: "resume-builder-quota-error", duration: 6500 });
    } else {
      toast.error(msg);
    }
  };

  const cancelPendingDesignAutosave = () => {
    if (autosaveTimerRef.current) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  };

  useEffect(() => {
    latestDocStateRef.current = { activeId, title, template, data, design };
  }, [activeId, title, template, data, design]);

  useEffect(() => () => cancelPendingDesignAutosave(), []);

  const loadDocumentIntoEditor = (doc) => {
    cancelPendingDesignAutosave();
    setActiveId(doc.id);
    setTitle(doc.title || "Untitled Resume");
    setTemplate(doc.template || "classic");
    setData(hydrateEditorData(doc.data));
    setDesign(doc.data?.design ? normalizeClientDesign(doc.data.design) : null);
    setAutosaveStatus("idle");
    setLastSavedResume(null);
    setJdResult(null);
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await listBuilderResumesRequest();
        if (!active) return;
        const list = res.data || [];
        setDocuments(list);
        if (list.length > 0) {
          const first = list[0];
          setActiveId(first.id);
          setTitle(first.title || "Untitled Resume");
          setTemplate(first.template || "classic");
          setData(hydrateEditorData(first.data));
          setDesign(first.data?.design ? normalizeClientDesign(first.data.design) : null);
        }
      } catch (err) {
        if (active) {
          toast.error(getApiErrorMessage(err, "Failed to load saved resume documents."));
        }
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const persistCurrentDocument = async () => {
    cancelPendingDesignAutosave();
    const cleanTitle = title.trim() || "Untitled Resume";
    const payload = {
      title: cleanTitle,
      template,
      data: preparePayloadData(data, design),
    };

    if (activeId) {
      const res = await updateBuilderResumeRequest(activeId, payload);
      const updated = res.data;
      setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      if (design) setAutosaveStatus("saved");
      return updated;
    }

    const res = await createBuilderResumeRequest(payload);
    const created = res.data;
    setActiveId(created.id);
    setDocuments((prev) => [created, ...prev]);
    if (design) setAutosaveStatus("saved");
    return created;
  };

  const scheduleDesignAutosave = () => {
    cancelPendingDesignAutosave();
    if (!activeId) return;
    const scheduledDocId = activeId;
    autosaveTimerRef.current = setTimeout(async () => {
      const snap = latestDocStateRef.current;
      if (!snap || snap.activeId !== scheduledDocId) return;
      try {
        setAutosaveStatus("saving");
        const payload = {
          title: snap.title.trim() || "Untitled Resume",
          template: snap.template,
          data: preparePayloadData(snap.data, snap.design),
        };
        const res = await updateBuilderResumeRequest(scheduledDocId, payload);
        if (latestDocStateRef.current?.activeId !== scheduledDocId) return;
        const updated = res.data;
        if (updated) {
          setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
        }
        setAutosaveStatus("saved");
      } catch (err) {
        if (latestDocStateRef.current?.activeId === scheduledDocId) {
          setAutosaveStatus("idle");
          toast.error(getApiErrorMessage(err, "Failed to autosave design changes."));
        }
      }
    }, 900);
  };

  const handleSelectPreset = (presetObj) => {
    setDesign({
      ...presetObj.settings,
      sectionOrder: [...presetObj.settings.sectionOrder],
    });
    setAutosaveStatus("idle");
    scheduleDesignAutosave();
  };

  const handleUpdateDesign = (patch) => {
    setDesign((prev) => {
      const base = prev || getDefaultDesignForTemplate(template);
      return {
        ...base,
        ...patch,
        sectionOrder: Array.isArray(patch.sectionOrder)
          ? [...patch.sectionOrder]
          : [...base.sectionOrder],
      };
    });
    setAutosaveStatus("idle");
    scheduleDesignAutosave();
  };

  const handleResetToPreset = (presetObj) => {
    setDesign({
      ...presetObj.settings,
      sectionOrder: [...presetObj.settings.sectionOrder],
    });
    setAutosaveStatus("idle");
    scheduleDesignAutosave();
  };

  const handleRevertDesignDefault = () => {
    setDesign(null);
    setAutosaveStatus("idle");
    scheduleDesignAutosave();
  };

  const handleSave = async () => {
    try {
      setIsSaving(true);
      setQuotaError("");
      await persistCurrentDocument();
      toast.success("Resume saved.");
    } catch (err) {
      reportBuilderError(err, "Failed to save resume.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleNewDraft = () => {
    cancelPendingDesignAutosave();
    setActiveId(null);
    setTitle("Untitled Resume");
    setTemplate("professional");
    setData(createEmptyData(user?.name || "", user?.email || ""));
    setDesign(null);
    setAutosaveStatus("idle");
    setLastSavedResume(null);
    setImportNotice(false);
    setQuotaError("");
    setJdResult(null);
  };

  const handleLoadSampleData = () => {
    setTitle(SAMPLE_RESUME_DRAFT.title);
    setTemplate(SAMPLE_RESUME_DRAFT.template);
    setData(JSON.parse(JSON.stringify(SAMPLE_RESUME_DRAFT.data)));
    setImportNotice(false);
    toast.success("Loaded fictional sample resume data.");
  };

  const handleDeleteDocument = async (id) => {
    if (!window.confirm("Delete this resume document?")) return;
    try {
      await deleteBuilderResumeRequest(id);
      const remaining = documents.filter((d) => d.id !== id);
      setDocuments(remaining);
      toast.success("Resume deleted.");
      if (activeId === id) {
        if (remaining.length > 0) {
          loadDocumentIntoEditor(remaining[0]);
        } else {
          handleNewDraft();
        }
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete resume document."));
    }
  };

  const handleOpenImportModal = async () => {
    setShowImportModal(true);
    try {
      setLoadingUploaded(true);
      const res = await getResumesRequest();
      setUploadedResumes(res.data || []);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to load uploaded resumes."));
    } finally {
      setLoadingUploaded(false);
    }
  };

  const handleImportResume = async (resumeId) => {
    try {
      setImportingId(resumeId);
      setQuotaError("");
      const res = await importResumeFromUploadedRequest(resumeId);
      const created = res.data;
      if (created) {
        setDocuments((prev) => [created, ...prev]);
        loadDocumentIntoEditor(created);
        setImportNotice(true);
        setShowImportModal(false);
        toast.success("Imported resume draft created. Please review every field.");
      }
    } catch (err) {
      reportBuilderError(err, "Failed to import uploaded resume.");
    } finally {
      setImportingId(null);
    }
  };

  const handleImprove = async ({ key, kind, text, onApply }) => {
    if (!text || !text.trim()) {
      toast.error(`Enter a ${kind} first before improving it.`);
      return;
    }

    try {
      setImprovingKey(key);
      setQuotaError("");
      let docId = activeId;
      if (!docId) {
        const created = await persistCurrentDocument();
        docId = created.id;
      }

      const res = await improveResumeTextRequest(docId, {
        kind,
        text: text.trim(),
        targetRole: targetRole.trim(),
      });

      if (res.data?.improvedText) {
        onApply(res.data.improvedText);
        toast.success(
          res.data.source === "gemini-2.5-flash"
            ? "Improved with AI."
            : "Improved with action-verb rephraser."
        );
      }
    } catch (err) {
      reportBuilderError(err, "Failed to improve text.");
    } finally {
      setImprovingKey(null);
    }
  };

  const handleCheckJdKeywords = async () => {
    if (!jdText.trim()) {
      toast.error("Paste a job description first.");
      return;
    }
    try {
      setIsCheckingJd(true);
      setQuotaError("");
      let docId = activeId;
      if (!docId) {
        const created = await persistCurrentDocument();
        docId = created.id;
      }
      const res = await keywordCheckResumeRequest(docId, {
        jobDescription: jdText.trim(),
        data: preparePayloadData(data),
      });
      setJdResult(res.data || null);
    } catch (err) {
      reportBuilderError(err, "Failed to check job description keywords.");
    } finally {
      setIsCheckingJd(false);
    }
  };

  const handleUseForJobMatch = async () => {
    try {
      setIsExporting(true);
      setQuotaError("");
      const savedDoc = await persistCurrentDocument();
      const res = await saveBuilderAsResumeRequest(savedDoc.id);
      setLastSavedResume(res.data);
      toast.success("Saved to Resume Library for job matching and interview prep.");
    } catch (err) {
      reportBuilderError(err, "Failed to save resume to library.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadPdf = () => {
    window.print();
  };

  const updatePersonalField = (field, value) => {
    setData((prev) => ({
      ...prev,
      personal: { ...prev.personal, [field]: value },
    }));
  };

  const updateExperience = (idx, patch) => {
    setData((prev) => ({
      ...prev,
      experience: prev.experience.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));
  };

  const updateProject = (idx, patch) => {
    setData((prev) => ({
      ...prev,
      projects: prev.projects.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));
  };

  const updateEducation = (idx, patch) => {
    setData((prev) => ({
      ...prev,
      education: prev.education.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));
  };

  const addFlatSkillsFromDraft = () => {
    const items = skillDraft
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length === 0) return;
    setData((prev) => {
      const existing = new Set((prev.flatSkills || []).map((s) => s.toLowerCase()));
      const merged = [...(prev.flatSkills || [])];
      items.forEach((s) => {
        if (!existing.has(s.toLowerCase())) {
          existing.add(s.toLowerCase());
          merged.push(s);
        }
      });
      return { ...prev, flatSkills: merged };
    });
    setSkillDraft("");
  };

  const toggleSkillMode = (nextMode) => {
    setData((prev) => {
      if (prev.skillMode === nextMode) return prev;
      if (nextMode === "grouped") {
        const currentFlat = (prev.flatSkills || []).filter(Boolean);
        return {
          ...prev,
          skillMode: "grouped",
          groupedSkills:
            currentFlat.length > 0
              ? [{ category: "Core Skills", itemsText: currentFlat.join(", ") }]
              : [{ category: "Programming Languages", itemsText: "" }],
        };
      }
      const flattened = (prev.groupedSkills || []).flatMap((g) =>
        String(g.itemsText || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      );
      return {
        ...prev,
        skillMode: "flat",
        flatSkills: Array.from(new Set(flattened)),
      };
    });
  };

  const addCertification = () => {
    const clean = certDraft.trim();
    if (!clean) return;
    setData((prev) => ({ ...prev, certifications: [...prev.certifications, clean] }));
    setCertDraft("");
  };

  const previewData = useMemo(() => preparePayloadData(data, design), [data, design]);
  const atsReport = useMemo(() => computeAtsEvaluation(previewData, data), [previewData, data]);
  const effectiveDesign = useMemo(
    () => design || getDefaultDesignForTemplate(template),
    [design, template]
  );
  const designWarnings = useMemo(
    () => computeDesignWarnings(effectiveDesign, previewData),
    [effectiveDesign, previewData]
  );

  const plainContactItems = [
    previewData.personal.email,
    previewData.personal.phone,
    previewData.personal.location,
    ...previewData.personal.links,
  ].filter(Boolean);

  const isProOrFresher = template === "professional" || template === "fresher";

  const renderPreviewSection = (sectionKey) => {
    if (sectionKey === "summary") {
      if (!previewData.summary) return null;
      return (
        <section key="summary" className="resume-preview-sheet__section">
          <h3 className="resume-preview-sheet__section-title">SUMMARY</h3>
          <p className="resume-preview-sheet__text">{previewData.summary}</p>
        </section>
      );
    }

    if (sectionKey === "skills") {
      if (previewData.skills.length === 0) return null;
      const isFlat = typeof previewData.skills[0] === "string";
      return (
        <section key="skills" className="resume-preview-sheet__section">
          <h3 className="resume-preview-sheet__section-title">SKILLS</h3>
          {isFlat ? (
            <p className="resume-preview-sheet__text">{previewData.skills.join(", ")}</p>
          ) : (
            <div>
              {previewData.skills.map((group, idx) => (
                <p key={idx} className="resume-preview-sheet__skill-line">
                  {group.category && <strong>{group.category}: </strong>}
                  <span>{group.items.join(", ")}</span>
                </p>
              ))}
            </div>
          )}
        </section>
      );
    }

    if (sectionKey === "experience") {
      if (previewData.experience.length === 0) return null;
      return (
        <section key="experience" className="resume-preview-sheet__section">
          <h3 className="resume-preview-sheet__section-title">EXPERIENCE</h3>
          {previewData.experience.map((exp, idx) => {
            const companyPlace = [exp.company, exp.location].filter(Boolean).join(", ");
            const leftHeading = isProOrFresher
              ? [exp.role, companyPlace].filter(Boolean).join("  ")
              : [exp.role, companyPlace].filter(Boolean).join(" - ");
            const dateRange = [exp.start, exp.end].filter(Boolean).join(" - ");
            return (
              <div key={idx} className="resume-preview-sheet__entry">
                <div className="resume-preview-sheet__entry-head">
                  <span className="resume-preview-sheet__entry-title">{leftHeading}</span>
                  {dateRange && <span className="resume-preview-sheet__entry-meta">{dateRange}</span>}
                </div>
                {exp.bullets.length > 0 && (
                  <ul className="resume-preview-sheet__bullets">
                    {exp.bullets.map((b, bIdx) => (
                      <li key={bIdx}>{b}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </section>
      );
    }

    if (sectionKey === "projects") {
      if (previewData.projects.length === 0) return null;
      return (
        <section key="projects" className="resume-preview-sheet__section">
          <h3 className="resume-preview-sheet__section-title">PROJECTS</h3>
          {previewData.projects.map((proj, idx) => (
            <div key={idx} className="resume-preview-sheet__entry">
              <div className="resume-preview-sheet__entry-head">
                <span className="resume-preview-sheet__entry-title">{proj.name}</span>
                {!isProOrFresher && proj.tech && (
                  <span className="resume-preview-sheet__entry-meta">{proj.tech}</span>
                )}
              </div>
              {proj.bullets.length > 0 && (
                <ul className="resume-preview-sheet__bullets">
                  {proj.bullets.map((b, bIdx) => (
                    <li key={bIdx}>{b}</li>
                  ))}
                </ul>
              )}
              {isProOrFresher && proj.tech && (
                <p className="resume-preview-sheet__tech-line">Tech Stack: {proj.tech}</p>
              )}
            </div>
          ))}
        </section>
      );
    }

    if (sectionKey === "education") {
      if (previewData.education.length === 0) return null;
      return (
        <section key="education" className="resume-preview-sheet__section">
          <h3 className="resume-preview-sheet__section-title">EDUCATION</h3>
          {previewData.education.map((edu, idx) => {
            const instPlace = [edu.institution || edu.school, edu.location].filter(Boolean).join(", ");
            const degreePart = [edu.degree, edu.field].filter(Boolean).join(" - ");
            const dates = [edu.start, edu.end].filter(Boolean).join(" - ");
            const leftText = isProOrFresher
              ? instPlace || degreePart
              : [degreePart, instPlace].filter(Boolean).join(" - ");
            const rightText = isProOrFresher
              ? [degreePart, dates].filter(Boolean).join("  ")
              : dates;
            return (
              <div key={idx} className="resume-preview-sheet__entry">
                <div className="resume-preview-sheet__entry-head">
                  <span className="resume-preview-sheet__entry-title">{leftText}</span>
                  {rightText && <span className="resume-preview-sheet__entry-meta">{rightText}</span>}
                </div>
                {edu.details && <p className="resume-preview-sheet__text">{edu.details}</p>}
              </div>
            );
          })}
        </section>
      );
    }

    if (sectionKey === "certifications") {
      if (previewData.certifications.length === 0) return null;
      return (
        <section key="certifications" className="resume-preview-sheet__section">
          <h3 className="resume-preview-sheet__section-title">CERTIFICATIONS</h3>
          <ul className="resume-preview-sheet__bullets">
            {previewData.certifications.map((cert, idx) => (
              <li key={idx}>{cert}</li>
            ))}
          </ul>
        </section>
      );
    }

    return null;
  };

  const sectionOrder = design
    ? design.sectionOrder
    : template === "fresher"
    ? ["summary", "education", "projects", "skills", "experience", "certifications"]
    : ["summary", "skills", "experience", "projects", "education", "certifications"];

  return (
    <div className="page page--dashboard" style={{ maxWidth: "1320px", margin: "0 auto", padding: "1.25rem 1rem 5rem" }}>
      <div className="dashboard-layout">
        <Sidebar />

        <section className="dashboard-main">
          {/* Header */}
          <div className="dashboard-hero">
            <div>
              <span className="eyebrow">ATS-Ready Document Studio</span>
              <h1>Resume Builder</h1>
              <p>
                Build single-column, ATS-safe resumes with 5 templates, deterministic ATS readiness checks, uploaded resume import, and one-click PDF print export.
              </p>
            </div>

            <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" className="btn btn--outline" onClick={handleNewDraft}>
                + New Resume
              </button>
              <button type="button" className="btn btn--outline" onClick={handleLoadSampleData}>
                Load sample data
              </button>
              <button type="button" className="btn btn--primary" onClick={handleSave} disabled={isSaving || isLoading}>
                {isSaving ? "Saving..." : activeId ? "Save Changes" : "Save Resume"}
              </button>
              <button type="button" className="btn btn--outline" onClick={handleDownloadPdf} disabled={isLoading}>
                Download PDF
              </button>
              <button type="button" className="btn btn--primary" onClick={handleUseForJobMatch} disabled={isExporting || isLoading}>
                {isExporting ? "Exporting..." : "Use for job match"}
              </button>
            </div>
          </div>

          {importNotice && (
            <div className="resume-builder__import-banner" role="status">
              <span>Please review everything, imported data may be incomplete.</span>
              <button
                type="button"
                className="btn btn--ghost"
                style={{ padding: "0.3rem 0.7rem", fontSize: "0.78rem" }}
                onClick={() => setImportNotice(false)}
              >
                Dismiss
              </button>
            </div>
          )}

          {quotaError && (
            <div
              role="alert"
              className="glass-card glass-card--static resume-builder__doc-bar"
              style={{
                borderColor: "var(--accent-coral, #e11d48)",
                background: "rgba(225, 29, 72, 0.08)",
                padding: "0.85rem 1.2rem",
              }}
            >
              <span style={{ color: "var(--title)", fontSize: "0.9rem", fontWeight: 600 }}>
                {quotaError}
              </span>
              <button
                type="button"
                className="btn btn--ghost"
                style={{ padding: "0.3rem 0.7rem", fontSize: "0.78rem" }}
                onClick={() => setQuotaError("")}
              >
                Dismiss
              </button>
            </div>
          )}

          {lastSavedResume && (
            <div
              className="glass-card glass-card--static resume-builder__doc-bar"
              style={{ borderColor: "var(--accent-mint)", padding: "0.95rem 1.35rem" }}
            >
              <span style={{ color: "var(--title)", fontSize: "0.92rem", fontWeight: 600 }}>
                Saved &ldquo;{lastSavedResume.file_name}&rdquo; to your Resume Library.
              </span>
              <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
                <Link to="/matches" className="btn btn--primary" style={{ padding: "0.45rem 1rem", fontSize: "0.85rem" }}>
                  Run Job Match →
                </Link>
                <Link to="/interviews/new" className="btn btn--outline" style={{ padding: "0.45rem 1rem", fontSize: "0.85rem" }}>
                  Use in Mock Interview →
                </Link>
              </div>
            </div>
          )}

          {/* Saved Resumes & Template Switcher Bar */}
          <div className="glass-card glass-card--static resume-builder__doc-bar">
            <div className="resume-builder__doc-list">
              <span style={{ fontSize: "0.85rem", color: "var(--text-muted)", fontWeight: 600 }}>
                My Resumes ({documents.length}):
              </span>
              {documents.map((doc) => (
                <div key={doc.id} style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                  <button
                    type="button"
                    className={`resume-builder__doc-pill ${activeId === doc.id ? "is-active" : ""}`}
                    onClick={() => loadDocumentIntoEditor(doc)}
                  >
                    {doc.title}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    style={{ padding: "0.35rem 0.55rem", fontSize: "0.75rem" }}
                    aria-label={`Delete ${doc.title}`}
                    onClick={() => handleDeleteDocument(doc.id)}
                  >
                    ✕
                  </button>
                </div>
              ))}
              {!activeId && (
                <span className="resume-builder__doc-pill is-active">
                  {title || "Untitled Draft"} (Unsaved)
                </span>
              )}
              <button
                type="button"
                className="btn btn--outline"
                style={{ padding: "0.42rem 0.85rem", fontSize: "0.8rem" }}
                onClick={handleOpenImportModal}
              >
                Import from my uploaded resume
              </button>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <span style={{ fontSize: "0.82rem", color: "var(--text-muted)", fontWeight: 600 }}>Template:</span>
              {TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className={`btn ${template === tpl.id ? "btn--primary" : "btn--ghost"}`}
                  style={{ padding: "0.42rem 0.9rem", fontSize: "0.82rem" }}
                  onClick={() => setTemplate(tpl.id)}
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          {isLoading ? (
            <div style={{ textAlign: "center", padding: "3rem" }}>
              <Loader />
            </div>
          ) : (
            <>
              <div className="resume-builder__mode-bar">
                <div className="resume-builder__mode-tabs" role="tablist" aria-label="Workspace mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activePanelTab === "content"}
                    className={`resume-builder__mode-tab ${activePanelTab === "content" ? "is-active" : ""}`}
                    onClick={() => setActivePanelTab("content")}
                  >
                    Content
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activePanelTab === "design"}
                    className={`resume-builder__mode-tab ${activePanelTab === "design" ? "is-active" : ""}`}
                    onClick={() => setActivePanelTab("design")}
                  >
                    Design
                    {design && <span className="resume-builder__mode-dot" aria-hidden="true" />}
                  </button>
                </div>
                <div className="resume-builder__mode-meta">
                  <span>
                    {design ? `Custom design: ${effectiveDesign.preset}` : `Baseline template: ${template}`}
                  </span>
                  {designWarnings.length > 0 && (
                    <span className="resume-builder__mode-warn">
                      {designWarnings.length} layout notice{designWarnings.length > 1 ? "s" : ""}
                    </span>
                  )}
                </div>
              </div>

              <div className="resume-builder__grid">
                {/* LEFT: Content Forms or Live Design Studio */}
                <div className="resume-builder__editor">
                  {activePanelTab === "design" ? (
                    <ResumeDesignPanel
                      design={effectiveDesign}
                      isCustomized={Boolean(design)}
                      autosaveStatus={autosaveStatus}
                      warnings={designWarnings}
                      onSelectPreset={handleSelectPreset}
                      onUpdateDesign={handleUpdateDesign}
                      onResetToPreset={handleResetToPreset}
                      onRevertDefault={handleRevertDesignDefault}
                      onCloseMobile={() => setActivePanelTab("content")}
                    />
                  ) : (
                    <>
                {/* Document Metadata */}
                <div className="glass-card glass-card--static resume-builder__section">
                  <div className="resume-builder__section-head">
                    <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Resume Settings</h2>
                  </div>
                  <div className="resume-builder__row-2">
                    <div>
                      <label htmlFor="rb-doc-title" style={{ display: "block", fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>
                        Document Title *
                      </label>
                      <input
                        id="rb-doc-title"
                        type="text"
                        className="form-input"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="e.g. Backend Engineer Resume"
                      />
                    </div>
                    <div>
                      <label htmlFor="rb-target-role" style={{ display: "block", fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>
                        Target Role (for AI Improve)
                      </label>
                      <input
                        id="rb-target-role"
                        type="text"
                        className="form-input"
                        value={targetRole}
                        onChange={(e) => setTargetRole(e.target.value)}
                        placeholder="e.g. Senior Backend Engineer"
                      />
                    </div>
                  </div>
                </div>

                {/* Collapsible Client-Side ATS Check + JD Keyword Matcher */}
                <div className="glass-card glass-card--static resume-builder__section resume-builder__ats-panel">
                  <div className="resume-builder__section-head">
                    <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", flexWrap: "wrap" }}>
                      <h2 style={{ margin: 0, fontSize: "1.08rem" }}>ATS Check</h2>
                      <span
                        className="status-pill"
                        style={{
                          color:
                            atsReport.score >= 80
                              ? "var(--accent-mint)"
                              : atsReport.score >= 55
                              ? "var(--accent-amber)"
                              : "var(--accent-coral)",
                        }}
                      >
                        Score: {atsReport.score} / 100
                      </span>
                      <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                        {atsReport.passedCount}/{atsReport.totalCount} checks passed
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn--ghost"
                      style={{ padding: "0.35rem 0.75rem", fontSize: "0.8rem" }}
                      onClick={() => setIsAtsOpen((prev) => !prev)}
                    >
                      {isAtsOpen ? "Hide Checklist ▲" : "Show Checklist ▼"}
                    </button>
                  </div>

                  {isAtsOpen && (
                    <div style={{ display: "grid", gap: "0.85rem" }}>
                      <div className="resume-builder__ats-list">
                        {atsReport.checks.map((item) => (
                          <div key={item.id} className="resume-builder__ats-item">
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 600, color: "var(--title)" }}>{item.label}</div>
                              {!item.passed && (
                                <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                                  Tip: {item.tip}
                                </div>
                              )}
                            </div>
                            <span
                              style={{
                                fontWeight: 700,
                                fontSize: "0.75rem",
                                whiteSpace: "nowrap",
                                color: item.passed ? "var(--accent-mint)" : "var(--accent-coral)",
                              }}
                            >
                              {item.passed ? "PASS" : "FIX"}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Optional Job Description Keyword Check */}
                      <div
                        style={{
                          borderTop: "1px solid var(--border-subtle, rgba(255,255,255,0.1))",
                          paddingTop: "0.85rem",
                          display: "grid",
                          gap: "0.55rem",
                        }}
                      >
                        <div className="resume-builder__section-head">
                          <label htmlFor="rb-jd-check" style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--title)" }}>
                            Job Description Keyword Check (Optional)
                          </label>
                          <button
                            type="button"
                            className="btn btn--outline"
                            style={{ padding: "0.38rem 0.85rem", fontSize: "0.78rem" }}
                            disabled={isCheckingJd}
                            onClick={handleCheckJdKeywords}
                          >
                            {isCheckingJd ? "Checking..." : "Check JD Keywords"}
                          </button>
                        </div>
                        <textarea
                          id="rb-jd-check"
                          rows={3}
                          className="form-input"
                          value={jdText}
                          onChange={(e) => setJdText(e.target.value)}
                          placeholder="Paste a target job description to check missing keywords..."
                        />
                        {jdResult && (
                          <div
                            className="resume-builder__subcard"
                            style={{ gap: "0.5rem" }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "0.5rem" }}>
                              <strong style={{ color: "var(--title)", fontSize: "0.86rem" }}>
                                {jdResult.scoringStatus === "insufficient_data" || typeof jdResult.score !== "number"
                                  ? "JD Skill Match: Insufficient data"
                                  : `JD Skill Match: ${jdResult.score}%`}
                              </strong>
                              <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                                Matched {jdResult.summary?.matchedCount || 0} of {jdResult.summary?.totalJobSkillsRequired || 0}
                              </span>
                            </div>
                            {jdResult.scoringStatus === "insufficient_data" || (jdResult.summary?.totalJobSkillsRequired || 0) === 0 ? (
                              <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                                {jdResult.message || "No recognizable technical skills found in this job description."}
                              </span>
                            ) : jdResult.missingKeywords?.length > 0 ? (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", alignItems: "center" }}>
                                <span style={{ fontSize: "0.78rem", color: "var(--accent-coral)", fontWeight: 700 }}>
                                  Missing:
                                </span>
                                {jdResult.missingKeywords.map((kw) => (
                                  <span
                                    key={kw}
                                    style={{
                                      fontSize: "0.76rem",
                                      padding: "0.18rem 0.55rem",
                                      borderRadius: "999px",
                                      background: isLight ? "rgba(225, 29, 72, 0.08)" : "rgba(255, 77, 109, 0.14)",
                                      color: "var(--accent-coral)",
                                      border: "1px solid rgba(255, 77, 109, 0.25)",
                                    }}
                                  >
                                    {kw}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span style={{ fontSize: "0.8rem", color: "var(--accent-mint)", fontWeight: 600 }}>
                                All detected JD keywords are present in this resume.
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Personal Information */}
                <div className="glass-card glass-card--static resume-builder__section">
                  <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Personal Information</h2>
                  <div className="resume-builder__row-2">
                    <div>
                      <label htmlFor="rb-name" style={{ display: "block", fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>Full Name</label>
                      <input id="rb-name" type="text" className="form-input" value={data.personal.name} onChange={(e) => updatePersonalField("name", e.target.value)} placeholder="Jordan Patel" />
                    </div>
                    <div>
                      <label htmlFor="rb-headline" style={{ display: "block", fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>Headline</label>
                      <input id="rb-headline" type="text" className="form-input" value={data.personal.headline} onChange={(e) => updatePersonalField("headline", e.target.value)} placeholder="e.g. Software Engineer @ CloudScale" />
                    </div>
                  </div>
                  <div className="resume-builder__row-2">
                    <div>
                      <label htmlFor="rb-email" style={{ display: "block", fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>Email</label>
                      <input id="rb-email" type="email" className="form-input" value={data.personal.email} onChange={(e) => updatePersonalField("email", e.target.value)} placeholder="jordan@example.com" />
                    </div>
                    <div>
                      <label htmlFor="rb-phone" style={{ display: "block", fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>Phone</label>
                      <input id="rb-phone" type="text" className="form-input" value={data.personal.phone} onChange={(e) => updatePersonalField("phone", e.target.value)} placeholder="+1 555-019-4820" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="rb-location" style={{ display: "block", fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>Location</label>
                    <input id="rb-location" type="text" className="form-input" value={data.personal.location} onChange={(e) => updatePersonalField("location", e.target.value)} placeholder="Austin, TX" />
                  </div>
                  <div style={{ display: "grid", gap: "0.5rem" }}>
                    <div className="resume-builder__section-head">
                      <span style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>Links (GitHub, LinkedIn, Portfolio)</span>
                      <button
                        type="button"
                        className="btn btn--outline"
                        style={{ padding: "0.35rem 0.75rem", fontSize: "0.78rem" }}
                        onClick={() => updatePersonalField("links", [...data.personal.links, ""])}
                      >
                        + Add Link
                      </button>
                    </div>
                    {data.personal.links.map((link, idx) => (
                      <div key={idx} className="resume-builder__bullet-row">
                        <input
                          id={`rb-link-${idx}`}
                          name={`personalLink_${idx}`}
                          aria-label={`Personal link ${idx + 1}`}
                          type="text"
                          className="form-input"
                          value={link}
                          onChange={(e) =>
                            updatePersonalField(
                              "links",
                              data.personal.links.map((l, i) => (i === idx ? e.target.value : l))
                            )
                          }
                          placeholder="https://github.com/username"
                        />
                        {data.personal.links.length > 1 && (
                          <button
                            type="button"
                            className="btn btn--ghost"
                            style={{ padding: "0.5rem 0.75rem", fontSize: "0.8rem" }}
                            onClick={() =>
                              updatePersonalField(
                                "links",
                                data.personal.links.filter((_, i) => i !== idx)
                              )
                            }
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Summary */}
                <div className="glass-card glass-card--static resume-builder__section">
                  <div className="resume-builder__section-head">
                    <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Professional Summary</h2>
                    <button
                      type="button"
                      className="btn btn--outline"
                      style={{ padding: "0.4rem 0.85rem", fontSize: "0.8rem" }}
                      disabled={improvingKey === "summary"}
                      onClick={() =>
                        handleImprove({
                          key: "summary",
                          kind: "summary",
                          text: data.summary,
                          onApply: (improved) => setData((prev) => ({ ...prev, summary: improved })),
                        })
                      }
                    >
                      {improvingKey === "summary" ? "Improving..." : "Improve with AI"}
                    </button>
                  </div>
                  <textarea
                    id="rb-summary"
                    name="summary"
                    aria-label="Professional Summary"
                    className="form-input"
                    rows={3}
                    value={data.summary}
                    onChange={(e) => setData((prev) => ({ ...prev, summary: e.target.value }))}
                    placeholder="Concise summary of your core engineering strengths and focus areas..."
                  />
                </div>

                {/* Skills (Grouped Categories or Legacy Flat List) */}
                <div className="glass-card glass-card--static resume-builder__section">
                  <div className="resume-builder__section-head">
                    <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Skills &amp; Certifications</h2>
                    <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className={`btn ${data.skillMode === "grouped" ? "btn--primary" : "btn--ghost"}`}
                        style={{ padding: "0.35rem 0.75rem", fontSize: "0.78rem" }}
                        onClick={() => toggleSkillMode("grouped")}
                      >
                        Grouped Categories
                      </button>
                      <button
                        type="button"
                        className={`btn ${data.skillMode === "flat" ? "btn--primary" : "btn--ghost"}`}
                        style={{ padding: "0.35rem 0.75rem", fontSize: "0.78rem" }}
                        onClick={() => toggleSkillMode("flat")}
                      >
                        Flat List
                      </button>
                    </div>
                  </div>

                  {data.skillMode === "grouped" ? (
                    <div style={{ display: "grid", gap: "0.65rem" }}>
                      <div className="resume-builder__section-head">
                        <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                          Add categories with comma-separated skills
                        </span>
                        <button
                          type="button"
                          className="btn btn--outline"
                          style={{ padding: "0.35rem 0.75rem", fontSize: "0.78rem" }}
                          onClick={() =>
                            setData((prev) => ({
                              ...prev,
                              groupedSkills: [...(prev.groupedSkills || []), { category: "", itemsText: "" }],
                            }))
                          }
                        >
                          + Add Category
                        </button>
                      </div>
                      {(data.groupedSkills || []).map((group, gIdx) => (
                        <div key={gIdx} className="resume-builder__subcard">
                          <div className="resume-builder__bullet-row">
                            <input
                              id={`rb-skill-cat-${gIdx}`}
                              name={`skillCategory_${gIdx}`}
                              aria-label={`Skill category ${gIdx + 1}`}
                              type="text"
                              className="form-input"
                              value={group.category}
                              onChange={(e) =>
                                setData((prev) => ({
                                  ...prev,
                                  groupedSkills: prev.groupedSkills.map((item, i) =>
                                    i === gIdx ? { ...item, category: e.target.value } : item
                                  ),
                                }))
                              }
                              placeholder="Category (e.g. Programming Languages)"
                            />
                            <button
                              type="button"
                              className="btn btn--danger"
                              style={{ padding: "0.45rem 0.75rem", fontSize: "0.78rem" }}
                              onClick={() =>
                                setData((prev) => ({
                                  ...prev,
                                  groupedSkills: prev.groupedSkills.filter((_, i) => i !== gIdx),
                                }))
                              }
                            >
                              Remove
                            </button>
                          </div>
                          <input
                            id={`rb-skill-items-${gIdx}`}
                            name={`skillItems_${gIdx}`}
                            aria-label={`Skill items for category ${gIdx + 1}`}
                            type="text"
                            className="form-input"
                            value={group.itemsText}
                            onChange={(e) =>
                              setData((prev) => ({
                                ...prev,
                                groupedSkills: prev.groupedSkills.map((item, i) =>
                                  i === gIdx ? { ...item, itemsText: e.target.value } : item
                                ),
                              }))
                            }
                            placeholder="Comma-separated items (e.g. JavaScript, Python, SQL)"
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <>
                      <div className="resume-builder__bullet-row">
                        <input
                          id="rb-skill-draft"
                          name="skillDraft"
                          aria-label="Add skills"
                          type="text"
                          className="form-input"
                          value={skillDraft}
                          onChange={(e) => setSkillDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addFlatSkillsFromDraft();
                            }
                          }}
                          placeholder="Add skills comma-separated (e.g. React, Node.js, PostgreSQL)"
                        />
                        <button type="button" className="btn btn--outline" onClick={addFlatSkillsFromDraft}>
                          + Add Skills
                        </button>
                      </div>
                      {(data.flatSkills || []).length > 0 && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                          {data.flatSkills.map((skill, sIdx) => (
                            <button
                              key={`${skill}-${sIdx}`}
                              type="button"
                              className="status-pill"
                              style={{ cursor: "pointer" }}
                              title="Click to remove skill"
                              onClick={() =>
                                setData((prev) => ({
                                  ...prev,
                                  flatSkills: prev.flatSkills.filter((_, i) => i !== sIdx),
                                }))
                              }
                            >
                              <span>{skill}</span>
                              <span>×</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  {/* Certifications */}
                  <div className="resume-builder__bullet-row" style={{ marginTop: "0.35rem" }}>
                    <input
                      id="rb-cert-draft"
                      name="certificationDraft"
                      aria-label="Add certification"
                      type="text"
                      className="form-input"
                      value={certDraft}
                      onChange={(e) => setCertDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addCertification();
                        }
                      }}
                      placeholder="Add certification (e.g. AWS Certified Developer - May 2024)"
                    />
                    <button type="button" className="btn btn--outline" onClick={addCertification}>
                      + Add Cert
                    </button>
                  </div>
                  {data.certifications.length > 0 && (
                    <div style={{ display: "grid", gap: "0.4rem" }}>
                      {data.certifications.map((cert, cIdx) => (
                        <div key={cIdx} className="resume-builder__bullet-row">
                          <input
                            id={`rb-cert-${cIdx}`}
                            name={`certification_${cIdx}`}
                            aria-label={`Certification ${cIdx + 1}`}
                            type="text"
                            className="form-input"
                            value={cert}
                            onChange={(e) =>
                              setData((prev) => ({
                                ...prev,
                                certifications: prev.certifications.map((item, i) => (i === cIdx ? e.target.value : item)),
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="btn btn--ghost"
                            style={{ padding: "0.5rem 0.7rem", fontSize: "0.78rem" }}
                            onClick={() =>
                              setData((prev) => ({
                                ...prev,
                                certifications: prev.certifications.filter((_, i) => i !== cIdx),
                              }))
                            }
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Experience */}
                <div className="glass-card glass-card--static resume-builder__section">
                  <div className="resume-builder__section-head">
                    <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Experience</h2>
                    <button
                      type="button"
                      className="btn btn--outline"
                      style={{ padding: "0.4rem 0.85rem", fontSize: "0.8rem" }}
                      onClick={() =>
                        setData((prev) => ({
                          ...prev,
                          experience: [
                            ...prev.experience,
                            { company: "", role: "", location: "", start: "", end: "", bullets: [""] },
                          ],
                        }))
                      }
                    >
                      + Add Experience
                    </button>
                  </div>

                  {data.experience.map((exp, expIdx) => (
                    <div key={expIdx} className="resume-builder__subcard">
                      <div className="resume-builder__section-head">
                        <strong style={{ color: "var(--title)", fontSize: "0.9rem" }}>Role #{expIdx + 1}</strong>
                        <button
                          type="button"
                          className="btn btn--danger"
                          style={{ padding: "0.3rem 0.7rem", fontSize: "0.78rem" }}
                          onClick={() =>
                            setData((prev) => ({
                              ...prev,
                              experience: prev.experience.filter((_, i) => i !== expIdx),
                            }))
                          }
                        >
                          Remove
                        </button>
                      </div>
                      <div className="resume-builder__row-2">
                        <input id={`rb-exp-${expIdx}-role`} name={`expRole_${expIdx}`} aria-label={`Experience ${expIdx + 1} role`} type="text" className="form-input" value={exp.role} onChange={(e) => updateExperience(expIdx, { role: e.target.value })} placeholder="Role (e.g. Backend Engineer)" />
                        <input id={`rb-exp-${expIdx}-company`} name={`expCompany_${expIdx}`} aria-label={`Experience ${expIdx + 1} company`} type="text" className="form-input" value={exp.company} onChange={(e) => updateExperience(expIdx, { company: e.target.value })} placeholder="Company" />
                      </div>
                      <div className="resume-builder__row-2">
                        <input id={`rb-exp-${expIdx}-location`} name={`expLocation_${expIdx}`} aria-label={`Experience ${expIdx + 1} location`} type="text" className="form-input" value={exp.location} onChange={(e) => updateExperience(expIdx, { location: e.target.value })} placeholder="Location (e.g. Austin, TX)" />
                        <div className="resume-builder__row-2">
                          <input id={`rb-exp-${expIdx}-start`} name={`expStart_${expIdx}`} aria-label={`Experience ${expIdx + 1} start date`} type="text" className="form-input" value={exp.start} onChange={(e) => updateExperience(expIdx, { start: e.target.value })} placeholder="Start (e.g. Jan 2024)" />
                          <input id={`rb-exp-${expIdx}-end`} name={`expEnd_${expIdx}`} aria-label={`Experience ${expIdx + 1} end date`} type="text" className="form-input" value={exp.end} onChange={(e) => updateExperience(expIdx, { end: e.target.value })} placeholder="End (e.g. Present)" />
                        </div>
                      </div>

                      <div style={{ display: "grid", gap: "0.5rem" }}>
                        <div className="resume-builder__section-head">
                          <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Impact Bullets</span>
                          <button
                            type="button"
                            className="btn btn--outline"
                            style={{ padding: "0.3rem 0.7rem", fontSize: "0.75rem" }}
                            onClick={() => updateExperience(expIdx, { bullets: [...exp.bullets, ""] })}
                          >
                            + Add Bullet
                          </button>
                        </div>
                        {exp.bullets.map((bullet, bIdx) => {
                          const key = `exp-${expIdx}-${bIdx}`;
                          return (
                            <div key={bIdx} className="resume-builder__bullet-row">
                              <input
                                id={`rb-exp-${expIdx}-bullet-${bIdx}`}
                                name={`expBullet_${expIdx}_${bIdx}`}
                                aria-label={`Experience ${expIdx + 1} bullet ${bIdx + 1}`}
                                type="text"
                                className="form-input"
                                value={bullet}
                                onChange={(e) =>
                                  updateExperience(expIdx, {
                                    bullets: exp.bullets.map((b, i) => (i === bIdx ? e.target.value : b)),
                                  })
                                }
                                placeholder="e.g. Built REST APIs with Node.js and PostgreSQL"
                              />
                              <button
                                type="button"
                                className="btn btn--outline"
                                style={{ padding: "0.5rem 0.8rem", fontSize: "0.78rem" }}
                                disabled={improvingKey === key}
                                onClick={() =>
                                  handleImprove({
                                    key,
                                    kind: "bullet",
                                    text: bullet,
                                    onApply: (improved) =>
                                      updateExperience(expIdx, {
                                        bullets: exp.bullets.map((b, i) => (i === bIdx ? improved : b)),
                                      }),
                                  })
                                }
                              >
                                {improvingKey === key ? "..." : "Improve with AI"}
                              </button>
                              <button
                                type="button"
                                className="btn btn--ghost"
                                style={{ padding: "0.5rem 0.7rem", fontSize: "0.78rem" }}
                                aria-label="Remove bullet"
                                onClick={() =>
                                  updateExperience(expIdx, {
                                    bullets: exp.bullets.filter((_, i) => i !== bIdx),
                                  })
                                }
                              >
                                ✕
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Projects */}
                <div className="glass-card glass-card--static resume-builder__section">
                  <div className="resume-builder__section-head">
                    <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Projects</h2>
                    <button
                      type="button"
                      className="btn btn--outline"
                      style={{ padding: "0.4rem 0.85rem", fontSize: "0.8rem" }}
                      onClick={() =>
                        setData((prev) => ({
                          ...prev,
                          projects: [...prev.projects, { name: "", tech: "", bullets: [""] }],
                        }))
                      }
                    >
                      + Add Project
                    </button>
                  </div>

                  {data.projects.map((proj, pIdx) => (
                    <div key={pIdx} className="resume-builder__subcard">
                      <div className="resume-builder__section-head">
                        <strong style={{ color: "var(--title)", fontSize: "0.9rem" }}>Project #{pIdx + 1}</strong>
                        <button
                          type="button"
                          className="btn btn--danger"
                          style={{ padding: "0.3rem 0.7rem", fontSize: "0.78rem" }}
                          onClick={() =>
                            setData((prev) => ({
                              ...prev,
                              projects: prev.projects.filter((_, i) => i !== pIdx),
                            }))
                          }
                        >
                          Remove
                        </button>
                      </div>
                      <div className="resume-builder__row-2">
                        <input id={`rb-proj-${pIdx}-name`} name={`projName_${pIdx}`} aria-label={`Project ${pIdx + 1} name`} type="text" className="form-input" value={proj.name} onChange={(e) => updateProject(pIdx, { name: e.target.value })} placeholder="Project Name" />
                        <input id={`rb-proj-${pIdx}-tech`} name={`projTech_${pIdx}`} aria-label={`Project ${pIdx + 1} tech stack`} type="text" className="form-input" value={proj.tech} onChange={(e) => updateProject(pIdx, { tech: e.target.value })} placeholder="Tech Stack (e.g. React.js, Node.js, Redis)" />
                      </div>
                      <div style={{ display: "grid", gap: "0.5rem" }}>
                        <div className="resume-builder__section-head">
                          <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Project Bullets</span>
                          <button
                            type="button"
                            className="btn btn--outline"
                            style={{ padding: "0.3rem 0.7rem", fontSize: "0.75rem" }}
                            onClick={() => updateProject(pIdx, { bullets: [...proj.bullets, ""] })}
                          >
                            + Add Bullet
                          </button>
                        </div>
                        {proj.bullets.map((bullet, bIdx) => {
                          const key = `proj-${pIdx}-${bIdx}`;
                          return (
                            <div key={bIdx} className="resume-builder__bullet-row">
                              <input
                                id={`rb-proj-${pIdx}-bullet-${bIdx}`}
                                name={`projBullet_${pIdx}_${bIdx}`}
                                aria-label={`Project ${pIdx + 1} bullet ${bIdx + 1}`}
                                type="text"
                                className="form-input"
                                value={bullet}
                                onChange={(e) =>
                                  updateProject(pIdx, {
                                    bullets: proj.bullets.map((b, i) => (i === bIdx ? e.target.value : b)),
                                  })
                                }
                                placeholder="e.g. Implemented caching layer with Redis"
                              />
                              <button
                                type="button"
                                className="btn btn--outline"
                                style={{ padding: "0.5rem 0.8rem", fontSize: "0.78rem" }}
                                disabled={improvingKey === key}
                                onClick={() =>
                                  handleImprove({
                                    key,
                                    kind: "bullet",
                                    text: bullet,
                                    onApply: (improved) =>
                                      updateProject(pIdx, {
                                        bullets: proj.bullets.map((b, i) => (i === bIdx ? improved : b)),
                                      }),
                                  })
                                }
                              >
                                {improvingKey === key ? "..." : "Improve with AI"}
                              </button>
                              <button
                                type="button"
                                className="btn btn--ghost"
                                style={{ padding: "0.5rem 0.7rem", fontSize: "0.78rem" }}
                                aria-label="Remove project bullet"
                                onClick={() =>
                                  updateProject(pIdx, {
                                    bullets: proj.bullets.filter((_, i) => i !== bIdx),
                                  })
                                }
                              >
                                ✕
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Education */}
                <div className="glass-card glass-card--static resume-builder__section">
                  <div className="resume-builder__section-head">
                    <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Education</h2>
                    <button
                      type="button"
                      className="btn btn--outline"
                      style={{ padding: "0.4rem 0.85rem", fontSize: "0.8rem" }}
                      onClick={() =>
                        setData((prev) => ({
                          ...prev,
                          education: [
                            ...prev.education,
                            { institution: "", school: "", degree: "", field: "", location: "", start: "", end: "", details: "" },
                          ],
                        }))
                      }
                    >
                      + Add Education
                    </button>
                  </div>
                  {data.education.map((edu, edIdx) => (
                    <div key={edIdx} className="resume-builder__subcard">
                      <div className="resume-builder__section-head">
                        <strong style={{ color: "var(--title)", fontSize: "0.9rem" }}>Education #{edIdx + 1}</strong>
                        <button
                          type="button"
                          className="btn btn--danger"
                          style={{ padding: "0.3rem 0.7rem", fontSize: "0.78rem" }}
                          onClick={() =>
                            setData((prev) => ({
                              ...prev,
                              education: prev.education.filter((_, i) => i !== edIdx),
                            }))
                          }
                        >
                          Remove
                        </button>
                      </div>
                      <div className="resume-builder__row-2">
                        <input
                          id={`rb-edu-${edIdx}-institution`}
                          name={`eduInstitution_${edIdx}`}
                          aria-label={`Education ${edIdx + 1} institution`}
                          type="text"
                          className="form-input"
                          value={edu.institution || edu.school}
                          onChange={(e) =>
                            updateEducation(edIdx, { institution: e.target.value, school: e.target.value })
                          }
                          placeholder="University / Institution"
                        />
                        <input
                          id={`rb-edu-${edIdx}-location`}
                          name={`eduLocation_${edIdx}`}
                          aria-label={`Education ${edIdx + 1} location`}
                          type="text"
                          className="form-input"
                          value={edu.location}
                          onChange={(e) => updateEducation(edIdx, { location: e.target.value })}
                          placeholder="City (e.g. Austin, TX)"
                        />
                      </div>
                      <div className="resume-builder__row-2">
                        <input
                          id={`rb-edu-${edIdx}-degree`}
                          name={`eduDegree_${edIdx}`}
                          aria-label={`Education ${edIdx + 1} degree`}
                          type="text"
                          className="form-input"
                          value={edu.degree}
                          onChange={(e) => updateEducation(edIdx, { degree: e.target.value })}
                          placeholder="Degree (e.g. B.S. in Computer Science)"
                        />
                        <div className="resume-builder__row-2">
                          <input
                            id={`rb-edu-${edIdx}-start`}
                            name={`eduStart_${edIdx}`}
                            aria-label={`Education ${edIdx + 1} start date`}
                            type="text"
                            className="form-input"
                            value={edu.start}
                            onChange={(e) => updateEducation(edIdx, { start: e.target.value })}
                            placeholder="Start (e.g. 2020)"
                          />
                          <input
                            id={`rb-edu-${edIdx}-end`}
                            name={`eduEnd_${edIdx}`}
                            aria-label={`Education ${edIdx + 1} end date`}
                            type="text"
                            className="form-input"
                            value={edu.end}
                            onChange={(e) => updateEducation(edIdx, { end: e.target.value })}
                            placeholder="End (e.g. 2024)"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                    </>
                  )}
              </div>

              {/* RIGHT: Live Single-Column ATS-Safe Preview */}
              <div
                className={`resume-builder__preview-wrap ${
                  activePanelTab === "design" ? "resume-builder__preview-wrap--design-open" : ""
                }`}
              >
                <div className="resume-builder__section-head resume-builder__preview-bar">
                  <span className="eyebrow" style={{ margin: 0 }}>
                    Live ATS Preview ({design ? effectiveDesign.preset : template})
                  </span>
                  <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                    Single-column · A4 White Paper · Print-safe
                  </span>
                </div>

                <div className="resume-builder__preview-frame">
                  {design && (
                    <style>{`@media print { @page { size: A4; margin: ${design.margin}mm; } }`}</style>
                  )}
                  <article
                    id="resume-print-sheet"
                    className={`resume-preview-sheet resume-preview--${template}${
                      design ? " resume-preview--designed" : ""
                    }`}
                    data-heading-style={design?.headingStyle}
                    data-bullet-style={design?.bulletStyle}
                    data-density={design?.density}
                    data-name-align={design?.nameAlign}
                    style={design ? buildPreviewDesignVars(design) : undefined}
                    aria-label="Live ATS resume preview"
                  >
                    <header className="resume-preview-sheet__header">
                      <h2 className="resume-preview-sheet__name">
                        {previewData.personal.name || title || "Your Name"}
                      </h2>
                      {previewData.personal.headline && (
                        <div className="resume-preview-sheet__headline">
                          {previewData.personal.headline}
                        </div>
                      )}
                      {plainContactItems.length > 0 && (
                        <div className="resume-preview-sheet__contact">
                          {isProOrFresher ? (
                            [
                              previewData.personal.email && { text: previewData.personal.email },
                              previewData.personal.phone && { text: previewData.personal.phone },
                              previewData.personal.location && { text: previewData.personal.location },
                              ...previewData.personal.links.map((raw) => ({
                                text: formatLinkLabel(raw),
                                href: /^https?:\/\//i.test(raw) ? raw : `https://${raw}`,
                              })),
                            ]
                              .filter(Boolean)
                              .map((part, idx) => (
                                <span key={idx}>
                                  {idx > 0 ? " | " : ""}
                                  {part.href ? (
                                    <a
                                      href={part.href}
                                      target="_blank"
                                      rel="noreferrer"
                                      style={{ color: "inherit", textDecoration: "none" }}
                                    >
                                      {part.text}
                                    </a>
                                  ) : (
                                    part.text
                                  )}
                                </span>
                              ))
                          ) : (
                            plainContactItems.join(" | ")
                          )}
                        </div>
                      )}
                    </header>

                    {sectionOrder.map((key) => renderPreviewSection(key))}
                  </article>
                </div>
              </div>
            </div>
            </>
          )}
        </section>
      </div>

      {/* Import from Uploaded Resume Modal */}
      {showImportModal && (
        <div
          className="nexa-modal-backdrop"
          role="presentation"
          onClick={() => !importingId && setShowImportModal(false)}
        >
          <div
            className="nexa-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-resume-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="nexa-modal__header">
              <div>
                <h2 id="import-resume-modal-title" style={{ margin: 0, fontSize: "1.2rem" }}>
                  Import from my uploaded resume
                </h2>
                <p style={{ margin: "0.25rem 0 0", fontSize: "0.85rem", color: "var(--text-muted)" }}>
                  Select an uploaded PDF or DOCX resume to preload into a new Resume Builder draft.
                </p>
              </div>
              <button
                type="button"
                className="nexa-modal__close"
                aria-label="Close modal"
                onClick={() => !importingId && setShowImportModal(false)}
              >
                ✕
              </button>
            </div>

            {loadingUploaded ? (
              <div style={{ padding: "2rem", textAlign: "center" }}>
                <Loader />
              </div>
            ) : uploadedResumes.length === 0 ? (
              <div style={{ padding: "1.5rem 0", textAlign: "center" }}>
                <p style={{ color: "var(--text-muted)", marginBottom: "1rem" }}>
                  You have not uploaded any resumes yet. Upload a PDF or DOCX in your Resume Library first.
                </p>
                <Link to="/resumes" className="btn btn--primary" onClick={() => setShowImportModal(false)}>
                  Go to Resume Library →
                </Link>
              </div>
            ) : (
              <div style={{ display: "grid", gap: "0.75rem", maxHeight: "55vh", overflowY: "auto" }}>
                {uploadedResumes.map((r) => (
                  <div
                    key={r.id}
                    className="resume-builder__subcard"
                    style={{
                      display: "flex",
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "0.75rem",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ color: "var(--title)", display: "block", fontSize: "0.95rem" }}>
                        {r.file_name}
                      </strong>
                      <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                        Uploaded {r.created_at ? new Date(r.created_at).toLocaleDateString() : ""}
                        {Array.isArray(r.extracted_data?.skills) && r.extracted_data.skills.length > 0
                          ? ` · ${r.extracted_data.skills.length} detected skills`
                          : ""}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn--primary"
                      style={{ padding: "0.45rem 1rem", fontSize: "0.84rem" }}
                      disabled={Boolean(importingId)}
                      onClick={() => handleImportResume(r.id)}
                    >
                      {importingId === r.id ? "Importing..." : "Import →"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
