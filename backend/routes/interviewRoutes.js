const express = require("express");
const {
  getInterviewStatusHandler,
  createInterviewHandler,
  getInterviewsHandler,
  getInterviewByIdHandler,
  startInterviewHandler,
  submitAnswerHandler,
  nextQuestionHandler,
  completeInterviewHandler,
  abandonInterviewHandler,
  getInterviewEvaluationsHandler,
  retryEvaluationsHandler,
} = require("../controllers/interviewController");
const { protect } = require("../middleware/authMiddleware");
const rateLimit = require("../middleware/rateLimitMiddleware");

const router = express.Router();

const perUserKey = (prefix) => (req) => `${prefix}:${req.user?.id || req.ip || "unknown"}`;

const createInterviewLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: perUserKey("interview-create"),
});

const submitAnswerLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 12,
  keyGenerator: perUserKey("interview-answer"),
});

const nextQuestionLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 12,
  keyGenerator: perUserKey("interview-next"),
});

const completeInterviewLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyGenerator: perUserKey("interview-complete"),
});

const retryEvaluationsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: perUserKey("interview-retry-eval"),
});

router.use(protect);

router.get("/status", getInterviewStatusHandler);
router.post("/", createInterviewLimiter, createInterviewHandler);
router.get("/", getInterviewsHandler);
router.get("/:id", getInterviewByIdHandler);
router.post("/:id/start", startInterviewHandler);
router.post("/:id/answers", submitAnswerLimiter, submitAnswerHandler);
router.post("/:id/next-question", nextQuestionLimiter, nextQuestionHandler);
router.post("/:id/complete", completeInterviewLimiter, completeInterviewHandler);
router.post("/:id/abandon", abandonInterviewHandler);
router.get("/:id/evaluations", getInterviewEvaluationsHandler);
router.post("/:id/retry-evaluations", retryEvaluationsLimiter, retryEvaluationsHandler);

module.exports = router;
