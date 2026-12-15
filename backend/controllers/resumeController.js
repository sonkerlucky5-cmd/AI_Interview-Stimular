const fs = require("fs");
const path = require("path");
const Resume = require("../models/Resume");
const { removeUploadedResumeFiles } = require("./authController");
const { validateFileSignature, uploadDir } = require("../middleware/uploadMiddleware");
const { extractTextFromFile, extractSkillsAndEntities } = require("../services/resumeService");
const { assertResumeUploadQuota, createUserQuotaLockRunner } = require("../services/quotaService");
const ApiError = require("../utils/ApiError");

const createResumeHandlers = ({
  resumeModel = Resume,
  validateSigFn = validateFileSignature,
  extractTextFn = extractTextFromFile,
  extractSkillsFn = extractSkillsAndEntities,
  quota = { assertResumeUploadQuota },
  withTransactionFn = null,
  unlinkFileFn = (filePath) => fs.promises.unlink(filePath).catch(() => {}),
  removeFilesFn = removeUploadedResumeFiles,
  baseUploadDir = uploadDir,
} = {}) => {
const runWithUserLock = createUserQuotaLockRunner({
  withTransactionFn,
  useRealDbDefault: resumeModel === Resume,
});
const uploadResumeHandler = async (req, res, next) => {
  try {
    if (!req.file) {
      throw new ApiError(400, "Please upload a resume file (PDF or DOCX).", "NO_FILE_UPLOADED");
    }

    // Unlocked pre-check rejects clearly over-quota uploads before disk I/O / parsing
    try {
      const precheckUploads = await resumeModel.countMonthlyUploadsByUser(req.user.id);
      quota.assertResumeUploadQuota(req.user.tier, precheckUploads);
    } catch (quotaErr) {
      await unlinkFileFn(req.file.path);
      throw quotaErr;
    }

    const ext = path.extname(req.file.originalname).toLowerCase();

    // 1. Validate magic bytes / signature (outside DB transaction)
    try {
      await validateSigFn(req.file.path, ext);
    } catch (sigErr) {
      await unlinkFileFn(req.file.path);
      throw sigErr;
    }

    // 2. Extract plain text (outside DB transaction)
    let parsedText = "";
    try {
      parsedText = await extractTextFn(req.file.path, req.file.mimetype);
    } catch (parseErr) {
      await unlinkFileFn(req.file.path);
      throw parseErr;
    }

    // 3. Extract skills & structured metrics (outside DB transaction)
    const extractedData = extractSkillsFn(parsedText);

    // 4. Re-count, enforce quota, and insert atomically under user row lock
    let resume;
    try {
      resume = await runWithUserLock(req.user.id, async (client) => {
        const monthlyUploads = await resumeModel.countMonthlyUploadsByUser(req.user.id, client);
        quota.assertResumeUploadQuota(req.user.tier, monthlyUploads);

        return resumeModel.create(
          {
            userId: req.user.id,
            fileName: req.file.originalname,
            storageKey: req.file.filename,
            mimeType: req.file.mimetype,
            sizeBytes: req.file.size,
            parsedText,
            extractedData,
          },
          client
        );
      });
    } catch (dbOrQuotaErr) {
      await unlinkFileFn(req.file.path);
      throw dbOrQuotaErr;
    }

    res.status(201).json({
      success: true,
      message: "Resume uploaded and parsed successfully.",
      data: resume,
    });
  } catch (error) {
    next(error);
  }
};

const getResumesHandler = async (req, res, next) => {
  try {
    const resumes = await resumeModel.findByUser(req.user.id);
    res.status(200).json({
      success: true,
      data: resumes,
    });
  } catch (error) {
    next(error);
  }
};

const getResumeByIdHandler = async (req, res, next) => {
  try {
    const resume = await resumeModel.findByIdAndUser(req.params.id, req.user.id);
    if (!resume) {
      throw new ApiError(404, "Resume not found.", "RESUME_NOT_FOUND");
    }

    res.status(200).json({
      success: true,
      data: resume,
    });
  } catch (error) {
    next(error);
  }
};

const deleteResumeHandler = async (req, res, next) => {
  try {
    const resume = await resumeModel.findByIdAndUser(req.params.id, req.user.id);
    if (!resume) {
      throw new ApiError(404, "Resume not found.", "RESUME_NOT_FOUND");
    }

    // 1. Delete DB record
    await resumeModel.hardDelete(req.params.id, req.user.id);

    // 2. Delete physical file safely via path containment helper
    if (resume.storage_key) {
      await removeFilesFn([resume.storage_key], baseUploadDir);
    }

    res.status(200).json({
      success: true,
      message: "Resume deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};

  return {
    uploadResumeHandler,
    getResumesHandler,
    getResumeByIdHandler,
    deleteResumeHandler,
  };
};

module.exports = {
  createResumeHandlers,
  ...createResumeHandlers(),
};
