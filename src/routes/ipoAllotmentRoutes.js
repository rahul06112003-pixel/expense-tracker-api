const express = require("express");
const rateLimit = require("express-rate-limit");
const auth = require("../middleware/authMiddleware");
const allowFields = require("../middleware/allowField");
const {
  validateSanitized,
  checkAllotmentValidator,
  confirmAssistedValidator,
} = require("../validators/ipoAllotmentValidator");
const {
  checkIpoAllotment,
  confirmAssistedAllotment,
} = require("../controller/ipoAllotmentController");

const ipoAllotmentRouter = express.Router();

const allotmentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many allotment verification requests. Please try again later.",
  },
});

ipoAllotmentRouter.use(auth);
ipoAllotmentRouter.use(allotmentLimiter);

ipoAllotmentRouter.post(
  "/check",
  allowFields(["ipoId", "investorProfileIds", "consentToDisclosePan"]),
  checkAllotmentValidator,
  validateSanitized,
  checkIpoAllotment
);

ipoAllotmentRouter.post(
  "/confirm-assisted",
  allowFields(["ipoId", "investorProfileId", "status", "allottedShares"]),
  confirmAssistedValidator,
  validateSanitized,
  confirmAssistedAllotment
);

module.exports = ipoAllotmentRouter;
