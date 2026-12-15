const express = require("express");
const {
  listDocumentsHandler,
  getDocumentHandler,
  createDocumentHandler,
  updateDocumentHandler,
  deleteDocumentHandler,
  improveDocumentHandler,
  saveAsResumeHandler,
  importFromUploadedResumeHandler,
  keywordCheckHandler,
} = require("../controllers/resumeBuilderController");
const { protect } = require("../middleware/authMiddleware");
const rateLimit = require("../middleware/rateLimitMiddleware");

const router = express.Router();

const perUserKey = (prefix) => (req) => `${prefix}:${req.user?.id || req.ip || "unknown"}`;

const builderImportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: perUserKey("builder-import"),
});

const builderImproveLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 12,
  keyGenerator: perUserKey("builder-improve"),
});

router.use(protect);

router.get("/", listDocumentsHandler);
router.post("/", createDocumentHandler);
router.post("/import-from-resume/:resumeId", builderImportLimiter, importFromUploadedResumeHandler);
router.get("/:id", getDocumentHandler);
router.patch("/:id", updateDocumentHandler);
router.put("/:id", updateDocumentHandler);
router.delete("/:id", deleteDocumentHandler);
router.post("/:id/improve", builderImproveLimiter, improveDocumentHandler);
router.post("/:id/save-as-resume", saveAsResumeHandler);
router.post("/:id/keyword-check", keywordCheckHandler);

module.exports = router;
