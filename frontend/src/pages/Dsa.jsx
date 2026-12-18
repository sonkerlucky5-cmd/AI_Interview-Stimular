import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";
import { getApiErrorMessage } from "../services/api";
import {
  getDsaProblemsRequest,
  getDsaProgressRequest,
  getDsaProblemSubmissionsRequest,
  submitDsaCodeRequest,
} from "../services/dsaService";
import { useTheme } from "../hooks/useTheme";

const PAGE_SIZE = 20;

export default function Dsa() {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const badgeColors = {
    Easy: { color: "var(--accent-mint)", bg: isLight ? "rgba(5, 150, 105, 0.12)" : "rgba(98, 245, 160, 0.12)" },
    Medium: { color: "var(--accent-amber)", bg: isLight ? "rgba(217, 119, 6, 0.12)" : "rgba(245, 208, 98, 0.12)" },
    Hard: { color: isLight ? "var(--accent-coral)" : "#FF6E8A", bg: isLight ? "rgba(225, 29, 72, 0.1)" : "rgba(255, 110, 138, 0.12)" },
  };
  const [problems, setProblems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("All");
  const [topicFilter, setTopicFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [page, setPage] = useState(1);
  const [progress, setProgress] = useState({ solvedIds: [], attemptedIds: [], solvedCount: 0, executionReady: false });
  const [selectedProblem, setSelectedProblem] = useState(null);
  const [modalTab, setModalTab] = useState("editor");
  const [submissions, setSubmissions] = useState([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [activeLang, setActiveLang] = useState("javascript");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submission, setSubmission] = useState(null);

  const fetchDsaBundle = async () => {
    const [problemsRes, progressRes] = await Promise.allSettled([
      getDsaProblemsRequest(),
      getDsaProgressRequest(),
    ]);
    if (problemsRes.status !== "fulfilled") {
      throw problemsRes.reason;
    }
    return {
      problems: Array.isArray(problemsRes.value) ? problemsRes.value : [],
      progress: progressRes.status === "fulfilled" ? progressRes.value : null,
    };
  };

  const loadProblems = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const bundle = await fetchDsaBundle();
      setProblems(bundle.problems);
      if (bundle.progress) setProgress(bundle.progress);
    } catch (error) {
      setLoadError(getApiErrorMessage(error, "Could not load problems from the server."));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshProgressAndHistory = useCallback(async (problemId) => {
    const [progressRes, historyRes] = await Promise.allSettled([
      getDsaProgressRequest(),
      problemId ? getDsaProblemSubmissionsRequest(problemId) : Promise.resolve([]),
    ]);
    if (progressRes.status === "fulfilled" && progressRes.value) {
      setProgress(progressRes.value);
    }
    if (problemId && historyRes.status === "fulfilled" && Array.isArray(historyRes.value)) {
      setSubmissions(historyRes.value);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const bundle = await fetchDsaBundle();
        if (!active) return;
        setProblems(bundle.problems);
        if (bundle.progress) setProgress(bundle.progress);
      } catch (error) {
        if (active) {
          setLoadError(getApiErrorMessage(error, "Could not load problems from the server."));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const availableTopics = useMemo(() => {
    const set = new Set();
    problems.forEach((problem) => {
      if (Array.isArray(problem.topics)) {
        problem.topics.forEach((topic) => { if (topic) set.add(topic); });
      }
    });
    return ["All", ...Array.from(set).sort()];
  }, [problems]);

  const solvedSet = useMemo(() => new Set(progress.solvedIds || []), [progress.solvedIds]);
  const attemptedSet = useMemo(() => new Set(progress.attemptedIds || []), [progress.attemptedIds]);

  const filtered = useMemo(() => problems.filter((problem) => {
    const topicsList = Array.isArray(problem.topics) ? problem.topics : [];
    const topics = Array.isArray(problem.topics) ? topicsList.join(" ") : String(problem.topics || "");
    const matchesSearch = `${problem.title} ${topics}`.toLowerCase().includes(search.toLowerCase());
    const matchesDifficulty = difficultyFilter === "All" || problem.difficulty === difficultyFilter;
    const matchesTopic = topicFilter === "All" || topicsList.includes(topicFilter);
    const isSolved = solvedSet.has(problem.id);
    const isAttempted = attemptedSet.has(problem.id);
    const matchesStatus =
      statusFilter === "All" ||
      (statusFilter === "Solved" && isSolved) ||
      (statusFilter === "Attempted" && !isSolved && isAttempted) ||
      (statusFilter === "Unsolved" && !isSolved);
    return matchesSearch && matchesDifficulty && matchesTopic && matchesStatus;
  }), [problems, search, difficultyFilter, topicFilter, statusFilter, solvedSet, attemptedSet]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filtered, currentPage]
  );

  const openProblem = async (problem) => {
    setSelectedProblem(problem);
    setModalTab("editor");
    setSubmissions([]);
    const starter = problem.starter_code?.javascript || problem.starter_code?.python || "";
    setActiveLang(problem.starter_code?.javascript ? "javascript" : "python");
    setCode(starter);
    setSubmission(null);
    setLoadingSubmissions(true);
    try {
      const history = await getDsaProblemSubmissionsRequest(problem.id);
      setSubmissions(Array.isArray(history) ? history : []);
    } catch {
      setSubmissions([]);
    } finally {
      setLoadingSubmissions(false);
    }
  };

  const submit = async () => {
    if (!selectedProblem) return;
    setSubmitting(true);
    setSubmission(null);
    try {
      const result = await submitDsaCodeRequest({ problemId: selectedProblem.id, language: activeLang, code });
      setSubmission(result);
      if (result?.dsaQuota) {
        setProgress((prev) => ({ ...prev, dsaQuota: result.dsaQuota }));
      }
      await refreshProgressAndHistory(selectedProblem.id);
    } catch (error) {
      const message = getApiErrorMessage(error, "Submission failed.");
      const data = error?.response?.data;
      const errCode = data?.error?.code;
      const httpStatus = error?.response?.status;
      let errorHint = "";
      if (errCode === "QUOTA_EXCEEDED") {
        const remaining = data?.error?.details?.remaining;
        errorHint =
          typeof remaining === "number"
            ? `Daily Judge0 limit reached (${remaining} submissions remaining today). Resets at 00:00 UTC.`
            : "Daily Judge0 limit reached. Resets at 00:00 UTC.";
      } else if (errCode === "JUDGE0_QUOTA_EXCEEDED" || httpStatus === 429) {
        errorHint = "RapidAPI Judge0 quota/rate limit reached. Wait ~60 seconds or check your RapidAPI Judge0 daily limit.";
      } else if (errCode === "JUDGE0_AUTH_FAILED" || httpStatus === 403 || httpStatus === 401) {
        errorHint = "Judge0 API key or RapidAPI subscription was rejected (401/403). Check JUDGE0_API_KEY and subscription status in backend/.env.";
      }
      setSubmission({
        ...(data?.error?.details?.submissionId ? { submissionId: data.error.details.submissionId } : {}),
        error: message,
        errorHint,
      });
      toast.error(message);
      refreshProgressAndHistory(selectedProblem.id);
    } finally {
      setSubmitting(false);
    }
  };

  const buttonStyle = { minHeight: 44, padding: "0.65rem 1rem", borderRadius: 999, cursor: "pointer", fontWeight: 700 };

  return (
    <div style={{ maxWidth: 1200, margin: "0 auto", padding: "2.5rem 1.25rem 5rem" }}>
      <header style={{ marginBottom: "2rem" }}>
        <span style={{ color: "var(--accent-mint)", fontSize: "0.78rem", textTransform: "uppercase", letterSpacing: "0.15em", fontWeight: 700 }}>Algorithm Arena</span>
        <h1 style={{ fontSize: "clamp(2rem, 3.5vw, 2.8rem)", fontWeight: 800, margin: "0.4rem 0 0.8rem", color: "var(--title)" }}>DSA Problem Bank</h1>
        <p style={{ color: "var(--text-muted)", fontSize: "1rem", maxWidth: 680, margin: 0 }}>
          {progress.executionReady
            ? "Solve curated stdin/stdout coding challenges in JavaScript and Python. Live Judge0 execution is enabled and every submission is saved to your history."
            : "Solve curated stdin/stdout coding challenges in JavaScript and Python. Submissions are saved and evaluated against stored test suites when code execution is enabled."}
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem", marginTop: "0.95rem" }}>
          <span
            style={{
              padding: "0.32rem 0.85rem",
              borderRadius: 999,
              fontSize: "0.82rem",
              fontWeight: 700,
              background: isLight ? "var(--teal-dim)" : "rgba(0, 245, 184, 0.12)",
              color: "var(--accent-mint)",
              border: "1px solid rgba(0, 245, 184, 0.25)",
            }}
          >
            Progress: {progress.solvedCount || 0} / {problems.length} Solved
          </span>
          <span
            style={{
              padding: "0.32rem 0.85rem",
              borderRadius: 999,
              fontSize: "0.82rem",
              fontWeight: 600,
              background: progress.executionReady
                ? (isLight ? "var(--teal-dim)" : "rgba(0, 245, 184, 0.1)")
                : (isLight ? "rgba(217, 119, 6, 0.1)" : "rgba(245, 208, 98, 0.12)"),
              color: progress.executionReady ? "var(--accent-mint)" : "var(--accent-amber)",
              border: `1px solid ${progress.executionReady ? "rgba(0, 245, 184, 0.25)" : "rgba(245, 208, 98, 0.3)"}`,
            }}
          >
            {progress.executionReady ? "Live Code Runner Active" : "Code Runner Disabled (.env)"}
          </span>
          {progress.dsaQuota && (
            <span
              style={{
                padding: "0.32rem 0.85rem",
                borderRadius: 999,
                fontSize: "0.82rem",
                fontWeight: 600,
                background: progress.dsaQuota.remaining > 0
                  ? (isLight ? "var(--teal-dim)" : "rgba(0, 245, 184, 0.1)")
                  : (isLight ? "rgba(225, 29, 72, 0.1)" : "rgba(255, 110, 138, 0.12)"),
                color: progress.dsaQuota.remaining > 0
                  ? "var(--accent-mint)"
                  : (isLight ? "var(--accent-coral)" : "#FF6E8A"),
                border: `1px solid ${progress.dsaQuota.remaining > 0 ? "rgba(0, 245, 184, 0.25)" : "rgba(255, 110, 138, 0.3)"}`,
              }}
            >
              Daily Judge0: {progress.dsaQuota.remaining} / {progress.dsaQuota.limit} left (UTC)
            </span>
          )}
        </div>
      </header>

      <section className="glass-panel" style={{ padding: "1.1rem", borderRadius: 18, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.75rem", marginBottom: "1.25rem" }}>
        <input id="dsa-search" name="dsaSearch" aria-label="Search problems" placeholder="Search by title or topic" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} style={{ flex: "1 1 min(220px, 100%)", minWidth: 0, width: "100%", maxWidth: "100%", boxSizing: "border-box", minHeight: 44, padding: "0.7rem 1rem", borderRadius: 12, background: isLight ? "var(--surface-input)" : "rgba(255,255,255,0.05)", border: `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,0.12)"}`, color: "var(--text-primary)" }} />
        <select id="dsa-topic-filter" name="dsaTopicFilter" aria-label="Filter by topic" value={topicFilter} onChange={(e) => { setTopicFilter(e.target.value); setPage(1); }} style={{ minHeight: 44, minWidth: 0, maxWidth: "100%", padding: "0.65rem 0.9rem", borderRadius: 12, background: isLight ? "var(--surface-input)" : "var(--bg-surface)", border: `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,0.12)"}`, color: "var(--text-primary)", cursor: "pointer" }}>
          {availableTopics.map((topic) => <option key={topic} value={topic}>{topic === "All" ? "All Topics" : topic}</option>)}
        </select>
        <select id="dsa-status-filter" name="dsaStatusFilter" aria-label="Filter by status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} style={{ minHeight: 44, minWidth: 0, maxWidth: "100%", padding: "0.65rem 0.9rem", borderRadius: 12, background: isLight ? "var(--surface-input)" : "var(--bg-surface)", border: `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,0.12)"}`, color: "var(--text-primary)", cursor: "pointer" }}>
          <option value="All">All Status</option>
          <option value="Solved">Solved</option>
          <option value="Attempted">Attempted</option>
          <option value="Unsolved">Unsolved</option>
        </select>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
          {["All", "Easy", "Medium", "Hard"].map((difficulty) => <button key={difficulty} type="button" onClick={() => { setDifficultyFilter(difficulty); setPage(1); }} style={{ ...buttonStyle, border: difficultyFilter === difficulty ? "1px solid var(--accent-mint)" : `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,0.1)"}`, background: difficultyFilter === difficulty ? (isLight ? "var(--teal-dim)" : "rgba(0,255,208,0.12)") : "transparent", color: difficultyFilter === difficulty ? "var(--accent-mint)" : "var(--text-muted)" }}>{difficulty}</button>)}
        </div>
      </section>

      {loading ? <div role="status" style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)" }}>Loading database problems…</div> : loadError ? <div role="alert" className="glass-panel" style={{ padding: "1.5rem", borderRadius: 16, color: isLight ? "var(--accent-coral)" : "#ff9eaa" }}>{loadError} <button type="button" className={isLight ? "btn btn--outline" : undefined} onClick={loadProblems} style={{ ...buttonStyle, marginLeft: 12 }}>Retry</button></div> : filtered.length === 0 ? <div className="glass-panel" style={{ padding: "2rem", borderRadius: 16, color: "var(--text-muted)", textAlign: "center" }}>{problems.length ? "No problems match those filters." : "No problems are available in the database yet. Apply backend/migrations/001_dsa_runner.sql to add the starter catalogue."}</div> : (
        <>
          <div className="glass-panel dsa-table-card" style={{ borderRadius: 18, overflowX: "auto", border: `1px solid ${isLight ? "var(--border-subtle)" : "var(--border-glass, rgba(255,255,255,0.08))"}` }}>
            <table className="dsa-problems-table" style={{ width: "100%", minWidth: 680, borderCollapse: "collapse", textAlign: "left" }}>
              <thead><tr style={{ background: "var(--bg-surface)" }}>{["Title", "Status", "Topics", "Difficulty", "Limits", ""].map((label) => <th key={label} style={{ padding: "1rem", color: "var(--text-muted)", fontSize: "0.8rem", textTransform: "uppercase" }}>{label}</th>)}</tr></thead>
              <tbody>{paginated.map((problem) => {
                const badge = badgeColors[problem.difficulty] || badgeColors.Easy;
                const topics = Array.isArray(problem.topics) ? problem.topics.join(", ") : problem.topics;
                const isSolved = solvedSet.has(problem.id);
                const isAttempted = attemptedSet.has(problem.id);
                return <tr key={problem.id} style={{ borderTop: `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,0.06)"}` }}>
                  <td data-label="Title" style={{ padding: "1rem", color: "var(--title)", fontWeight: 700 }}>{problem.title}</td>
                  <td data-label="Status" style={{ padding: "1rem" }}>
                    {isSolved ? (
                      <span style={{ color: "var(--accent-mint)", background: isLight ? "var(--teal-dim)" : "rgba(0, 245, 184, 0.12)", borderRadius: 99, padding: "0.22rem 0.65rem", fontSize: "0.78rem", fontWeight: 700 }}>
                        Solved
                      </span>
                    ) : isAttempted ? (
                      <span style={{ color: "var(--accent-amber)", background: isLight ? "rgba(217, 119, 6, 0.12)" : "rgba(245, 208, 98, 0.12)", borderRadius: 99, padding: "0.22rem 0.65rem", fontSize: "0.78rem", fontWeight: 700 }}>
                        Attempted
                      </span>
                    ) : (
                      <span style={{ color: "var(--text-muted)", fontSize: "0.82rem" }}>New</span>
                    )}
                  </td>
                  <td data-label="Topics" style={{ padding: "1rem", color: "var(--text-muted)" }}><span>{topics}</span></td>
                  <td data-label="Difficulty" style={{ padding: "1rem" }}><span style={{ color: badge.color, background: badge.bg, borderRadius: 99, padding: "0.25rem 0.65rem", fontWeight: 700 }}>{problem.difficulty}</span></td>
                  <td data-label="Limits" style={{ padding: "1rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>{problem.time_limit_ms} ms · {Math.round(problem.memory_limit_kb / 1024)} MB</td>
                  <td data-label="Action" style={{ padding: "1rem", textAlign: "right" }}><button type="button" className="btn btn--primary" onClick={() => openProblem(problem)} style={buttonStyle}>{isSolved ? "Review" : "Solve"}</button></td>
                </tr>;
              })}</tbody>
            </table>
          </div>
          <nav aria-label="Problem pagination" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", marginTop: "1.1rem" }}>
            <span style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>
              Showing {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filtered.length)} of {filtered.length} problems
            </span>
            {totalPages > 1 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", alignItems: "center" }}>
                <button type="button" disabled={currentPage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} style={{ ...buttonStyle, border: `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,0.12)"}`, background: "transparent", color: "var(--text-muted)", opacity: currentPage <= 1 ? 0.45 : 1 }}>Prev</button>
                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                  <button key={pageNum} type="button" onClick={() => setPage(pageNum)} aria-current={pageNum === currentPage ? "page" : undefined} style={{ ...buttonStyle, minWidth: 44, border: pageNum === currentPage ? "1px solid var(--accent-mint)" : `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,0.12)"}`, background: pageNum === currentPage ? (isLight ? "var(--teal-dim)" : "rgba(0,255,208,0.12)") : "transparent", color: pageNum === currentPage ? "var(--accent-mint)" : "var(--text-muted)" }}>{pageNum}</button>
                ))}
                <button type="button" disabled={currentPage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} style={{ ...buttonStyle, border: `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,0.12)"}`, background: "transparent", color: "var(--text-muted)", opacity: currentPage >= totalPages ? 0.45 : 1 }}>Next</button>
              </div>
            )}
          </nav>
        </>
      )}

      {selectedProblem && <div role="presentation" onClick={() => setSelectedProblem(null)} style={{ position: "fixed", inset: 0, zIndex: 1000, background: isLight ? "rgba(11, 23, 19, 0.45)" : "rgba(5,7,18,0.88)", backdropFilter: "blur(8px)", display: "flex", justifyContent: "center", alignItems: "center", padding: "1rem" }}>
        <section role="dialog" aria-modal="true" aria-labelledby="dsa-title" onClick={(event) => event.stopPropagation()} className="glass-card glass-card--static" style={{ width: "min(900px, 100%)", maxHeight: "92vh", overflowY: "auto", padding: "clamp(1rem, 3vw, 2rem)", borderRadius: 22 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "start" }}>
            <div>
              <h2 id="dsa-title" style={{ color: "var(--title)", marginTop: 0, marginBottom: "0.35rem" }}>{selectedProblem.title}</h2>
              <span style={{ color: "var(--text-muted)" }}>{(selectedProblem.topics || []).join?.(", ") || selectedProblem.topics} · {selectedProblem.difficulty}</span>
            </div>
            <button type="button" aria-label="Close" className={isLight ? "btn btn--outline" : undefined} onClick={() => setSelectedProblem(null)} style={buttonStyle}>Close</button>
          </div>

          <div style={{ display: "flex", gap: "0.5rem", margin: "1rem 0", flexWrap: "wrap" }} role="tablist" aria-label="Problem views">
            <button
              type="button"
              role="tab"
              aria-selected={modalTab === "editor"}
              onClick={() => setModalTab("editor")}
              style={{
                ...buttonStyle,
                border: modalTab === "editor" ? "1px solid var(--accent-mint)" : `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,0.12)"}`,
                background: modalTab === "editor" ? (isLight ? "var(--teal-dim)" : "rgba(0,255,208,0.12)") : "transparent",
                color: modalTab === "editor" ? "var(--accent-mint)" : "var(--text-muted)",
              }}
            >
              Problem &amp; Editor
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={modalTab === "submissions"}
              onClick={() => setModalTab("submissions")}
              style={{
                ...buttonStyle,
                border: modalTab === "submissions" ? "1px solid var(--accent-mint)" : `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,0.12)"}`,
                background: modalTab === "submissions" ? (isLight ? "var(--teal-dim)" : "rgba(0,255,208,0.12)") : "transparent",
                color: modalTab === "submissions" ? "var(--accent-mint)" : "var(--text-muted)",
              }}
            >
              Submissions ({submissions.length})
            </button>
          </div>

          {modalTab === "submissions" ? (
            <div style={{ display: "grid", gap: "0.75rem" }}>
              {loadingSubmissions ? (
                <div style={{ color: "var(--text-muted)", padding: "1.5rem 0" }}>Loading submission history…</div>
              ) : submissions.length === 0 ? (
                <div style={{ color: "var(--text-muted)", padding: "1.5rem 0" }}>No submissions recorded for this problem yet.</div>
              ) : (
                submissions.map((item) => {
                  const statusStr = String(item.verdict || item.status || "").replaceAll("_", " ").toUpperCase();
                  const isPass = (item.verdict || item.status) === "accepted";
                  return (
                    <div
                      key={item.id}
                      style={{
                        padding: "0.85rem 1rem",
                        borderRadius: 12,
                        background: isLight ? "var(--surface-subtle)" : "rgba(255,255,255,0.03)",
                        border: `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,0.08)"}`,
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        gap: "0.5rem",
                        alignItems: "center",
                      }}
                    >
                      <div>
                        <strong style={{ color: isPass ? "var(--accent-mint)" : "var(--accent-amber)", fontSize: "0.9rem" }}>
                          {statusStr}
                        </strong>
                        <div style={{ color: "var(--text-muted)", fontSize: "0.8rem", marginTop: 2 }}>
                          {item.language} · {item.summary || "Recorded"} · {item.created_at ? new Date(item.created_at).toLocaleString() : ""}
                        </div>
                      </div>
                      <span style={{ color: "var(--text-muted)", fontSize: "0.82rem", fontVariantNumeric: "tabular-nums" }}>
                        {item.execution_ms != null ? `${item.execution_ms} ms` : "—"}
                        {item.memory_kb ? ` · ${Math.round(item.memory_kb)} KB` : ""}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <>
              <p style={{ color: "var(--text-primary)", lineHeight: 1.65, whiteSpace: "pre-wrap" }}>{selectedProblem.statement}</p>
              <h3 style={{ color: "var(--accent-mint)" }}>Examples</h3>
              {(selectedProblem.examples || []).map((example, index) => <pre key={index} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: isLight ? "var(--text-primary)" : "var(--text-muted)", background: isLight ? "var(--code-bg)" : "rgba(0,0,0,.25)", border: isLight ? "1px solid var(--border-subtle)" : "none", padding: 12, borderRadius: 10 }}>Input: {example.input}{"\n"}Output: {example.output}{example.explanation ? `\n${example.explanation}` : ""}</pre>)}
              <h3 style={{ color: "var(--accent-mint)" }}>Constraints</h3><ul style={{ color: "var(--text-muted)" }}>{(selectedProblem.constraints || []).map((item, index) => <li key={index}>{item}</li>)}</ul>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, margin: "1rem 0 0.5rem" }}><h3 style={{ color: "var(--accent-mint)", margin: 0 }}>Your code</h3><select id="dsa-language-select" name="dsaLanguage" aria-label="Language" value={activeLang} onChange={(event) => { const lang = event.target.value; setActiveLang(lang); setCode(selectedProblem.starter_code?.[lang] || ""); setSubmission(null); }} style={{ minHeight: 44, padding: "0.5rem 0.8rem", color: "var(--text-primary)", background: isLight ? "var(--surface-input)" : "var(--bg-surface)", border: isLight ? "1px solid var(--border-subtle)" : undefined, borderRadius: 8 }}>{["javascript", "python"].map((language) => <option key={language} value={language}>{language}</option>)}</select></div>
              <textarea id="dsa-source-code" name="dsaSourceCode" aria-label="Source code" spellCheck="false" value={code} onChange={(event) => setCode(event.target.value)} style={{ display: "block", width: "100%", minHeight: 260, boxSizing: "border-box", resize: "vertical", padding: 14, borderRadius: 12, color: isLight ? "var(--text-primary)" : "var(--accent-mint)", background: isLight ? "var(--surface-input)" : "#050714", border: `1px solid ${isLight ? "var(--border-subtle)" : "rgba(255,255,255,.12)"}`, fontFamily: "monospace", fontSize: 14 }} />
              <p style={{ color: "var(--text-muted)", fontSize: 13 }}>Limits: {selectedProblem.time_limit_ms} ms · {Math.round(selectedProblem.memory_limit_kb / 1024)} MB · Stdin/Stdout runner (JavaScript &amp; Python).</p>
              <button type="button" disabled={submitting} onClick={submit} className="btn btn--primary" style={{ ...buttonStyle, opacity: submitting ? 0.65 : 1 }}>{submitting ? "Submitting…" : "Submit code"}</button>
              {submission && (
                <section role="status" aria-live="polite" className="glass-panel" style={{ marginTop: 16, padding: 14, borderRadius: 12 }}>
                  <strong style={{ color: submission.error ? (isLight ? "var(--accent-coral)" : "#ff9eaa") : submission.verdict === "accepted" ? "var(--accent-mint)" : "var(--accent-amber)" }}>
                    {submission.error || submission.verdict?.replaceAll("_", " ").toUpperCase()}
                    {typeof submission.passed === "number" && typeof submission.total === "number" ? ` (${submission.passed}/${submission.total} tests passed)` : ""}
                  </strong>
                  {submission.errorHint && (
                    <div style={{ color: "var(--accent-amber)", marginTop: 6, fontSize: "0.85rem", fontWeight: 600 }}>
                      {submission.errorHint}
                    </div>
                  )}
                  {submission.submissionId && (
                    <div style={{ color: "var(--text-muted)", marginTop: 6, fontSize: "0.85rem" }}>
                      Submission saved: {submission.submissionId}
                      {submission.executionMs != null ? ` · ${submission.executionMs} ms` : ""}
                      {submission.memoryKb ? ` · ${Math.round(submission.memoryKb)} KB` : ""}
                    </div>
                  )}
                  {submission.results?.map((result) => (
                    <div key={result.case} style={{ color: result.passed ? "var(--accent-mint)" : (isLight ? "var(--accent-coral)" : "#ff9eaa"), marginTop: 8 }}>
                      <div>
                        Test {result.case}: {result.passed ? "Passed" : result.status}
                        {result.timeMs != null ? ` · ${result.timeMs} ms` : ""}
                      </div>
                      {result.errorDetail && (
                        <pre style={{ marginTop: 6, marginBottom: 0, padding: 10, borderRadius: 8, whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: "0.8rem", background: isLight ? "var(--code-bg)" : "rgba(0,0,0,0.35)", color: isLight ? "var(--text-primary)" : "#ffc2cd", border: isLight ? "1px solid var(--border-subtle)" : "none" }}>
                          {result.errorDetail}
                        </pre>
                      )}
                    </div>
                  ))}
                </section>
              )}
            </>
          )}
        </section>
      </div>}
    </div>
  );
}
