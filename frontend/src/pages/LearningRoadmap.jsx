import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-hot-toast";
import Sidebar from "../components/Sidebar";
import Loader from "../components/Loader";
import {
  getLearningPlansRequest,
  getLearningPlanRequest,
  createLearningPlanRequest,
  updateLearningPlanItemRequest,
  addLearningPlanItemRequest,
  deleteLearningPlanItemRequest,
  regenerateLearningPlanRequest,
  deleteLearningPlanRequest,
} from "../services/learningPlanService";
import { getApiErrorMessage } from "../services/api";
import { useTheme } from "../hooks/useTheme";

function LearningRoadmap() {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const [searchParams] = useSearchParams();
  const [plans, setPlans] = useState([]);
  const [selectedPlanId, setSelectedPlanId] = useState(null);
  const [activePlan, setActivePlan] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isPlanLoading, setIsPlanLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [togglingItemIds, setTogglingItemIds] = useState(() => new Set());
  const [toggleError, setToggleError] = useState("");

  // Generator Modal state
  const [showCreateModal, setShowCreateModal] = useState(() => Boolean(searchParams.get("role")));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [targetRole, setTargetRole] = useState(searchParams.get("role") || "");
  const [skillGapsInput, setSkillGapsInput] = useState(searchParams.get("gaps") || "");
  const [minutesPerDay, setMinutesPerDay] = useState(45);
  const [learningStyle, setLearningStyle] = useState("balanced");
  const targetDate = null;
  const sourceInterviewId = searchParams.get("sourceInterviewId") || null;
  const hasInitialQueryParamsRef = useRef(
    Boolean(searchParams.get("role") || searchParams.get("gaps"))
  );

  // Add Custom Task Modal state
  const [showAddTaskModal, setShowAddTaskModal] = useState(false);
  const [newTaskTopic, setNewTaskTopic] = useState("");
  const [newTaskAction, setNewTaskAction] = useState("");
  const [newTaskMinutes, setNewTaskMinutes] = useState(30);
  const [newTaskOutcome, setNewTaskOutcome] = useState("");
  const [newTaskStage, setNewTaskStage] = useState("Custom Tasks");

  // Load initial plans
  const fetchPlans = async (selectId = null) => {
    try {
      setIsLoading(true);
      const res = await getLearningPlansRequest();
      if (res.success && res.data) {
        setPlans(res.data);
        if (res.data.length > 0) {
          const toSelect = selectId || res.data[0].id;
          setSelectedPlanId(toSelect);
          await loadPlanDetails(toSelect);
        } else {
          setActivePlan(null);
          // If came with query params, auto-open creator
          if (searchParams.get("role") || searchParams.get("gaps")) {
            setShowCreateModal(true);
          }
        }
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to load learning roadmaps."));
    } finally {
      setIsLoading(false);
    }
  };

  const loadPlanDetails = async (planId) => {
    try {
      setIsPlanLoading(true);
      const res = await getLearningPlanRequest(planId);
      if (res.success && res.data) {
        setActivePlan(res.data);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to load roadmap details."));
    } finally {
      setIsPlanLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const loadInitialPlans = async () => {
      try {
        const res = await getLearningPlansRequest();
        if (cancelled) return;
        if (res.success && res.data) {
          setPlans(res.data);
          if (res.data.length > 0) {
            const toSelect = res.data[0].id;
            setSelectedPlanId(toSelect);
            setIsPlanLoading(true);
            try {
              const detailRes = await getLearningPlanRequest(toSelect);
              if (!cancelled && detailRes.success && detailRes.data) {
                setActivePlan(detailRes.data);
              }
            } catch (err) {
              if (!cancelled) {
                toast.error(getApiErrorMessage(err, "Failed to load roadmap details."));
              }
            } finally {
              if (!cancelled) {
                setIsPlanLoading(false);
              }
            }
          } else {
            setActivePlan(null);
            if (hasInitialQueryParamsRef.current) {
              setShowCreateModal(true);
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          toast.error(getApiErrorMessage(err, "Failed to load learning roadmaps."));
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadInitialPlans();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelectPlan = async (e) => {
    const id = e.target.value;
    setSelectedPlanId(id);
    await loadPlanDetails(id);
  };

  // Toggle item completion
  const handleToggleItem = async (item) => {
    if (!activePlan?.id || togglingItemIds.has(item.id)) return;
    const newStatus = item.status === "completed" ? "pending" : "completed";
    setToggleError("");
    setTogglingItemIds((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });

    try {
      const res = await updateLearningPlanItemRequest(activePlan.id, item.id, {
        status: newStatus,
      });
      if (res.success) {
        const serverItem = res.data?.item;
        const summary = res.data?.planSummary;
        toast.success(newStatus === "completed" ? "🎉 Task completed!" : "Task marked pending.");

        const currentItems = activePlan.items || [];
        const updatedItems = currentItems.map((it) =>
          it.id === item.id
            ? { ...it, ...(serverItem || {}), status: serverItem?.status || newStatus }
            : it
        );
        const totalItems = summary?.totalItems ?? updatedItems.length;
        const completedItems =
          summary?.completedItems ??
          updatedItems.filter((it) => it.status === "completed").length;
        const progressPercentage =
          summary?.progressPercentage ??
          (totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0);

        setActivePlan((prev) =>
          prev
            ? {
                ...prev,
                items: prev.items.map((it) =>
                  it.id === item.id
                    ? { ...it, ...(serverItem || {}), status: serverItem?.status || newStatus }
                    : it
                ),
                totalItems,
                completedItems,
                progressPercentage,
              }
            : prev
        );

        setPlans((prevPlans) =>
          prevPlans.map((plan) =>
            plan.id === activePlan.id
              ? {
                  ...plan,
                  totalItems,
                  completedItems,
                  progressPercentage,
                }
              : plan
          )
        );
      } else {
        const errMsg = res.message || "Failed to update task status.";
        setToggleError(errMsg);
        toast.error(errMsg);
      }
    } catch (err) {
      const errMsg = getApiErrorMessage(err, "Failed to update task status.");
      setToggleError(errMsg);
      toast.error(errMsg);
    } finally {
      setTogglingItemIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  };

  // Create new plan
  const handleCreatePlan = async (e) => {
    e.preventDefault();
    if (!targetRole.trim()) {
      toast.error("Target role is required.");
      return;
    }

    try {
      setIsSubmitting(true);
      const gaps = skillGapsInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await createLearningPlanRequest({
        targetRole: targetRole.trim(),
        skillGaps: gaps,
        availableMinutesPerDay: Number(minutesPerDay),
        learningStyle,
        targetDate: targetDate || null,
        sourceInterviewId,
      });

      if (res.success && res.data) {
        toast.success("🎯 Learning roadmap generated!");
        setShowCreateModal(false);
        await fetchPlans(res.data.id);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to create learning plan."));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Add custom task
  const handleAddCustomTask = async (e) => {
    e.preventDefault();
    if (!newTaskTopic.trim() || !newTaskAction.trim()) {
      toast.error("Please provide both topic and task description.");
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await addLearningPlanItemRequest(activePlan.id, {
        topic: newTaskTopic.trim(),
        task: newTaskAction.trim(),
        estimatedMinutes: Number(newTaskMinutes),
        practiceOutcome: newTaskOutcome.trim(),
        stage: newTaskStage.trim(),
      });

      if (res.success) {
        toast.success("Custom task added to roadmap!");
        setShowAddTaskModal(false);
        setNewTaskTopic("");
        setNewTaskAction("");
        setNewTaskOutcome("");
        await loadPlanDetails(activePlan.id);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to add custom task."));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Delete task
  const handleDeleteTask = async (itemId) => {
    if (!window.confirm("Remove this task from your roadmap?")) return;
    try {
      const res = await deleteLearningPlanItemRequest(activePlan.id, itemId);
      if (res.success) {
        toast.success("Task removed.");
        await loadPlanDetails(activePlan.id);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to remove task."));
    }
  };

  // Regenerate plan preserving completed tasks
  const handleRegenerate = async () => {
    if (
      !window.confirm(
        "Regenerate remaining roadmap tasks? All completed tasks will be preserved intact."
      )
    )
      return;

    try {
      setIsPlanLoading(true);
      const res = await regenerateLearningPlanRequest(activePlan.id);
      if (res.success && res.data) {
        toast.success("Roadmap refreshed! Completed tasks preserved.");
        setActivePlan(res.data);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to regenerate roadmap."));
    } finally {
      setIsPlanLoading(false);
    }
  };

  // Delete plan
  const handleDeletePlan = async () => {
    if (!window.confirm("Delete this entire learning roadmap? This cannot be undone.")) return;
    try {
      const res = await deleteLearningPlanRequest(activePlan.id);
      if (res.success) {
        toast.success("Learning plan deleted.");
        await fetchPlans();
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to delete plan."));
    }
  };

  // Group items by stage
  const items = activePlan?.items || [];
  const filteredItems = items.filter((it) => {
    if (statusFilter === "completed") return it.status === "completed";
    if (statusFilter === "pending") return it.status !== "completed";
    return true;
  });

  const stagesMap = {};
  filteredItems.forEach((it) => {
    const stg = it.stage || "Stage 1: Core Fundamentals";
    if (!stagesMap[stg]) stagesMap[stg] = [];
    stagesMap[stg].push(it);
  });

  return (
    <div className="page page--dashboard">
      <div className="dashboard-layout">
        <Sidebar />

        <section className="dashboard-main">
          {/* Header */}
          <div className="dashboard-hero">
            <div>
              <span className="eyebrow">Personalized Progression</span>
              <h1>Technical Learning Roadmap</h1>
              <p>
                Actionable preparation modules tailored to your interview rubric gaps and target job requirements.
              </p>
            </div>

            <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setShowCreateModal(true)}
              >
                + New Roadmap
              </button>
            </div>
          </div>

          {isLoading ? (
            <div style={{ textAlign: "center", padding: "4rem" }}>
              <Loader />
            </div>
          ) : plans.length === 0 ? (
            <div
              className="glass-card glass-card--accent"
              style={{
                textAlign: "center",
                padding: "3.75rem 2rem",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
              }}
            >
              <div
                style={{
                  width: "68px",
                  height: "68px",
                  borderRadius: "20px",
                  display: "grid",
                  placeItems: "center",
                  fontSize: "2rem",
                  marginBottom: "1.25rem",
                  background: isLight ? "rgba(5, 150, 105, 0.1)" : "rgba(0, 245, 184, 0.1)",
                  border: isLight ? "1px solid rgba(5, 150, 105, 0.25)" : "1px solid rgba(0, 245, 184, 0.28)",
                  boxShadow: isLight ? "0 8px 24px rgba(5, 150, 105, 0.12)" : "0 0 28px rgba(0, 245, 184, 0.16)",
                }}
              >
                🗺️
              </div>
              <span className="eyebrow" style={{ marginBottom: "0.45rem" }}>
                AI Study Planner
              </span>
              <h2 style={{ fontSize: "1.5rem", margin: "0 0 0.65rem", color: "var(--title)" }}>
                No Learning Roadmaps Active
              </h2>
              <p style={{ color: "var(--text-muted)", maxWidth: "520px", margin: "0 auto 1.75rem", lineHeight: 1.7 }}>
                Generate a structured, staged study plan based on your target role and skill gaps, with daily time budgets and vetted documentation references.
              </p>
              <button
                type="button"
                className="btn btn--primary"
                style={{ padding: "0.85rem 1.85rem", fontSize: "0.95rem" }}
                onClick={() => setShowCreateModal(true)}
              >
                Generate Your First Roadmap →
              </button>
            </div>
          ) : (
            <>
              {/* Plan Selector & Quick Action Bar */}
              <div
                className="glass-card"
                style={{
                  padding: "1.25rem",
                  marginBottom: "1.5rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "1rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flex: 1, minWidth: "260px" }}>
                  <label htmlFor="select-plan" style={{ fontSize: "0.85rem", color: "var(--text-muted)", fontWeight: 600 }}>
                    Active Plan:
                  </label>
                  <select
                    id="select-plan"
                    value={selectedPlanId || ""}
                    onChange={handleSelectPlan}
                    className="form-input"
                    style={{ padding: "0.45rem 0.75rem", fontSize: "0.9rem", flex: 1, maxWidth: "450px" }}
                  >
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title || `${p.target_role} Plan`} ({p.progressPercentage || 0}% Done)
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn--outline"
                    style={{ padding: "0.4rem 0.75rem", fontSize: "0.85rem" }}
                    onClick={() => setShowAddTaskModal(true)}
                  >
                    + Add Task
                  </button>
                  <button
                    type="button"
                    className="btn btn--outline"
                    style={{ padding: "0.4rem 0.75rem", fontSize: "0.85rem" }}
                    onClick={handleRegenerate}
                    title="Regenerate remaining incomplete tasks"
                  >
                    🔄 Refresh Tasks
                  </button>
                  <button
                    type="button"
                    className="btn btn--danger"
                    style={{ padding: "0.4rem 0.85rem", fontSize: "0.85rem" }}
                    onClick={handleDeletePlan}
                  >
                    Delete Plan
                  </button>
                </div>
              </div>

              {isPlanLoading ? (
                <div style={{ textAlign: "center", padding: "3rem" }}>
                  <Loader />
                </div>
              ) : activePlan && (
                <>
                  {/* Progress Dashboard Banner */}
                  <div
                    className="glass-card"
                    style={{
                      padding: "1.75rem",
                      marginBottom: "1.75rem",
                      border: "1px solid var(--panel-border)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        flexWrap: "wrap",
                        gap: "1rem",
                        marginBottom: "1.25rem",
                      }}
                    >
                      <div>
                        <span className="eyebrow" style={{ textTransform: "uppercase" }}>
                          Target Role: {activePlan.target_role}
                        </span>
                        <h2 style={{ fontSize: "1.5rem", margin: "0.2rem 0" }}>
                          {activePlan.title}
                        </h2>
                        <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", margin: "0" }}>
                          Pace: <strong>{activePlan.available_minutes_per_day} mins/day</strong> • Style: <span style={{ textTransform: "capitalize" }}>{activePlan.learning_style}</span>
                        </p>
                      </div>

                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontSize: "2.4rem", fontWeight: 800, color: "var(--teal)", lineHeight: 1 }}>
                          {activePlan.progressPercentage || 0}%
                        </div>
                        <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                          {activePlan.completedItems || 0} of {activePlan.totalItems || 0} tasks finished
                        </span>
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div
                      style={{
                        height: "9px",
                        background: isLight ? "rgba(5, 150, 105, 0.12)" : "rgba(0, 245, 184, 0.12)",
                        borderRadius: "999px",
                        overflow: "hidden",
                        marginBottom: "1rem",
                      }}
                    >
                      <div
                        style={{
                          height: "100%",
                          width: `${Math.max(2, activePlan.progressPercentage || 0)}%`,
                          background: "linear-gradient(90deg, var(--accent-mint), var(--accent-lime))",
                          borderRadius: "999px",
                          transition: "width 0.4s ease",
                        }}
                      />
                    </div>

                    {/* Target Skill Gaps Badges */}
                    {Array.isArray(activePlan.skill_gaps) && activePlan.skill_gaps.length > 0 && (
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.85rem" }}>
                        <span style={{ color: "var(--text-muted)" }}>Targeted Competencies:</span>
                        {activePlan.skill_gaps.map((gap, gIdx) => (
                          <span
                            key={gIdx}
                            style={{
                              background: isLight ? "rgba(5, 150, 105, 0.09)" : "rgba(98, 245, 160, 0.12)",
                              color: "var(--accent-mint)",
                              padding: "0.25rem 0.65rem",
                              borderRadius: "9999px",
                              fontSize: "0.78rem",
                              fontWeight: 600,
                              border: isLight ? "1px solid rgba(5, 150, 105, 0.22)" : "1px solid rgba(98, 245, 160, 0.22)",
                            }}
                          >
                            {gap}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {toggleError && (
                    <div
                      role="alert"
                      style={{
                        padding: "0.85rem 1.1rem",
                        borderRadius: "10px",
                        background: "rgba(255, 77, 109, 0.12)",
                        border: "1px solid rgba(255, 77, 109, 0.35)",
                        color: "var(--danger)",
                        marginBottom: "1rem",
                        fontSize: "0.9rem",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "0.75rem",
                      }}
                    >
                      <span>{toggleError}</span>
                      <button
                        type="button"
                        onClick={() => setToggleError("")}
                        aria-label="Dismiss roadmap update error"
                        style={{
                          background: "none",
                          border: "none",
                          color: "inherit",
                          cursor: "pointer",
                          fontWeight: 700,
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  )}

                  {/* Filter Tabs */}
                  <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1.25rem", flexWrap: "wrap" }}>
                    {[
                      { id: "all", label: "All Tasks" },
                      { id: "pending", label: "Incomplete" },
                      { id: "completed", label: "Completed" },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        style={{
                          background:
                            statusFilter === tab.id
                              ? "var(--accent-mint)"
                              : isLight
                              ? "rgba(5, 150, 105, 0.08)"
                              : "rgba(98, 245, 160, 0.08)",
                          color:
                            statusFilter === tab.id
                              ? isLight
                                ? "#ffffff"
                                : "#050907"
                              : "var(--title)",
                          border:
                            statusFilter === tab.id
                              ? "1px solid transparent"
                              : isLight
                              ? "1px solid rgba(5, 150, 105, 0.2)"
                              : "1px solid rgba(98, 245, 160, 0.18)",
                          padding: "0.42rem 0.95rem",
                          borderRadius: "9999px",
                          fontSize: "0.85rem",
                          cursor: "pointer",
                          fontWeight: statusFilter === tab.id ? 700 : 500,
                          transition: "all 0.2s ease",
                        }}
                        onClick={() => setStatusFilter(tab.id)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* Staged Modules & Tasks List */}
                  {Object.keys(stagesMap).length === 0 ? (
                    <div className="glass-card" style={{ textAlign: "center", padding: "2.5rem" }}>
                      <p style={{ color: "var(--text-muted)" }}>No tasks matching selected filter.</p>
                    </div>
                  ) : (
                    <div style={{ display: "grid", gap: "1.75rem" }}>
                      {Object.entries(stagesMap).map(([stageName, stageTasks]) => (
                        <div key={stageName}>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.75rem" }}>
                            <span style={{ color: "var(--teal)", fontWeight: 700, fontSize: "1.05rem" }}>
                              📌 {stageName}
                            </span>
                            <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                              ({stageTasks.length} tasks)
                            </span>
                          </div>

                          <div style={{ display: "grid", gap: "0.75rem" }}>
                            {stageTasks.map((taskItem) => {
                              const isDone = taskItem.status === "completed";
                              return (
                                <article
                                  key={taskItem.id}
                                  className="glass-card"
                                  style={{
                                    padding: "1.25rem",
                                    display: "flex",
                                    alignItems: "flex-start",
                                    gap: "1rem",
                                    border: isDone
                                      ? isLight
                                        ? "1px solid rgba(5, 150, 105, 0.35)"
                                        : "1px solid rgba(98, 245, 160, 0.35)"
                                      : "1px solid var(--panel-border)",
                                    opacity: isDone ? 0.85 : 1,
                                    background: isDone
                                      ? isLight
                                        ? "rgba(5, 150, 105, 0.05)"
                                        : "rgba(98, 245, 160, 0.04)"
                                      : "var(--bg-card)",
                                    transition: "all 0.2s ease",
                                  }}
                                >
                                  {/* Completion Checkbox */}
                                  <input
                                    type="checkbox"
                                    checked={isDone}
                                    disabled={togglingItemIds.has(taskItem.id)}
                                    onChange={() => handleToggleItem(taskItem)}
                                    style={{
                                      marginTop: "0.3rem",
                                      width: "18px",
                                      height: "18px",
                                      accentColor: "var(--accent-mint)",
                                      cursor: togglingItemIds.has(taskItem.id) ? "wait" : "pointer",
                                    }}
                                    id={`task-${taskItem.id}`}
                                  />

                                  {/* Task Info */}
                                  <div style={{ flex: 1 }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.25rem" }}>
                                      <label
                                        htmlFor={`task-${taskItem.id}`}
                                        style={{
                                          fontSize: "1rem",
                                          fontWeight: 600,
                                          color: isDone ? "var(--teal)" : "var(--title)",
                                          textDecoration: isDone ? "line-through" : "none",
                                          cursor: "pointer",
                                        }}
                                      >
                                        {taskItem.topic}
                                      </label>

                                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                                        <span className="status-pill" style={{ fontSize: "0.72rem" }}>
                                          ⏱️ {taskItem.estimated_minutes}m
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteTask(taskItem.id)}
                                          style={{
                                            background: "none",
                                            border: "none",
                                            color: "var(--text-muted)",
                                            cursor: "pointer",
                                            fontSize: "0.85rem",
                                            padding: "0 0.3rem",
                                          }}
                                          title="Delete task"
                                        >
                                          ✕
                                        </button>
                                      </div>
                                    </div>

                                    <p
                                      style={{
                                        margin: "0 0 0.5rem",
                                        fontSize: "0.88rem",
                                        color: "var(--text)",
                                        lineHeight: 1.5,
                                      }}
                                    >
                                      {taskItem.task}
                                    </p>

                                    {taskItem.practice_outcome && (
                                      <div
                                        style={{
                                          fontSize: "0.8rem",
                                          color: "var(--text-muted)",
                                          marginBottom: "0.5rem",
                                          background: isLight ? "rgba(5, 150, 105, 0.07)" : "rgba(0, 245, 184, 0.06)",
                                          border: isLight ? "1px solid rgba(5, 150, 105, 0.16)" : "1px solid rgba(0, 245, 184, 0.16)",
                                          padding: "0.38rem 0.7rem",
                                          borderRadius: "8px",
                                          display: "inline-block",
                                        }}
                                      >
                                        💡 <strong>Outcome:</strong> {taskItem.practice_outcome}
                                      </div>
                                    )}

                                    {taskItem.resource_url && (
                                      <div>
                                        <a
                                          href={taskItem.resource_url}
                                          target="_blank"
                                          rel="noreferrer"
                                          style={{
                                            color: "var(--blue)",
                                            fontSize: "0.8rem",
                                            fontWeight: 500,
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: "0.3rem",
                                          }}
                                        >
                                          📖 Official Documentation Reference →
                                        </a>
                                      </div>
                                    )}
                                  </div>
                                </article>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* Modal: Generate New Plan */}
          {showCreateModal && (
            <div
              className="nexa-modal-backdrop"
              role="presentation"
              onClick={() => {
                if (!isSubmitting) setShowCreateModal(false);
              }}
            >
              <div
                className="nexa-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="create-roadmap-title"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="nexa-modal__header">
                  <div>
                    <span className="eyebrow" style={{ marginBottom: "0.35rem" }}>
                      AI Roadmap Generator
                    </span>
                    <h3 id="create-roadmap-title" style={{ margin: 0, fontSize: "1.35rem", color: "var(--title)", fontWeight: 800 }}>
                      Generate Personalized Roadmap
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="nexa-modal__close"
                    aria-label="Close modal"
                    onClick={() => setShowCreateModal(false)}
                    disabled={isSubmitting}
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={handleCreatePlan} style={{ display: "grid", gap: "1.15rem" }}>
                  <div>
                    <label htmlFor="roadmap-target-role" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                      Target Role *
                    </label>
                    <input
                      id="roadmap-target-role"
                      type="text"
                      className="form-input"
                      value={targetRole}
                      onChange={(e) => setTargetRole(e.target.value)}
                      placeholder="e.g. Senior Backend Engineer"
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="roadmap-skill-gaps" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                      Focus Areas / Skill Gaps (comma-separated)
                    </label>
                    <input
                      id="roadmap-skill-gaps"
                      type="text"
                      className="form-input"
                      value={skillGapsInput}
                      onChange={(e) => setSkillGapsInput(e.target.value)}
                      placeholder="e.g. PostgreSQL, System Design, Docker, Redis"
                    />
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "1rem" }}>
                    <div>
                      <label htmlFor="roadmap-daily-time" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                        Daily Study Time
                      </label>
                      <select
                        id="roadmap-daily-time"
                        className="form-input"
                        value={minutesPerDay}
                        onChange={(e) => setMinutesPerDay(e.target.value)}
                      >
                        <option value={30}>30 mins/day</option>
                        <option value={45}>45 mins/day</option>
                        <option value={60}>60 mins/day</option>
                        <option value={90}>90 mins/day</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="roadmap-learning-style" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                        Learning Style
                      </label>
                      <select
                        id="roadmap-learning-style"
                        className="form-input"
                        value={learningStyle}
                        onChange={(e) => setLearningStyle(e.target.value)}
                      >
                        <option value="balanced">Balanced (Theory + Build)</option>
                        <option value="hands-on">Hands-on (Implementation)</option>
                        <option value="deep-dive">Deep Dive (Internals)</option>
                        <option value="fast-track">Fast Track (High-yield)</option>
                      </select>
                    </div>
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "0.75rem", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn--ghost"
                      onClick={() => setShowCreateModal(false)}
                      disabled={isSubmitting}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn btn--primary"
                      disabled={isSubmitting}
                    >
                      {isSubmitting && <span className="btn-spinner" aria-hidden="true" />}
                      <span>{isSubmitting ? "Generating Roadmap..." : "Generate Roadmap →"}</span>
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Modal: Add Custom Task */}
          {showAddTaskModal && (
            <div
              className="nexa-modal-backdrop"
              role="presentation"
              onClick={() => {
                if (!isSubmitting) setShowAddTaskModal(false);
              }}
            >
              <div
                className="nexa-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="add-task-title"
                style={{ maxWidth: "510px" }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="nexa-modal__header">
                  <div>
                    <span className="eyebrow" style={{ marginBottom: "0.35rem" }}>
                      Custom Study Module
                    </span>
                    <h3 id="add-task-title" style={{ margin: 0, fontSize: "1.35rem", color: "var(--title)", fontWeight: 800 }}>
                      Add Custom Study Task
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="nexa-modal__close"
                    aria-label="Close modal"
                    onClick={() => setShowAddTaskModal(false)}
                    disabled={isSubmitting}
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={handleAddCustomTask} style={{ display: "grid", gap: "1.1rem" }}>
                  <div>
                    <label htmlFor="task-topic-name" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                      Topic Name *
                    </label>
                    <input
                      id="task-topic-name"
                      type="text"
                      className="form-input"
                      value={newTaskTopic}
                      onChange={(e) => setNewTaskTopic(e.target.value)}
                      placeholder="e.g. Distributed Tracing with OpenTelemetry"
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="task-description" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                      Task Description *
                    </label>
                    <textarea
                      id="task-description"
                      className="form-input"
                      value={newTaskAction}
                      onChange={(e) => setNewTaskAction(e.target.value)}
                      placeholder="Describe what you plan to study, read, or build..."
                      rows={3}
                      required
                    />
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "1rem" }}>
                    <div>
                      <label htmlFor="task-minutes" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                        Time Estimate (mins)
                      </label>
                      <input
                        id="task-minutes"
                        type="number"
                        className="form-input"
                        value={newTaskMinutes}
                        onChange={(e) => setNewTaskMinutes(e.target.value)}
                        min={15}
                        max={300}
                      />
                    </div>

                    <div>
                      <label htmlFor="task-stage" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                        Stage / Category
                      </label>
                      <input
                        id="task-stage"
                        type="text"
                        className="form-input"
                        value={newTaskStage}
                        onChange={(e) => setNewTaskStage(e.target.value)}
                        placeholder="e.g. Custom Electives"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="task-outcome" style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--title)", marginBottom: "0.4rem" }}>
                      Expected Outcome (optional)
                    </label>
                    <input
                      id="task-outcome"
                      type="text"
                      className="form-input"
                      value={newTaskOutcome}
                      onChange={(e) => setNewTaskOutcome(e.target.value)}
                      placeholder="e.g. Working tracing middleware in Express"
                    />
                  </div>

                  <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "0.75rem", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn--ghost"
                      onClick={() => setShowAddTaskModal(false)}
                      disabled={isSubmitting}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="btn btn--primary"
                      disabled={isSubmitting}
                    >
                      {isSubmitting && <span className="btn-spinner" aria-hidden="true" />}
                      <span>{isSubmitting ? "Adding..." : "Add to Roadmap"}</span>
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default LearningRoadmap;
