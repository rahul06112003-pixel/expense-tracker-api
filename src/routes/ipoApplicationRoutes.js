const express = require("express");
const rateLimit = require("express-rate-limit");
const auth = require("../middleware/authMiddleware");
const allowFields = require("../middleware/allowField");
const {
  validateSanitized,
  createIpoApplicationValidator,
  updateIpoApplicationValidator,
  applicationIdParamValidator,
} = require("../validators/ipoApplicationValidator");
const {
  createIpoApplication,
  getIpoApplications,
  updateIpoApplication,
  deleteIpoApplication,
} = require("../controller/ipoApplicationController");

const ipoApplicationRouter = express.Router();

const appLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many IPO application requests. Please try again later.",
  },
});

const ALLOWED_CREATE_FIELDS = [
  "ipoId",
  "investorProfileId",
  "category",
  "lotsApplied",
  "bidPrice",
  "applicationNumber",
];

const ALLOWED_UPDATE_FIELDS = [
  "category",
  "lotsApplied",
  "bidPrice",
  "applicationNumber",
  "applicationStatus",
  "allottedShares",
];

ipoApplicationRouter.use(auth);
ipoApplicationRouter.use(appLimiter);

/**
 * @swagger
 * /api/ipo-applications:
 *   post:
 *     summary: Record an IPO application
 *     tags:
 *       - IPO Applications
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [ipoId, investorProfileId, category, lotsApplied, bidPrice]
 *             properties:
 *               ipoId:
 *                 type: string
 *               investorProfileId:
 *                 type: string
 *               category:
 *                 type: string
 *                 enum: [retail, shni, bhni, employee, shareholder]
 *               lotsApplied:
 *                 type: integer
 *               bidPrice:
 *                 type: number
 *               applicationNumber:
 *                 type: string
 *     responses:
 *       201:
 *         description: Application recorded.
 *       400:
 *         description: Validation error.
 *       401:
 *         description: Unauthorized.
 *       404:
 *         description: Investor profile or IPO not found.
 *       409:
 *         description: Duplicate application.
 *       422:
 *         description: Business rule violation.
 */
ipoApplicationRouter.post(
  "/",
  createIpoApplicationValidator,
  validateSanitized,
  allowFields(ALLOWED_CREATE_FIELDS),
  createIpoApplication
);

/**
 * @swagger
 * /api/ipo-applications:
 *   get:
 *     summary: List user's IPO applications
 *     tags:
 *       - IPO Applications
 *     responses:
 *       200:
 *         description: Array of application records.
 *       401:
 *         description: Unauthorized.
 */
ipoApplicationRouter.get("/", getIpoApplications);

/**
 * @swagger
 * /api/ipo-applications/{id}:
 *   patch:
 *     summary: Update an IPO application
 *     tags:
 *       - IPO Applications
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Updated application.
 *       400:
 *         description: Validation error.
 *       401:
 *         description: Unauthorized.
 *       404:
 *         description: Not found.
 */
ipoApplicationRouter.patch(
  "/:id",
  updateIpoApplicationValidator,
  validateSanitized,
  allowFields(ALLOWED_UPDATE_FIELDS),
  updateIpoApplication
);

/**
 * @swagger
 * /api/ipo-applications/{id}:
 *   delete:
 *     summary: Delete an IPO application
 *     tags:
 *       - IPO Applications
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Deleted.
 *       401:
 *         description: Unauthorized.
 *       404:
 *         description: Not found.
 */
ipoApplicationRouter.delete(
  "/:id",
  applicationIdParamValidator,
  validateSanitized,
  deleteIpoApplication
);

module.exports = ipoApplicationRouter;

