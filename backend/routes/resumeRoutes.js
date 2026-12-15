const express = require("express");
const {
  uploadResumeHandler,
  getResumesHandler,
  getResumeByIdHandler,
  deleteResumeHandler,
} = require("../controllers/resumeController");
const { protect } = require("../middleware/authMiddleware");
const { uploadResume } = require("../middleware/uploadMiddleware");
const rateLimit = require("../middleware/rateLimitMiddleware");

const router = express.Router();

const resumeUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `resume-upload:${req.user?.id || req.ip || "unknown"}`,
});

router.use(protect);

router.post("/", resumeUploadLimiter, uploadResume, uploadResumeHandler);
router.get("/", getResumesHandler);
router.get("/:id", getResumeByIdHandler);
router.delete("/:id", deleteResumeHandler);

module.exports = router;
