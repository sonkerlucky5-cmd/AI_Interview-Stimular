import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-hot-toast";
import Sidebar from "../components/Sidebar";
import Loader from "../components/Loader";
import useAuth from "../hooks/useAuth";
import {
  listBuilderResumesRequest,
  createBuilderResumeRequest,
  updateBuilderResumeRequest,
  deleteBuilderResumeRequest,
  improveResumeTextRequest,
  saveBuilderAsResumeRequest,
} from "../services/resumeBuilderService";
import { getApiErrorMessage } from "../services/api";

const TEMPLATES = [
  { id: "classic", label: "Classic" },
  { id: "modern", label: "Modern" },
  { id: "compact", label: "Compact" },
];

const createEmptyData = (defaultName = "", defaultEmail = "") => ({
  personal: {
    name: defaultName,
    email: defaultEmail,
    phone: "",
    location: "",
    links: [""],
  },
  summary: "",
  experience: [
    { company: "", role: "", start: "", end: "", bullets: [""] },
  ],
  projects: [],
  education: [
    { school: "", degree: "", field: "", start: "", end: "", details: "" },
  ],
  skills: [],
  certifications: [],
});

const hydrateEditorData = (raw = {}) => {
  const personal = raw.personal || {};
  return {
    personal: {
      name: personal.name || "",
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
      ? raw.education.map((ed) =>
          typeof ed === "string"
            ? { school: ed, degree: "", field: "", start: "", end: "", details: "" }
            : {
                school: ed.school || "",
                degree: ed.degree || "",
                field: ed.field || "",
                start: ed.start || "",
                end: ed.end || "",
                details: ed.details || "",
              }
        )
      : [],
    skills: Array.isArray(raw.skills) ? raw.skills : [],
    certifications: Array.isArray(raw.certifications)
      ? raw.certifications.map((c) => (typeof c === "string" ? c : [c.name, c.issuer, c.year].filter(Boolean).join(" - ")))
      : [],
  };
};

const preparePayloadData = (editorData) => ({
  personal: {
    name: editorData.personal.name.trim(),
    email: editorData.personal.email.trim(),
    phone: editorData.personal.phone.trim(),
    location: editorData.personal.location.trim(),
    links: editorData.personal.links.map((l) => l.trim()).filter(Boolean),
  },
  summary: editorData.summary.trim(),
  experience: editorData.experience
    .map((exp) => ({
      company: exp.company.trim(),
      role: exp.role.trim(),
      start: exp.start.trim(),
      end: exp.end.trim(),
      bullets: exp.bullets.map((b) => b.trim()).filter(Boolean),
    }))
    .filter((exp) => exp.company || exp.role || exp.bullets.length > 0),
  projects: editorData.projects
    .map((proj) => ({
      name: proj.name.trim(),
      tech: proj.tech.trim(),
      bullets: proj.bullets.map((b) => b.trim()).filter(Boolean),
    }))
    .filter((proj) => proj.name || proj.tech || proj.bullets.length > 0),
  education: editorData.education
    .map((ed) => ({
      school: ed.school.trim(),
      degree: ed.degree.trim(),
      field: ed.field.trim(),
      start: ed.start.trim(),
      end: ed.end.trim(),
      details: ed.details.trim(),
    }))
    .filter((ed) => ed.school || ed.degree || ed.field || ed.details),
  skills: editorData.skills.map((s) => s.trim()).filter(Boolean),
  certifications: editorData.certifications.map((c) => c.trim()).filter(Boolean),
});

export default function ResumeBuilder() {
  const { user } = useAuth();
  const [documents, setDocuments] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [title, setTitle] = useState("Software Engineer Resume");
  const [template, setTemplate] = useState("classic");
  const [targetRole, setTargetRole] = useState(user?.targetRole || "");
  const [data, setData] = useState(() => createEmptyData(user?.name || "", user?.email || ""));
  const [skillDraft, setSkillDraft] = useState("");
  const [certDraft, setCertDraft] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [improvingKey, setImprovingKey] = useState(null);
  const [lastSavedResume, setLastSavedResume] = useState(null);

  const loadDocumentIntoEditor = (doc) => {
    setActiveId(doc.id);
    setTitle(doc.title || "Untitled Resume");
    setTemplate(doc.template || "classic");
    setData(hydrateEditorData(doc.data));
    setLastSavedResume(null);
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
    const cleanTitle = title.trim() || "Untitled Resume";
    const payload = {
      title: cleanTitle,
      template,
      data: preparePayloadData(data),
    };

    if (activeId) {
      const res = await updateBuilderResumeRequest(activeId, payload);
      const updated = res.data;
      setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      return updated;
    }

    const res = await createBuilderResumeRequest(payload);
    const created = res.data;
    setActiveId(created.id);
    setDocuments((prev) => [created, ...prev]);
    return created;
  };

  const handleSave = async () => {
    try {
      setIsSaving(true);
      await persistCurrentDocument();
      toast.success("Resume saved.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save resume."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleNewDraft = () => {
    setActiveId(null);
    setTitle("Untitled Resume");
    setTemplate("classic");
    setData(createEmptyData(user?.name || "", user?.email || ""));
    setLastSavedResume(null);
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

  const handleImprove = async ({ key, kind, text, onApply }) => {
    if (!text || !text.trim()) {
      toast.error(`Enter a ${kind} first before improving it.`);
      return;
    }

    try {
      setImprovingKey(key);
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
      toast.error(getApiErrorMessage(err, "Failed to improve text."));
    } finally {
      setImprovingKey(null);
    }
  };

  const handleUseForJobMatch = async () => {
    try {
      setIsExporting(true);
      const savedDoc = await persistCurrentDocument();
      const res = await saveBuilderAsResumeRequest(savedDoc.id);
      setLastSavedResume(res.data);
      toast.success("Saved to Resume Library for job matching and interview prep.");
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to save resume to library."));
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

  const addSkillsFromDraft = () => {
    const items = skillDraft
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length === 0) return;
    setData((prev) => {
      const existing = new Set(prev.skills.map((s) => s.toLowerCase()));
      const merged = [...prev.skills];
      items.forEach((s) => {
        if (!existing.has(s.toLowerCase())) {
          existing.add(s.toLowerCase());
          merged.push(s);
        }
      });
      return { ...prev, skills: merged };
    });
    setSkillDraft("");
  };

  const addCertification = () => {
    const clean = certDraft.trim();
    if (!clean) return;
    setData((prev) => ({ ...prev, certifications: [...prev.certifications, clean] }));
    setCertDraft("");
  };

  const previewData = preparePayloadData(data);
  const contactItems = [
    previewData.personal.email,
    previewData.personal.phone,
    previewData.personal.location,
    ...previewData.personal.links,
  ].filter(Boolean);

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
                Build single-column, ATS-safe resumes with AI bullet phrasing, instant PDF print export, and one-click integration with Job Matching and Mock Interviews.
              </p>
            </div>

            <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap", alignItems: "center" }}>
              <button type="button" className="btn btn--outline" onClick={handleNewDraft}>
                + New Resume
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

          {lastSavedResume && (
            <div
              className="glass-card resume-builder__doc-bar"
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

          {/* Saved Resumes Bar */}
          <div className="glass-card resume-builder__doc-bar">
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
            <div className="resume-builder__grid">
              {/* LEFT: Section Forms */}
              <div className="resume-builder__editor">
                {/* Document Metadata */}
                <div className="glass-card resume-builder__section">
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

                {/* Personal Information */}
                <div className="glass-card resume-builder__section">
                  <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Personal Information</h2>
                  <div className="resume-builder__row-2">
                    <div>
                      <label htmlFor="rb-name" style={{ display: "block", fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>Full Name</label>
                      <input id="rb-name" type="text" className="form-input" value={data.personal.name} onChange={(e) => updatePersonalField("name", e.target.value)} placeholder="Alex Johnson" />
                    </div>
                    <div>
                      <label htmlFor="rb-email" style={{ display: "block", fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>Email</label>
                      <input id="rb-email" type="email" className="form-input" value={data.personal.email} onChange={(e) => updatePersonalField("email", e.target.value)} placeholder="alex@example.com" />
                    </div>
                  </div>
                  <div className="resume-builder__row-2">
                    <div>
                      <label htmlFor="rb-phone" style={{ display: "block", fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>Phone</label>
                      <input id="rb-phone" type="text" className="form-input" value={data.personal.phone} onChange={(e) => updatePersonalField("phone", e.target.value)} placeholder="+1 555-012-3456" />
                    </div>
                    <div>
                      <label htmlFor="rb-location" style={{ display: "block", fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: "0.3rem" }}>Location</label>
                      <input id="rb-location" type="text" className="form-input" value={data.personal.location} onChange={(e) => updatePersonalField("location", e.target.value)} placeholder="San Francisco, CA" />
                    </div>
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
                <div className="glass-card resume-builder__section">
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
                    className="form-input"
                    rows={3}
                    value={data.summary}
                    onChange={(e) => setData((prev) => ({ ...prev, summary: e.target.value }))}
                    placeholder="Concise summary of your core engineering strengths and focus areas..."
                  />
                </div>

                {/* Experience */}
                <div className="glass-card resume-builder__section">
                  <div className="resume-builder__section-head">
                    <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Experience</h2>
                    <button
                      type="button"
                      className="btn btn--outline"
                      style={{ padding: "0.4rem 0.85rem", fontSize: "0.8rem" }}
                      onClick={() =>
                        setData((prev) => ({
                          ...prev,
                          experience: [...prev.experience, { company: "", role: "", start: "", end: "", bullets: [""] }],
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
                        <input type="text" className="form-input" value={exp.role} onChange={(e) => updateExperience(expIdx, { role: e.target.value })} placeholder="Role (e.g. Backend Engineer)" />
                        <input type="text" className="form-input" value={exp.company} onChange={(e) => updateExperience(expIdx, { company: e.target.value })} placeholder="Company" />
                      </div>
                      <div className="resume-builder__row-2">
                        <input type="text" className="form-input" value={exp.start} onChange={(e) => updateExperience(expIdx, { start: e.target.value })} placeholder="Start (e.g. Jan 2023)" />
                        <input type="text" className="form-input" value={exp.end} onChange={(e) => updateExperience(expIdx, { end: e.target.value })} placeholder="End (e.g. Present)" />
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
                <div className="glass-card resume-builder__section">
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
                        <input type="text" className="form-input" value={proj.name} onChange={(e) => updateProject(pIdx, { name: e.target.value })} placeholder="Project Name" />
                        <input type="text" className="form-input" value={proj.tech} onChange={(e) => updateProject(pIdx, { tech: e.target.value })} placeholder="Tech Stack (e.g. React, Express, Redis)" />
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
                <div className="glass-card resume-builder__section">
                  <div className="resume-builder__section-head">
                    <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Education</h2>
                    <button
                      type="button"
                      className="btn btn--outline"
                      style={{ padding: "0.4rem 0.85rem", fontSize: "0.8rem" }}
                      onClick={() =>
                        setData((prev) => ({
                          ...prev,
                          education: [...prev.education, { school: "", degree: "", field: "", start: "", end: "", details: "" }],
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
                        <input type="text" className="form-input" value={edu.school} onChange={(e) => updateEducation(edIdx, { school: e.target.value })} placeholder="University / Institution" />
                        <input type="text" className="form-input" value={edu.degree} onChange={(e) => updateEducation(edIdx, { degree: e.target.value })} placeholder="Degree (e.g. B.S.)" />
                      </div>
                      <div className="resume-builder__row-2">
                        <input type="text" className="form-input" value={edu.field} onChange={(e) => updateEducation(edIdx, { field: e.target.value })} placeholder="Field (e.g. Computer Science)" />
                        <input type="text" className="form-input" value={edu.end} onChange={(e) => updateEducation(edIdx, { end: e.target.value })} placeholder="Graduation Year (e.g. 2024)" />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Skills & Certifications */}
                <div className="glass-card resume-builder__section">
                  <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Skills &amp; Certifications</h2>
                  <div className="resume-builder__bullet-row">
                    <input
                      type="text"
                      className="form-input"
                      value={skillDraft}
                      onChange={(e) => setSkillDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addSkillsFromDraft();
                        }
                      }}
                      placeholder="Add skills comma-separated (e.g. React, Node.js, PostgreSQL)"
                    />
                    <button type="button" className="btn btn--outline" onClick={addSkillsFromDraft}>
                      + Add Skills
                    </button>
                  </div>
                  {data.skills.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                      {data.skills.map((skill, sIdx) => (
                        <button
                          key={`${skill}-${sIdx}`}
                          type="button"
                          className="status-pill"
                          style={{ cursor: "pointer" }}
                          title="Click to remove skill"
                          onClick={() =>
                            setData((prev) => ({
                              ...prev,
                              skills: prev.skills.filter((_, i) => i !== sIdx),
                            }))
                          }
                        >
                          <span>{skill}</span>
                          <span>×</span>
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="resume-builder__bullet-row" style={{ marginTop: "0.35rem" }}>
                    <input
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
                      placeholder="Add certification (e.g. AWS Certified Developer - Associate)"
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
              </div>

              {/* RIGHT: Live Single-Column ATS-Safe Preview */}
              <div className="resume-builder__preview-wrap">
                <div className="resume-builder__section-head resume-builder__preview-bar">
                  <span className="eyebrow" style={{ margin: 0 }}>
                    Live ATS Preview ({template})
                  </span>
                  <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                    Single-column • No tables • No icons
                  </span>
                </div>

                <div className="resume-builder__preview-frame">
                  <article
                    id="resume-print-sheet"
                    className={`resume-preview-sheet resume-preview--${template}`}
                    aria-label="Live ATS resume preview"
                  >
                    <header className="resume-preview-sheet__header">
                      <h2 className="resume-preview-sheet__name">
                        {previewData.personal.name || title || "Your Name"}
                      </h2>
                      {contactItems.length > 0 && (
                        <div className="resume-preview-sheet__contact">
                          {contactItems.join(" | ")}
                        </div>
                      )}
                    </header>

                    {previewData.summary && (
                      <section className="resume-preview-sheet__section">
                        <h3 className="resume-preview-sheet__section-title">Summary</h3>
                        <p className="resume-preview-sheet__text">{previewData.summary}</p>
                      </section>
                    )}

                    {previewData.skills.length > 0 && (
                      <section className="resume-preview-sheet__section">
                        <h3 className="resume-preview-sheet__section-title">Skills</h3>
                        <p className="resume-preview-sheet__text">{previewData.skills.join(", ")}</p>
                      </section>
                    )}

                    {previewData.experience.length > 0 && (
                      <section className="resume-preview-sheet__section">
                        <h3 className="resume-preview-sheet__section-title">Experience</h3>
                        {previewData.experience.map((exp, idx) => (
                          <div key={idx} className="resume-preview-sheet__entry">
                            <div className="resume-preview-sheet__entry-head">
                              <span className="resume-preview-sheet__entry-title">
                                {[exp.role, exp.company].filter(Boolean).join(" - ")}
                              </span>
                              {(exp.start || exp.end) && (
                                <span className="resume-preview-sheet__entry-meta">
                                  {[exp.start, exp.end].filter(Boolean).join(" - ")}
                                </span>
                              )}
                            </div>
                            {exp.bullets.length > 0 && (
                              <ul className="resume-preview-sheet__bullets">
                                {exp.bullets.map((b, bIdx) => (
                                  <li key={bIdx}>{b}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </section>
                    )}

                    {previewData.projects.length > 0 && (
                      <section className="resume-preview-sheet__section">
                        <h3 className="resume-preview-sheet__section-title">Projects</h3>
                        {previewData.projects.map((proj, idx) => (
                          <div key={idx} className="resume-preview-sheet__entry">
                            <div className="resume-preview-sheet__entry-head">
                              <span className="resume-preview-sheet__entry-title">{proj.name}</span>
                              {proj.tech && (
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
                          </div>
                        ))}
                      </section>
                    )}

                    {previewData.education.length > 0 && (
                      <section className="resume-preview-sheet__section">
                        <h3 className="resume-preview-sheet__section-title">Education</h3>
                        {previewData.education.map((edu, idx) => (
                          <div key={idx} className="resume-preview-sheet__entry">
                            <div className="resume-preview-sheet__entry-head">
                              <span className="resume-preview-sheet__entry-title">
                                {[edu.degree, edu.field, edu.school].filter(Boolean).join(" - ")}
                              </span>
                              {(edu.start || edu.end) && (
                                <span className="resume-preview-sheet__entry-meta">
                                  {[edu.start, edu.end].filter(Boolean).join(" - ")}
                                </span>
                              )}
                            </div>
                            {edu.details && (
                              <p className="resume-preview-sheet__text">{edu.details}</p>
                            )}
                          </div>
                        ))}
                      </section>
                    )}

                    {previewData.certifications.length > 0 && (
                      <section className="resume-preview-sheet__section">
                        <h3 className="resume-preview-sheet__section-title">Certifications</h3>
                        <ul className="resume-preview-sheet__bullets">
                          {previewData.certifications.map((cert, idx) => (
                            <li key={idx}>{cert}</li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </article>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
