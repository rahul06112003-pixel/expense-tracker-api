const express = require("express");
const rateLimit = require("express-rate-limit");
const auth = require("../middleware/authMiddleware");
const validate = require("../middleware/validationMiddleware");
const { askAiValidator } = require("../validators/aiValidator");
const { askFinanceAssistant } = require("../controller/aiController");

const aiRouter = express.Router();

const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many AI requests. Please try again later.",
  },
});

aiRouter.use(auth);

aiRouter.post("/chat", aiLimiter, askAiValidator, validate, askFinanceAssistant);

module.exports = aiRouter;
