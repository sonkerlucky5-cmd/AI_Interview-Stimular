const Admin = require("../models/Admin");
const ApiError = require("../utils/ApiError");
const catchAsync = require("../utils/catchAsync");

const ALLOWED_ROLE_UPDATE_FIELDS = new Set(["role"]);

const createAdminControllers = ({ adminModel = Admin } = {}) => {
  const getOverviewHandler = catchAsync(async (_req, res) => {
    const overview = await adminModel.getOverview();
    res.status(200).json({
      success: true,
      data: overview,
    });
  });

  const listUsersHandler = catchAsync(async (req, res) => {
    const search = typeof req.query?.search === "string" ? req.query.search : "";
    const page = Number(req.query?.page) || 1;
    const limit = Number(req.query?.limit) || 20;
    const result = await adminModel.listUsers({ search, page, limit });
    res.status(200).json({
      success: true,
      data: result,
    });
  });

  const updateUserRoleHandler = catchAsync(async (req, res) => {
    const body = req.body || {};
    const unexpectedFields = Object.keys(body).filter(
      (field) => !ALLOWED_ROLE_UPDATE_FIELDS.has(field)
    );
    if (unexpectedFields.length > 0) {
      throw new ApiError(
        400,
        `Unexpected fields in role update request: ${unexpectedFields.join(", ")}`,
        "UNEXPECTED_FIELDS"
      );
    }

    const updated = await adminModel.updateUserRole({
      targetUserId: req.params.id,
      nextRole: body.role,
      actingAdminId: req.user.id,
    });

    res.status(200).json({
      success: true,
      message: "User role updated successfully.",
      data: updated,
    });
  });

  return {
    getOverviewHandler,
    listUsersHandler,
    updateUserRoleHandler,
  };
};

const { getOverviewHandler, listUsersHandler, updateUserRoleHandler } = createAdminControllers();

module.exports = {
  createAdminControllers,
  getOverviewHandler,
  listUsersHandler,
  updateUserRoleHandler,
};
