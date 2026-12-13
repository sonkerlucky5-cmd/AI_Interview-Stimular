const Resume = require("../models/Resume");
const ResumeDocument = require("../models/ResumeDocument");
const { extractSkillsAndEntities } = require("../services/resumeService");
const {
  assertResumeBuilderQuota,
  assertResumeImproveQuota,
} = require("../services/quotaService");
const {
  validateAndSanitizeDocumentPayload,
  renderResumeToPlainText,
  validateImprovePayload,
  improveResumeText,
} = require("../services/resumeBuilderService");
const ApiError = require("../utils/ApiError");
const catchAsync = require("../utils/catchAsync");

const createResumeBuilderHandlers = ({
  docModel = ResumeDocument,
  resumeModel = Resume,
  extractSkills = extractSkillsAndEntities,
  improveFn = improveResumeText,
  quota = { assertResumeBuilderQuota, assertResumeImproveQuota },
} = {}) => {
  const listDocumentsHandler = catchAsync(async (req, res) => {
    const docs = await docModel.findByUser(req.user.id);
    res.status(200).json({
      success: true,
      data: docs,
    });
  });

  const getDocumentHandler = catchAsync(async (req, res) => {
    const doc = await docModel.findByIdAndUser(req.params.id, req.user.id);
    if (!doc) {
      throw new ApiError(404, "Resume document not found.", "RESUME_DOCUMENT_NOT_FOUND");
    }
    res.status(200).json({
      success: true,
      data: doc,
    });
  });

  const createDocumentHandler = catchAsync(async (req, res) => {
    const currentCount = await docModel.countByUser(req.user.id);
    quota.assertResumeBuilderQuota(req.user.tier, currentCount);

    const payload = validateAndSanitizeDocumentPayload(req.body || {});
    const created = await docModel.create({
      userId: req.user.id,
      ...payload,
    });

    res.status(201).json({
      success: true,
      message: "Resume document created.",
      data: created,
    });
  });

  const updateDocumentHandler = catchAsync(async (req, res) => {
    const existing = await docModel.findByIdAndUser(req.params.id, req.user.id);
    if (!existing) {
      throw new ApiError(404, "Resume document not found.", "RESUME_DOCUMENT_NOT_FOUND");
    }

    const payload = validateAndSanitizeDocumentPayload(req.body || {}, { existing });
    const updated = await docModel.updateByIdAndUser(req.params.id, req.user.id, payload);

    res.status(200).json({
      success: true,
      message: "Resume document saved.",
      data: updated,
    });
  });

  const deleteDocumentHandler = catchAsync(async (req, res) => {
    const deleted = await docModel.deleteByIdAndUser(req.params.id, req.user.id);
    if (!deleted) {
      throw new ApiError(404, "Resume document not found.", "RESUME_DOCUMENT_NOT_FOUND");
    }

    res.status(200).json({
      success: true,
      message: "Resume document deleted.",
    });
  });

  const improveDocumentHandler = catchAsync(async (req, res) => {
    const doc = await docModel.findByIdAndUser(req.params.id, req.user.id);
    if (!doc) {
      throw new ApiError(404, "Resume document not found.", "RESUME_DOCUMENT_NOT_FOUND");
    }

    const monthlyUsage = await docModel.countMonthlyImproveEvents(req.user.id);
    quota.assertResumeImproveQuota(req.user.tier, monthlyUsage);

    const { kind, text, targetRole } = validateImprovePayload(req.body || {});
    const improved = await improveFn({ kind, text, targetRole });

    await docModel.recordUsageEvent({
      userId: req.user.id,
      feature: "resume_improve",
      provider: improved.provider,
      model: improved.model,
      inputTokens: improved.inputTokens,
      outputTokens: improved.outputTokens,
      status: "success",
      requestId: req.id || null,
    });

    res.status(200).json({
      success: true,
      data: {
        improvedText: improved.improvedText,
        source: improved.source,
      },
    });
  });

  const saveAsResumeHandler = catchAsync(async (req, res) => {
    const doc = await docModel.findByIdAndUser(req.params.id, req.user.id);
    if (!doc) {
      throw new ApiError(404, "Resume document not found.", "RESUME_DOCUMENT_NOT_FOUND");
    }

    const parsedText = renderResumeToPlainText(doc);
    if (!parsedText) {
      throw new ApiError(400, "Add resume details before exporting for job matching.", "EMPTY_RESUME_DOCUMENT");
    }

    const extractedData = extractSkills(parsedText);
    const safeTitle = String(doc.title || "Built Resume")
      .replace(/[\\/:*?"<>|]/g, "_")
      .trim()
      .slice(0, 200) || "Built Resume";
    const fileName = safeTitle.toLowerCase().endsWith(".txt") ? safeTitle : `${safeTitle}.txt`;

    const savedResume = await resumeModel.create({
      userId: req.user.id,
      fileName,
      storageKey: `builder:${doc.id}`,
      mimeType: "text/plain",
      sizeBytes: Buffer.byteLength(parsedText, "utf8"),
      parsedText,
      extractedData,
    });

    res.status(201).json({
      success: true,
      message: "Resume saved to Resume Library for matching and interview prep.",
      data: savedResume,
    });
  });

  return {
    listDocumentsHandler,
    getDocumentHandler,
    createDocumentHandler,
    updateDocumentHandler,
    deleteDocumentHandler,
    improveDocumentHandler,
    saveAsResumeHandler,
  };
};

module.exports = {
  createResumeBuilderHandlers,
  ...createResumeBuilderHandlers(),
};
