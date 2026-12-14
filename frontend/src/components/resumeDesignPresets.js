export const STANDARD_SECTIONS = [
  { id: "summary", label: "Summary" },
  { id: "skills", label: "Skills" },
  { id: "experience", label: "Experience" },
  { id: "projects", label: "Projects" },
  { id: "education", label: "Education" },
  { id: "certifications", label: "Certifications" },
];

export const DEFAULT_SECTION_ORDER = STANDARD_SECTIONS.map((s) => s.id);

export const FONT_PAIR_OPTIONS = [
  {
    id: "humanist-sans",
    label: "Clean Sans (Calibri / Arial)",
    headingStack: 'Calibri, "Segoe UI", Arial, sans-serif',
    bodyStack: 'Calibri, "Segoe UI", Arial, sans-serif',
    isSystem: true,
  },
  {
    id: "editorial-serif",
    label: "Editorial Serif (Georgia)",
    headingStack: 'Georgia, "Times New Roman", serif',
    bodyStack: 'Georgia, "Times New Roman", serif',
    isSystem: true,
  },
  {
    id: "newspaper-mix",
    label: "Broadsheet Mix (Georgia + Arial)",
    headingStack: 'Georgia, "Times New Roman", serif',
    bodyStack: 'Arial, Helvetica, sans-serif',
    isSystem: true,
  },
  {
    id: "classic-office",
    label: "Corporate Serif + Sans (Cambria + Calibri)",
    headingStack: 'Cambria, Georgia, serif',
    bodyStack: 'Calibri, Arial, sans-serif',
    isSystem: true,
  },
  {
    id: "modern-sans",
    label: "Inter Geometric",
    headingStack: '"Inter", Arial, Helvetica, sans-serif',
    bodyStack: '"Inter", Arial, Helvetica, sans-serif',
    isSystem: false,
  },
  {
    id: "technical-grotesk",
    label: "Space Grotesk + Inter",
    headingStack: '"Space Grotesk", "Inter", Arial, sans-serif',
    bodyStack: '"Inter", Arial, Helvetica, sans-serif',
    isSystem: false,
  },
];

export const ACCENT_SWATCHES = [
  { hex: "#111827", name: "Pure Ink" },
  { hex: "#1f2937", name: "Charcoal" },
  { hex: "#047857", name: "Deep Emerald" },
  { hex: "#0f766e", name: "Forest Teal" },
  { hex: "#1e3a8a", name: "Harbor Navy" },
  { hex: "#3730a3", name: "Indigo Slate" },
  { hex: "#7c2d12", name: "Oxblood" },
  { hex: "#334155", name: "Graphite" },
];

export const DESIGN_PRESETS = [
  {
    id: "executive-editorial",
    name: "Executive Serif",
    tag: "Quiet, measured authority",
    settings: {
      preset: "executive-editorial",
      accent: "#1f2937",
      fontPair: "editorial-serif",
      bodySize: 10.5,
      lineHeight: 1.42,
      margin: 18,
      density: "normal",
      headingStyle: "underline",
      bulletStyle: "dot",
      nameAlign: "left",
      nameSize: 26,
      sectionOrder: [...DEFAULT_SECTION_ORDER],
      atsMode: true,
    },
  },
  {
    id: "broadsheet",
    name: "The Broadsheet",
    tag: "Crisp newspaper rules, high legibility",
    settings: {
      preset: "broadsheet",
      accent: "#111827",
      fontPair: "newspaper-mix",
      bodySize: 10,
      lineHeight: 1.26,
      margin: 14,
      density: "compact",
      headingStyle: "rule",
      bulletStyle: "square",
      nameAlign: "center",
      nameSize: 28,
      sectionOrder: [...DEFAULT_SECTION_ORDER],
      atsMode: true,
    },
  },
  {
    id: "emerald-slate",
    name: "Verdant Line",
    tag: "Single emerald bar, balanced pace",
    settings: {
      preset: "emerald-slate",
      accent: "#047857",
      fontPair: "humanist-sans",
      bodySize: 10.5,
      lineHeight: 1.38,
      margin: 16,
      density: "normal",
      headingStyle: "bar",
      bulletStyle: "dot",
      nameAlign: "left",
      nameSize: 25,
      sectionOrder: [...DEFAULT_SECTION_ORDER],
      atsMode: true,
    },
  },
  {
    id: "cobalt-brief",
    name: "Harbor Brief",
    tag: "Classic office pairing, navy accent",
    settings: {
      preset: "cobalt-brief",
      accent: "#1e3a8a",
      fontPair: "classic-office",
      bodySize: 10.5,
      lineHeight: 1.36,
      margin: 16,
      density: "normal",
      headingStyle: "underline",
      bulletStyle: "dot",
      nameAlign: "left",
      nameSize: 25,
      sectionOrder: [...DEFAULT_SECTION_ORDER],
      atsMode: true,
    },
  },
  {
    id: "senior-ledger",
    name: "Senior Compact",
    tag: "Dense layout for long histories",
    settings: {
      preset: "senior-ledger",
      accent: "#334155",
      fontPair: "humanist-sans",
      bodySize: 10,
      lineHeight: 1.24,
      margin: 13,
      density: "compact",
      headingStyle: "caps",
      bulletStyle: "dash",
      nameAlign: "left",
      nameSize: 23,
      sectionOrder: [...DEFAULT_SECTION_ORDER],
      atsMode: true,
    },
  },
  {
    id: "campus-breeze",
    name: "Airy Graduate",
    tag: "Education & projects lead, breathing room",
    settings: {
      preset: "campus-breeze",
      accent: "#0f766e",
      fontPair: "classic-office",
      bodySize: 10.5,
      lineHeight: 1.48,
      margin: 20,
      density: "airy",
      headingStyle: "underline",
      bulletStyle: "dash",
      nameAlign: "center",
      nameSize: 26,
      sectionOrder: ["summary", "education", "projects", "skills", "experience", "certifications"],
      atsMode: true,
    },
  },
  {
    id: "classic-monochrome",
    name: "Pure Ink ATS",
    tag: "Baseline black-on-white parser standard",
    settings: {
      preset: "classic-monochrome",
      accent: "#111827",
      fontPair: "humanist-sans",
      bodySize: 10.5,
      lineHeight: 1.35,
      margin: 15,
      density: "normal",
      headingStyle: "underline",
      bulletStyle: "dot",
      nameAlign: "center",
      nameSize: 24,
      sectionOrder: [...DEFAULT_SECTION_ORDER],
      atsMode: true,
    },
  },
];

export const getPresetById = (presetId) =>
  DESIGN_PRESETS.find((p) => p.id === presetId) || DESIGN_PRESETS[DESIGN_PRESETS.length - 1];

export const getDefaultDesignForTemplate = (template) => {
  if (template === "fresher") return { ...getPresetById("campus-breeze").settings };
  if (template === "classic") return { ...getPresetById("executive-editorial").settings };
  if (template === "modern") return { ...getPresetById("emerald-slate").settings };
  if (template === "compact") return { ...getPresetById("senior-ledger").settings };
  return { ...getPresetById("classic-monochrome").settings };
};

export const normalizeClientDesign = (rawDesign) => {
  if (!rawDesign || typeof rawDesign !== "object") return null;
  const base = getPresetById(rawDesign.preset).settings;
  const order =
    Array.isArray(rawDesign.sectionOrder) && rawDesign.sectionOrder.length === DEFAULT_SECTION_ORDER.length
      ? [...rawDesign.sectionOrder]
      : [...base.sectionOrder];
  return {
    ...base,
    ...rawDesign,
    sectionOrder: order,
  };
};

/**
 * Computes WCAG 2.1 contrast ratio of a #rrggbb hex color against pure white paper (#ffffff).
 */
export const contrastRatioOnWhite = (hex) => {
  const clean = String(hex || "").trim();
  if (!/^#[0-9a-f]{6}$/i.test(clean)) return 21;
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = toLinear(parseInt(clean.slice(1, 3), 16));
  const g = toLinear(parseInt(clean.slice(3, 5), 16));
  const b = toLinear(parseInt(clean.slice(5, 7), 16));
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (1.0 + 0.05) / (luminance + 0.05);
};

export const buildPreviewDesignVars = (design) => {
  if (!design) return {};
  const pair = FONT_PAIR_OPTIONS.find((f) => f.id === design.fontPair) || FONT_PAIR_OPTIONS[0];
  const densityMetrics = {
    compact: { sectionGap: "0.52rem", entryGap: "0.34rem" },
    normal: { sectionGap: "0.75rem", entryGap: "0.5rem" },
    airy: { sectionGap: "1.02rem", entryGap: "0.68rem" },
  }[design.density] || { sectionGap: "0.75rem", entryGap: "0.5rem" };

  return {
    "--resume-accent": design.accent,
    "--resume-heading-font": pair.headingStack,
    "--resume-body-font": pair.bodyStack,
    "--resume-body-size": `${design.bodySize}pt`,
    "--resume-line-height": String(design.lineHeight),
    "--resume-margin": `${design.margin}mm`,
    "--resume-name-size": `${design.nameSize}pt`,
    "--resume-name-align": design.nameAlign,
    "--resume-section-gap": densityMetrics.sectionGap,
    "--resume-entry-gap": densityMetrics.entryGap,
  };
};

export const computeDesignWarnings = (design, preparedData) => {
  if (!design) return [];
  const warnings = [];

  if (design.bodySize < 9.5) {
    warnings.push({
      id: "small-body",
      text: `Small body text (${design.bodySize}pt < 9.5pt) can hurt readability`,
    });
  }

  const contrast = contrastRatioOnWhite(design.accent);
  if (contrast < 4.5) {
    warnings.push({
      id: "low-contrast",
      text: `Low accent contrast (${contrast.toFixed(1)}:1 < 4.5:1 on white)`,
    });
  }

  // Geometric A4 height budget: 297mm height - 2*margin, converted to text lines
  const printableHeightMm = Math.max(80, 297 - 2 * design.margin);
  const lineHeightMm = design.bodySize * 0.352778 * design.lineHeight;
  const densityOverhead = design.density === "airy" ? 1.16 : design.density === "compact" ? 0.94 : 1.04;
  const availableLines = Math.max(20, Math.floor(printableHeightMm / (lineHeightMm * densityOverhead)));

  const charsPerLine = Math.max(62, Math.round((210 - 2 * design.margin) * (10.5 / design.bodySize) * 0.56));
  const skillCount = Array.isArray(preparedData.skills) ? preparedData.skills.length : 0;

  const estimatedLines =
    Math.ceil((design.nameSize * 1.3) / design.bodySize) +
    (preparedData.personal.headline ? 1 : 0) +
    2 +
    (preparedData.summary ? Math.ceil(preparedData.summary.length / charsPerLine) + 2 : 0) +
    (skillCount > 0 ? (typeof preparedData.skills[0] === "string" ? 2 : skillCount) + 2 : 0) +
    (preparedData.experience || []).reduce(
      (sum, e) =>
        sum +
        2 +
        (e.bullets || []).reduce((bSum, b) => bSum + Math.max(1, Math.ceil(b.length / (charsPerLine - 4))), 0),
      preparedData.experience?.length > 0 ? 2 : 0
    ) +
    (preparedData.projects || []).reduce(
      (sum, p) =>
        sum +
        (p.tech ? 2 : 1) +
        (p.bullets || []).reduce((bSum, b) => bSum + Math.max(1, Math.ceil(b.length / (charsPerLine - 4))), 0),
      preparedData.projects?.length > 0 ? 2 : 0
    ) +
    (preparedData.education?.length || 0) * 2 +
    (preparedData.education?.length > 0 ? 2 : 0) +
    (preparedData.certifications?.length || 0) +
    (preparedData.certifications?.length > 0 ? 2 : 0);

  if (estimatedLines > availableLines) {
    warnings.push({
      id: "overflow",
      text: `May overflow 1 A4 page (~${estimatedLines}/${availableLines} lines)`,
    });
  }

  return warnings;
};
