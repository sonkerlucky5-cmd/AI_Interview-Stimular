const Resume = require("../models/Resume");
const ResumeDocument = require("../models/ResumeDocument");
const { extractSkillsAndEntities } = require("../services/resumeService");
const { calculateResumeMatch } = require("../services/matchingService");
const {
  assertResumeBuilderQuota,
  assertResumeImproveQuota,
  assertResumeImportQuota,
  createUserQuotaLockRunner,
} = require("../services/quotaService");
const {
  DEFAULT_TEMPLATE,
  validateAndSanitizeDocumentPayload,
  renderResumeToPlainText,
  validateImprovePayload,
  validateKeywordCheckPayload,
  improveResumeText,
  importResumeFromParsedText,
} = require("../services/resumeBuilderService");
const ApiError = require("../utils/ApiError");
const catchAsync = require("../utils/catchAsync");

const createResumeBuilderHandlers = ({
  docModel = ResumeDocument,
  resumeModel = Resume,
  extractSkills = extractSkillsAndEntities,
  calculateMatch = calculateResumeMatch,
  improveFn = improveResumeText,
  importFn = importResumeFromParsedText,
  quota = { assertResumeBuilderQuota, assertResumeImproveQuota, assertResumeImportQuota },
  withTransactionFn = null,
} = {}) => {
  const runWithUserLock = createUserQuotaLockRunner({
    withTransactionFn,
    useRealDbDefault: docModel === ResumeDocument,
  });

  const checkBuilderCreateAndImportQuotas = async (userId, tier, client) => {
    const currentCount = await docModel.countByUser(userId, client);
    quota.assertResumeBuilderQuota(tier, currentCount);

    const monthlyImports =
      typeof docModel.countMonthlyImportEvents === "function"
        ? await docModel.countMonthlyImportEvents(userId, client)
        : 0;
    if (typeof quota.assertResumeImportQuota === "function") {
      quota.assertResumeImportQuota(tier, monthlyImports);
    }
  };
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
    const payload = validateAndSanitizeDocumentPayload(req.body || {});
    const created = await runWithUserLock(req.user.id, async (client) => {
      await checkBuilderCreateAndImportQuotas(req.user.id, req.user.tier, client);
      return docModel.create(
        {
          userId: req.user.id,
          ...payload,
        },
        client
      );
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

  const importFromUploadedResumeHandler = catchAsync(async (req, res) => {
    if (!ResumeDocument.isValidUuid(req.params.resumeId)) {
      throw new ApiError(404, "Uploaded resume not found.", "RESUME_NOT_FOUND");
    }

    // Fast unlocked pre-check avoids calling Gemini when user is already over quota
    await checkBuilderCreateAndImportQuotas(req.user.id, req.user.tier);

    const uploadedResume = await resumeModel.findByIdAndUser(req.params.resumeId, req.user.id);
    if (!uploadedResume) {
      throw new ApiError(404, "Uploaded resume not found.", "RESUME_NOT_FOUND");
    }

    const parsedText = String(uploadedResume.parsed_text || "").trim();
    if (!parsedText) {
      throw new ApiError(400, "Uploaded resume does not contain parsed text to import.", "EMPTY_UPLOADED_RESUME");
    }

    const existingSkills = Array.isArray(uploadedResume.extracted_data?.skills)
      ? uploadedResume.extracted_data.skills
      : extractSkills(parsedText).skills;

    // Gemini / deterministic parsing runs outside any DB transaction or lock
    const imported = await importFn({
      parsedText,
      fallbackSkills: existingSkills,
    });

    const baseName = String(uploadedResume.file_name || "Imported Resume")
      .replace(/\.(pdf|docx?|txt)$/i, "")
      .replace(/[_]+/g, " ")
      .trim();
    const title = (baseName || "Imported Resume").slice(0, 160);

    // Serialized locked transaction: count + quota check + doc insert + usage event insert only
    const created = await runWithUserLock(req.user.id, async (client) => {
      await checkBuilderCreateAndImportQuotas(req.user.id, req.user.tier, client);

      const doc = await docModel.create(
        {
          userId: req.user.id,
          title,
          template: DEFAULT_TEMPLATE,
          data: imported.data,
        },
        client
      );

      if (typeof docModel.recordUsageEvent === "function") {
        await docModel.recordUsageEvent(
          {
            userId: req.user.id,
            feature: "resume_import",
            provider: imported.provider,
            model: imported.model,
            inputTokens: imported.inputTokens,
            outputTokens: imported.outputTokens,
            status: "success",
            requestId: req.id || null,
          },
          client
        );
      }

      return doc;
    });

    res.status(201).json({
      success: true,
      message: "Please review everything, imported data may be incomplete.",
      data: created,
      meta: {
        importSource: imported.source,
        reviewNotice: "Please review everything, imported data may be incomplete.",
      },
    });
  });

  const keywordCheckHandler = catchAsync(async (req, res) => {
    const doc = await docModel.findByIdAndUser(req.params.id, req.user.id);
    if (!doc) {
      throw new ApiError(404, "Resume document not found.", "RESUME_DOCUMENT_NOT_FOUND");
    }

    const { jobDescription, data } = validateKeywordCheckPayload(req.body || {});
    const targetData = data || doc.data;
    const plainText = renderResumeToPlainText({ ...doc, data: targetData });
    const extracted = extractSkills(plainText);
    const match = calculateMatch(plainText, extracted.skills, {
      title: "",
      description: jobDescription,
      requirements: [],
    });

    res.status(200).json({
      success: true,
      data: {
        score: match.score,
        scoringStatus: match.scoringStatus,
        message: match.message || null,
        summary: match.summary,
        matchedKeywords: match.matchedSkills,
        missingKeywords: match.missingSkills,
        suggestions: match.suggestions,
        scoringVersion: match.scoringVersion,
        disclaimer: match.disclaimer || null,
      },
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
    importFromUploadedResumeHandler,
    keywordCheckHandler,
  };
};

module.exports = {
  createResumeBuilderHandlers,
  ...createResumeBuilderHandlers(),
};
