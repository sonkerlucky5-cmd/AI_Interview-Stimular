const catchAsync = require("../utils/catchAsync");
const ApiError = require("../utils/ApiError");
const { createDsaService } = require("../services/dsaService");

const dsaService = createDsaService();
const SUBMISSION_FIELDS = new Set(["problemId", "language", "code"]);

const getProblemsHandler = catchAsync(async (_req, res) => {
  const problems = await dsaService.listProblems();
  res.status(200).json({ success: true, data: problems });
});

const createGetProgressHandler = (getProgress = (userId) => dsaService.getUserProgress(userId)) =>
  catchAsync(async (req, res) => {
    const progress = await getProgress(req.user.id);
    res.status(200).json({ success: true, data: progress });
  });

const createGetProblemSubmissionsHandler = (
  getSubmissions = (input) => dsaService.getProblemSubmissions(input)
) =>
  catchAsync(async (req, res) => {
    const submissions = await getSubmissions({
      userId: req.user.id,
      problemId: req.params.id,
    });
    res.status(200).json({ success: true, data: submissions });
  });

const createSubmitCodeHandler = (submit = (input) => dsaService.submit(input)) => catchAsync(async (req, res) => {
  const body = req.body || {};
  const unexpectedFields = Object.keys(body).filter((field) => !SUBMISSION_FIELDS.has(field));
  if (unexpectedFields.length > 0) {
    throw new ApiError(400, "Unexpected submission fields.", "UNEXPECTED_SUBMISSION_FIELD");
  }

  const result = await submit({
    problemId: body.problemId,
    language: body.language,
    code: body.code,
    userId: req.user.id,
  });
  res.status(200).json({ success: true, message: "Submission evaluated.", data: result });
});

const getProgressHandler = createGetProgressHandler();
const getProblemSubmissionsHandler = createGetProblemSubmissionsHandler();
const submitCodeHandler = createSubmitCodeHandler();

module.exports = {
  getProblemsHandler,
  getProgressHandler,
  getProblemSubmissionsHandler,
  submitCodeHandler,
  createGetProgressHandler,
  createGetProblemSubmissionsHandler,
  createSubmitCodeHandler,
};
