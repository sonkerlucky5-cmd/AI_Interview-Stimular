const { pool } = require("../config/db");

const SAFE_TZ_RE = /^(?:UTC|GMT|Etc\/GMT(?:[+-]\d{1,2})?|Etc\/UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2})$/;
const SUPPORTED_TIMEZONES =
  typeof Intl !== "undefined" && typeof Intl.supportedValuesOf === "function"
    ? new Set(Intl.supportedValuesOf("timeZone").map((z) => z.toLowerCase()))
    : null;

const resolveTimeZone = (rawTz) => {
  if (typeof rawTz !== "string") return "UTC";
  const candidate = rawTz.trim();
  if (!candidate || candidate.length > 64 || !SAFE_TZ_RE.test(candidate)) {
    return "UTC";
  }
  const upper = candidate.toUpperCase();
  if (upper === "UTC" || upper === "GMT" || upper === "ETC/UTC") {
    return "UTC";
  }
  try {
    const formatter = new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    const resolved = formatter.resolvedOptions()?.timeZone;
    if (!resolved) return "UTC";
    if (
      SUPPORTED_TIMEZONES &&
      !SUPPORTED_TIMEZONES.has(resolved.toLowerCase()) &&
      !SUPPORTED_TIMEZONES.has(candidate.toLowerCase())
    ) {
      return "UTC";
    }
    return candidate;
  } catch {
    return "UTC";
  }
};

const buildWeeklyDateWindow = (nowDate = new Date(), timeZone = "UTC") => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(nowDate);
  const year = Number(parts.find((p) => p.type === "year")?.value || 0);
  const month = Number(parts.find((p) => p.type === "month")?.value || 0);
  const day = Number(parts.find((p) => p.type === "day")?.value || 0);

  const days = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const calDate = new Date(Date.UTC(year, month - 1, day - offset));
    days.push({
      date: calDate.toISOString().slice(0, 10),
      day: calDate.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
    });
  }
  return days;
};

const computeProgressionAndAverages = (rows = [], provenanceCounts = {}) => {
  const history = [];
  let completedExcludedCount = 0;

  rows.forEach((r) => {
    const aiEvaluatedCount = Number(r.ai_evaluated_count || 0);
    const excludedCount = Number(r.excluded_count || 0);
    completedExcludedCount += excludedCount;

    if (aiEvaluatedCount > 0 && r.overall_score !== null && r.overall_score !== undefined) {
      history.push({
        interviewId: r.id,
        targetRole: r.target_role,
        difficulty: r.difficulty,
        date: r.created_at,
        aiEvaluatedCount,
        excludedCount,
        score: parseInt(r.overall_score, 10),
        dimensions: {
          relevance: parseInt(r.relevance || "0", 10),
          technical_correctness: parseInt(r.technical_correctness || "0", 10),
          completeness: parseInt(r.completeness || "0", 10),
          reasoning_structure: parseInt(r.reasoning_structure || "0", 10),
          practical_tradeoffs: parseInt(r.practical_tradeoffs || "0", 10),
        },
      });
    }
  });

  let avgOverall = null;
  const dimensionAverages = {
    relevance: null,
    technical_correctness: null,
    completeness: null,
    reasoning_structure: null,
    practical_tradeoffs: null,
  };

  if (history.length > 0) {
    const sumOverall = history.reduce((acc, h) => acc + h.score, 0);
    avgOverall = Math.round(sumOverall / history.length);

    Object.keys(dimensionAverages).forEach((key) => {
      const sumDim = history.reduce((acc, h) => acc + h.dimensions[key], 0);
      dimensionAverages[key] = Math.round(sumDim / history.length);
    });
  }

  const aiEvaluatedAnswerCount = Number(
    provenanceCounts.ai_evaluated_answer_count ??
      history.reduce((acc, h) => acc + h.aiEvaluatedCount, 0)
  );
  const excludedAnswerCount = Number(
    provenanceCounts.excluded_answer_count ?? completedExcludedCount
  );

  return {
    history,
    avgOverall,
    dimensionAverages,
    aiScoredSessionCount: history.length,
    aiEvaluatedAnswerCount,
    excludedAnswerCount,
  };
};

const createAnalyticsHandlers = ({ db = pool, getNow = () => Date.now() } = {}) => {
const getAnalyticsOverview = async (req, res, next) => {
  try {
    const userId = req.user.id;
    let timeZone = resolveTimeZone(req.query?.tz || req.headers?.["x-timezone"]);

    // 1. Session status counts
    const statusCountsQuery = `
      SELECT 
        COUNT(*) AS total_interviews,
        COUNT(*) FILTER (WHERE status = 'completed') AS completed_count,
        COUNT(*) FILTER (WHERE status = 'in_progress') AS in_progress_count,
        COUNT(*) FILTER (WHERE status = 'abandoned') AS abandoned_count,
        COUNT(*) FILTER (WHERE status = 'pending') AS pending_count
      FROM interviews
      WHERE user_id = $1;
    `;
    const statusRes = await db.query(statusCountsQuery, [userId]);
    const counts = statusRes.rows[0];

    const total = parseInt(counts.total_interviews, 10);
    const completed = parseInt(counts.completed_count, 10);
    const inProgress = parseInt(counts.in_progress_count, 10);
    const abandoned = parseInt(counts.abandoned_count, 10);
    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

    // 2. Score progression & overall average (verified AI completed evaluations ONLY)
    const scoresQuery = `
      SELECT 
        i.id,
        i.target_role,
        i.difficulty,
        i.created_at,
        COUNT(ae.id) FILTER (
          WHERE ae.evaluation_source = 'ai'
            AND ae.evaluation_status = 'completed'
            AND (ae.scores->>'overall') ~ '^[0-9]+(\\.[0-9]+)?$'
        )::int AS ai_evaluated_count,
        COUNT(ia.id) FILTER (
          WHERE ia.id IS NOT NULL
            AND (
              ae.id IS NULL
              OR ae.evaluation_source IS DISTINCT FROM 'ai'
              OR ae.evaluation_status IS DISTINCT FROM 'completed'
              OR NOT ((ae.scores->>'overall') ~ '^[0-9]+(\\.[0-9]+)?$')
            )
        )::int AS excluded_count,
        ROUND(AVG((ae.scores->>'overall')::numeric) FILTER (
          WHERE ae.evaluation_source = 'ai'
            AND ae.evaluation_status = 'completed'
            AND (ae.scores->>'overall') ~ '^[0-9]+(\\.[0-9]+)?$'
        ), 0) AS overall_score,
        ROUND(AVG((ae.scores->>'relevance')::numeric) FILTER (
          WHERE ae.evaluation_source = 'ai'
            AND ae.evaluation_status = 'completed'
            AND (ae.scores->>'relevance') ~ '^[0-9]+(\\.[0-9]+)?$'
        ), 0) AS relevance,
        ROUND(AVG((ae.scores->>'technical_correctness')::numeric) FILTER (
          WHERE ae.evaluation_source = 'ai'
            AND ae.evaluation_status = 'completed'
            AND (ae.scores->>'technical_correctness') ~ '^[0-9]+(\\.[0-9]+)?$'
        ), 0) AS technical_correctness,
        ROUND(AVG((ae.scores->>'completeness')::numeric) FILTER (
          WHERE ae.evaluation_source = 'ai'
            AND ae.evaluation_status = 'completed'
            AND (ae.scores->>'completeness') ~ '^[0-9]+(\\.[0-9]+)?$'
        ), 0) AS completeness,
        ROUND(AVG((ae.scores->>'reasoning_structure')::numeric) FILTER (
          WHERE ae.evaluation_source = 'ai'
            AND ae.evaluation_status = 'completed'
            AND (ae.scores->>'reasoning_structure') ~ '^[0-9]+(\\.[0-9]+)?$'
        ), 0) AS reasoning_structure,
        ROUND(AVG((ae.scores->>'practical_tradeoffs')::numeric) FILTER (
          WHERE ae.evaluation_source = 'ai'
            AND ae.evaluation_status = 'completed'
            AND (ae.scores->>'practical_tradeoffs') ~ '^[0-9]+(\\.[0-9]+)?$'
        ), 0) AS practical_tradeoffs
      FROM interviews i
      JOIN interview_questions iq ON iq.interview_id = i.id
      JOIN interview_answers ia ON ia.question_id = iq.id
      LEFT JOIN answer_evaluations ae ON ae.answer_id = ia.id
      WHERE i.user_id = $1 AND i.status = 'completed'
      GROUP BY i.id
      ORDER BY i.created_at ASC;
    `;
    const scoresRes = await db.query(scoresQuery, [userId]);

    const provenanceRes = await db.query(
      `
        SELECT
          COUNT(ia.id) FILTER (
            WHERE ae.evaluation_source = 'ai'
              AND ae.evaluation_status = 'completed'
              AND (ae.scores->>'overall') ~ '^[0-9]+(\\.[0-9]+)?$'
          )::int AS ai_evaluated_answer_count,
          COUNT(ia.id) FILTER (
            WHERE ae.id IS NULL
              OR ae.evaluation_source IS DISTINCT FROM 'ai'
              OR ae.evaluation_status IS DISTINCT FROM 'completed'
              OR NOT ((ae.scores->>'overall') ~ '^[0-9]+(\\.[0-9]+)?$')
          )::int AS excluded_answer_count
        FROM interviews i
        JOIN interview_questions iq ON iq.interview_id = i.id
        JOIN interview_answers ia ON ia.question_id = iq.id
        LEFT JOIN answer_evaluations ae ON ae.answer_id = ia.id
        WHERE i.user_id = $1;
      `,
      [userId]
    );

    const {
      history,
      avgOverall,
      dimensionAverages,
      aiScoredSessionCount,
      aiEvaluatedAnswerCount,
      excludedAnswerCount,
    } = computeProgressionAndAverages(scoresRes.rows, provenanceRes.rows[0] || {});

    const nowDate = new Date(getNow());
    let weeklyWindow = buildWeeklyDateWindow(nowDate, timeZone);

    let weeklyRes;
    const weeklySql = `
      /* weekly_activity */
      SELECT to_char((created_at AT TIME ZONE $2)::date, 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
      FROM interviews
      WHERE user_id = $1
        AND (created_at AT TIME ZONE $2)::date >= $3::date
        AND (created_at AT TIME ZONE $2)::date <= $4::date
      GROUP BY 1
    `;
    try {
      weeklyRes = await db.query(weeklySql, [
        userId,
        timeZone,
        weeklyWindow[0].date,
        weeklyWindow[weeklyWindow.length - 1].date,
      ]);
    } catch (tzErr) {
      if (tzErr?.code === "22023" && timeZone !== "UTC") {
        timeZone = "UTC";
        weeklyWindow = buildWeeklyDateWindow(nowDate, "UTC");
        weeklyRes = await db.query(weeklySql, [
          userId,
          "UTC",
          weeklyWindow[0].date,
          weeklyWindow[weeklyWindow.length - 1].date,
        ]);
      } else {
        throw tzErr;
      }
    }

    const weeklyMap = new Map(
      (weeklyRes.rows || []).map((row) => {
        const raw = row.day;
        const key = raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).slice(0, 10);
        return [key, Number(row.count)];
      })
    );
    const weeklyActivity = weeklyWindow.map((entry) => ({
      date: entry.date,
      day: entry.day,
      count: weeklyMap.get(entry.date) || 0,
    }));

    res.status(200).json({
      success: true,
      data: {
        metrics: {
          totalInterviews: total,
          completedCount: completed,
          inProgressCount: inProgress,
          abandonedCount: abandoned,
          completionRate,
          averageOverallScore: avgOverall,
          aiScoredSessionCount,
          aiEvaluatedAnswerCount,
          excludedAnswerCount,
          timezone: timeZone,
          isSmallSample: aiScoredSessionCount < 3,
          sampleNotice:
            aiScoredSessionCount < 3
              ? "Sample size is small (< 3 AI-evaluated interviews). Complete more AI-scored interviews for reliable trends."
              : null,
        },
        dimensionAverages,
        progressionTimeline: history,
        weeklyActivity,
      },
    });
  } catch (error) {
    next(error);
  }
};

const getSkillsAnalytics = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const query = `
      SELECT 
        iq.category,
        COUNT(ae.id) FILTER (
          WHERE ae.evaluation_source = 'ai'
            AND ae.evaluation_status = 'completed'
            AND (ae.scores->>'overall') ~ '^[0-9]+(\\.[0-9]+)?$'
        )::int AS questions_evaluated,
        COUNT(ia.id) FILTER (
          WHERE ae.id IS NULL
            OR ae.evaluation_source IS DISTINCT FROM 'ai'
            OR ae.evaluation_status IS DISTINCT FROM 'completed'
            OR NOT ((ae.scores->>'overall') ~ '^[0-9]+(\\.[0-9]+)?$')
        )::int AS excluded_count,
        ROUND(AVG((ae.scores->>'overall')::numeric) FILTER (
          WHERE ae.evaluation_source = 'ai'
            AND ae.evaluation_status = 'completed'
            AND (ae.scores->>'overall') ~ '^[0-9]+(\\.[0-9]+)?$'
        ), 0) AS category_average_score
      FROM interview_questions iq
      JOIN interview_answers ia ON ia.question_id = iq.id
      LEFT JOIN answer_evaluations ae ON ae.answer_id = ia.id
      JOIN interviews i ON i.id = iq.interview_id
      WHERE i.user_id = $1
      GROUP BY iq.category
      ORDER BY category_average_score DESC NULLS LAST;
    `;
    const { rows } = await db.query(query, [userId]);

    const excludedCount = rows.reduce((acc, r) => acc + Number(r.excluded_count || 0), 0);
    const categories = rows
      .filter((r) => Number(r.questions_evaluated || 0) > 0 && r.category_average_score !== null)
      .map((r) => ({
        category: r.category,
        questionsEvaluated: parseInt(r.questions_evaluated, 10),
        averageScore: parseInt(r.category_average_score, 10),
      }));

    const topStrengths = categories.filter((c) => c.averageScore >= 75);
    const practiceGaps = categories.filter((c) => c.averageScore < 75);

    res.status(200).json({
      success: true,
      data: {
        categories,
        topStrengths,
        practiceGaps,
        excludedCount,
      },
    });
  } catch (error) {
    next(error);
  }
};

  return {
    getAnalyticsOverview,
    getSkillsAnalytics,
  };
};

module.exports = {
  resolveTimeZone,
  buildWeeklyDateWindow,
  computeProgressionAndAverages,
  createAnalyticsHandlers,
  ...createAnalyticsHandlers(),
};
