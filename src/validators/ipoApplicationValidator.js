const { body, param, validationResult } = require("express-validator");
const {
  APPLICATION_CATEGORIES,
  APPLICATION_STATUSES,
} = require("../models/ipoApplicationModel");
const { redactPanInText } = require("../utils/panRedactor");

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

const createIpoApplicationValidator = [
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

  body("category")
    .exists({ values: "null" })
    .withMessage("category is required")
    .bail()
    .isString()
    .withMessage("category must be a string")
    .bail()
    .trim()
    .toLowerCase()
    .isIn(APPLICATION_CATEGORIES)
    .withMessage(
      `category must be one of: ${APPLICATION_CATEGORIES.join(", ")}`
    ),

  body("lotsApplied")
    .exists({ values: "null" })
    .withMessage("lotsApplied is required")
    .bail()
    .isInt({ min: 1, max: 10000 })
    .withMessage("lotsApplied must be a positive integer (max 10,000)"),

  body("bidPrice")
    .exists({ values: "null" })
    .withMessage("bidPrice is required")
    .bail()
    .isFloat({ min: 0.01, max: 100000 })
    .withMessage("bidPrice must be a positive number (max 100,000)"),

  body("applicationNumber")
    .optional({ values: "falsy" })
    .isString()
    .withMessage("applicationNumber must be a string")
    .bail()
    .trim()
    .isLength({ max: 100 })
    .withMessage("applicationNumber must be at most 100 characters"),
];

const updateIpoApplicationValidator = [
  param("id")
    .isMongoId()
    .withMessage("Invalid application id"),

  body()
    .custom((value) => {
      if (
        !value ||
        typeof value !== "object" ||
        Object.keys(value).length === 0
      ) {
        throw new Error("At least one updatable field must be provided");
      }
      return true;
    }),

  body("category")
    .optional()
    .isString()
    .withMessage("category must be a string")
    .bail()
    .trim()
    .toLowerCase()
    .isIn(APPLICATION_CATEGORIES)
    .withMessage(
      `category must be one of: ${APPLICATION_CATEGORIES.join(", ")}`
    ),

  body("lotsApplied")
    .optional()
    .isInt({ min: 1, max: 10000 })
    .withMessage("lotsApplied must be a positive integer (max 10,000)"),

  body("bidPrice")
    .optional()
    .isFloat({ min: 0.01, max: 100000 })
    .withMessage("bidPrice must be a positive number (max 100,000)"),

  body("applicationNumber")
    .optional({ values: "null" })
    .if(body("applicationNumber").notEmpty())
    .isString()
    .withMessage("applicationNumber must be a string")
    .bail()
    .trim()
    .isLength({ max: 100 })
    .withMessage("applicationNumber must be at most 100 characters"),

  body("applicationStatus")
    .optional()
    .isString()
    .withMessage("applicationStatus must be a string")
    .bail()
    .trim()
    .toLowerCase()
    .isIn(APPLICATION_STATUSES)
    .withMessage(
      `applicationStatus must be one of: ${APPLICATION_STATUSES.join(", ")}`
    ),

  body("allottedShares")
    .optional({ values: "null" })
    .if(body("allottedShares").exists({ values: "null" }))
    .isInt({ min: 0 })
    .withMessage("allottedShares must be a non-negative integer"),
];

const applicationIdParamValidator = [
  param("id")
    .isMongoId()
    .withMessage("Invalid application id"),
];

module.exports = {
  validateSanitized,
  createIpoApplicationValidator,
  updateIpoApplicationValidator,
  applicationIdParamValidator,
};

