const { body, param, validationResult } = require("express-validator");
const mongoose = require("mongoose");
const { RELATIONSHIPS } = require("../models/investorProfileModel");
const { PAN_REGEX } = require("../utils/panCrypto");
const { redactPanInText } = require("../utils/panRedactor");

/**
 * Strips raw rejected input values (`value`) and redacts any PAN patterns
 * before sending validation errors back to the client.
 */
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

const createInvestorProfileValidator = [
  body("displayName")
    .exists({ values: "null" })
    .withMessage("displayName is required")
    .bail()
    .isString()
    .withMessage("displayName must be a string")
    .bail()
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage("displayName must be between 2 and 50 characters"),

  body("relationship")
    .exists({ values: "null" })
    .withMessage("relationship is required")
    .bail()
    .isString()
    .withMessage("relationship must be a string")
    .bail()
    .trim()
    .toLowerCase()
    .isIn(RELATIONSHIPS)
    .withMessage(`relationship must be one of: ${RELATIONSHIPS.join(", ")}`),

  body("pan")
    .exists({ values: "null" })
    .withMessage("pan is required")
    .bail()
    .isString()
    .withMessage("pan must be a string")
    .bail()
    .trim()
    .toUpperCase()
    .matches(PAN_REGEX)
    .withMessage("pan must match valid 10-character PAN format (e.g. AAAAA9999A)"),

  body("consentAccepted")
    .custom((value) => value === true)
    .withMessage("Explicit PAN-holder consent (consentAccepted: true) is required"),

  body("consentHolderConfirmed")
    .optional()
    .custom((value) => value === true)
    .withMessage("consentHolderConfirmed must be true when provided"),

  body("consentVersion")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .isLength({ min: 1, max: 20 })
    .withMessage("consentVersion must be between 1 and 20 characters"),
];

const updateInvestorProfileValidator = [
  param("id")
    .custom((value) => mongoose.Types.ObjectId.isValid(value))
    .withMessage("Invalid investor profile id"),

  body()
    .custom((value) => {
      if (!value || typeof value !== "object" || Object.keys(value).length === 0) {
        throw new Error("At least one updatable field must be provided");
      }
      return true;
    }),

  body("displayName")
    .optional()
    .isString()
    .withMessage("displayName must be a string")
    .bail()
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage("displayName must be between 2 and 50 characters"),

  body("relationship")
    .optional()
    .isString()
    .withMessage("relationship must be a string")
    .bail()
    .trim()
    .toLowerCase()
    .isIn(RELATIONSHIPS)
    .withMessage(`relationship must be one of: ${RELATIONSHIPS.join(", ")}`),

  body("pan")
    .optional()
    .isString()
    .withMessage("pan must be a string")
    .bail()
    .trim()
    .toUpperCase()
    .matches(PAN_REGEX)
    .withMessage("pan must match valid 10-character PAN format (e.g. AAAAA9999A)")
    .bail()
    .custom((_, { req }) => {
      if (req.body.consentAccepted !== true) {
        throw new Error(
          "Explicit PAN-holder consent (consentAccepted: true) is required when updating PAN"
        );
      }
      return true;
    }),

  body("consentAccepted")
    .optional()
    .custom((value) => value === true)
    .withMessage("consentAccepted must be true when provided"),

  body("consentHolderConfirmed")
    .optional()
    .custom((value) => value === true)
    .withMessage("consentHolderConfirmed must be true when provided"),

  body("consentVersion")
    .optional({ values: "falsy" })
    .isString()
    .trim()
    .isLength({ min: 1, max: 20 })
    .withMessage("consentVersion must be between 1 and 20 characters"),
];

const profileIdParamValidator = [
  param("id")
    .custom((value) => mongoose.Types.ObjectId.isValid(value))
    .withMessage("Invalid investor profile id"),
];

module.exports = {
  validateSanitized,
  createInvestorProfileValidator,
  updateInvestorProfileValidator,
  profileIdParamValidator,
};
