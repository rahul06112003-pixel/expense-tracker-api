const { body, validationResult } = require("express-validator");
const { redactPanInText } = require("../utils/panRedactor");

const ASSISTED_CONFIRM_STATUSES = [
  "allotted",
  "not_allotted",
  "pending",
  "no_record_found",
];

function validateSanitized(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) {
    return next();
  }

  const errors = result.array().map((err) => ({
    field: err.path || err.param || "unknown",
    message: redactPanInText(String(err.msg || "Invalid input")),
  }));

  return res.status(400).json({
    success: false,
    message: "Validation failed",
    errors,
  });
}

const checkAllotmentValidator = [
  body("ipoId")
    .exists({ values: "null" })
    .withMessage("ipoId is required")
    .bail()
    .isString()
    .withMessage("ipoId must be a string")
    .bail()
    .trim()
    .isLength({ min: 1, max: 200 })
    .withMessage("ipoId must be between 1 and 200 characters")
    .bail()
    .custom((value) => {
      if (value.includes("..") || value.includes("/") || value.includes("\\")) {
        throw new Error("Invalid IPO id");
      }
      return true;
    }),

  body("investorProfileIds")
    .isArray({ min: 1, max: 10 })
    .withMessage("investorProfileIds must be an array of 1 to 10 profile IDs"),

  body("investorProfileIds.*")
    .isString()
    .withMessage("Each investorProfileId must be a valid ObjectId")
    .bail()
    .trim()
    .isMongoId()
    .withMessage("Each investorProfileId must be a valid ObjectId"),

  body("consentToDisclosePan")
    .custom((value) => value === true)
    .withMessage(
      "Explicit confirmation (consentToDisclosePan: true) is required before checking allotment."
    ),
];

const confirmAssistedValidator = [
  body("ipoId")
    .exists({ values: "null" })
    .withMessage("ipoId is required")
    .bail()
    .isString()
    .withMessage("ipoId must be a string")
    .bail()
    .trim()
    .isLength({ min: 1, max: 200 })
    .withMessage("ipoId must be between 1 and 200 characters")
    .bail()
    .custom((value) => {
      if (value.includes("..") || value.includes("/") || value.includes("\\")) {
        throw new Error("Invalid IPO id");
      }
      return true;
    }),

  body("investorProfileId")
    .exists({ values: "null" })
    .withMessage("investorProfileId is required")
    .bail()
    .isString()
    .withMessage("investorProfileId must be a valid ObjectId")
    .bail()
    .trim()
    .isMongoId()
    .withMessage("investorProfileId must be a valid ObjectId"),

  body("status")
    .exists({ values: "null" })
    .withMessage("status is required")
    .bail()
    .isString()
    .withMessage("status must be a string")
    .bail()
    .trim()
    .toLowerCase()
    .isIn(ASSISTED_CONFIRM_STATUSES)
    .withMessage(
      `status must be one of: ${ASSISTED_CONFIRM_STATUSES.join(", ")}`
    ),

  body("allottedShares")
    .optional({ values: "null" })
    .if(body("allottedShares").exists({ values: "null" }))
    .isInt({ min: 0, max: 10000000 })
    .withMessage("allottedShares must be a non-negative integer"),
];

module.exports = {
  ASSISTED_CONFIRM_STATUSES,
  validateSanitized,
  checkAllotmentValidator,
  confirmAssistedValidator,
};
