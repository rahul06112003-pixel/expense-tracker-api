const { body } = require("express-validator");

const askAiValidator = [
  body("prompt")
    .exists({ values: "null" })
    .withMessage("Prompt is required")
    .bail()
    .isString()
    .withMessage("Prompt must be a string")
    .bail()
    .trim()
    .isLength({ min: 1, max: 1000 })
    .withMessage("Prompt must be between 1 and 1000 characters"),

  body("startDate")
    .optional({ values: "falsy" })
    .isISO8601()
    .withMessage("Invalid startDate"),

  body("endDate")
    .optional({ values: "falsy" })
    .isISO8601()
    .withMessage("Invalid endDate")
    .bail()
    .custom((value, { req }) => {
      if (value && req.body.startDate) {
        const start = new Date(req.body.startDate);
        const end = new Date(value);
        if (
          !Number.isNaN(start.getTime()) &&
          !Number.isNaN(end.getTime()) &&
          start > end
        ) {
          throw new Error("startDate cannot be after endDate");
        }
      }
      return true;
    }),

  body("history")
    .optional()
    .isArray({ max: 6 })
    .withMessage("History must be an array with at most 6 messages"),

  body("history.*")
    .isObject()
    .withMessage("Each history item must be an object"),

  body("history.*.role")
    .isIn(["user", "model"])
    .withMessage("History message role must be 'user' or 'model'"),

  body("history.*.text")
    .exists({ values: "null" })
    .withMessage("History message text is required")
    .bail()
    .isString()
    .withMessage("History message text must be a string")
    .bail()
    .trim()
    .isLength({ min: 1, max: 2000 })
    .withMessage("History message text must be between 1 and 2000 characters")
    .bail()
    .custom((value, { req, path }) => {
      const match = /history\[(\d+)\]\.text/.exec(path);
      const index = match ? Number(match[1]) : -1;
      const role = index >= 0 ? req.body.history?.[index]?.role : null;

      if (role === "user" && value.length > 1000) {
        throw new Error("User history message text must be at most 1000 characters");
      }
      return true;
    }),
];

module.exports = {
  askAiValidator,
};
