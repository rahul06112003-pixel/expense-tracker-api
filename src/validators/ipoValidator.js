const { query, param } = require("express-validator");

const listIposValidator = [
  query("status")
    .optional({ values: "falsy" })
    .trim()
    .toLowerCase()
    .isIn(["upcoming", "open", "closed", "listed"])
    .withMessage("status must be one of: upcoming, open, closed, listed"),

  query("issue_type")
    .optional({ values: "falsy" })
    .trim()
    .toLowerCase()
    .isIn(["regular", "sme"])
    .withMessage("issue_type must be one of: regular, sme"),

  query("page_number")
    .optional({ values: "falsy" })
    .isInt({ min: 1, max: 1000 })
    .withMessage("page_number must be a positive integer")
    .toInt(),

  query("records")
    .optional({ values: "falsy" })
    .isInt({ min: 1, max: 30 })
    .withMessage("records must be an integer between 1 and 30")
    .toInt(),
];

const ipoDetailsValidator = [
  param("id")
    .trim()
    .notEmpty()
    .withMessage("IPO id is required")
    .isLength({ min: 1, max: 150 })
    .withMessage("IPO id must be between 1 and 150 characters")
    .custom((value) => {
      if (value.includes("..") || value.includes("/") || value.includes("\\")) {
        throw new Error("Invalid IPO id");
      }
      return true;
    }),
];

module.exports = {
  listIposValidator,
  ipoDetailsValidator,
};
