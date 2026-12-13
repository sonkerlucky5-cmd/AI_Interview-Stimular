const express = require("express");
const {
  listDocumentsHandler,
  getDocumentHandler,
  createDocumentHandler,
  updateDocumentHandler,
  deleteDocumentHandler,
  improveDocumentHandler,
  saveAsResumeHandler,
} = require("../controllers/resumeBuilderController");
const { protect } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect);

router.get("/", listDocumentsHandler);
router.post("/", createDocumentHandler);
router.get("/:id", getDocumentHandler);
router.patch("/:id", updateDocumentHandler);
router.put("/:id", updateDocumentHandler);
router.delete("/:id", deleteDocumentHandler);
router.post("/:id/improve", improveDocumentHandler);
router.post("/:id/save-as-resume", saveAsResumeHandler);

module.exports = router;
