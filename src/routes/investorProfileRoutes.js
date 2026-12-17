const express = require("express");
const rateLimit = require("express-rate-limit");
const auth = require("../middleware/authMiddleware");
const allowFields = require("../middleware/allowField");
const {
  validateSanitized,
  createInvestorProfileValidator,
  updateInvestorProfileValidator,
  profileIdParamValidator,
} = require("../validators/investorProfileValidator");
const {
  createInvestorProfile,
  getInvestorProfiles,
  updateInvestorProfile,
  deleteInvestorProfile,
} = require("../controller/investorProfileController");

const investorProfileRouter = express.Router();

const profileLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many investor profile requests. Please try again later.",
  },
});

const ALLOWED_CREATE_FIELDS = [
  "displayName",
  "relationship",
  "pan",
  "consentAccepted",
  "consentHolderConfirmed",
  "consentVersion",
];

const ALLOWED_UPDATE_FIELDS = [
  "displayName",
  "relationship",
  "pan",
  "consentAccepted",
  "consentHolderConfirmed",
  "consentVersion",
];

investorProfileRouter.use(auth);
investorProfileRouter.use(profileLimiter);

/**
 * @swagger
 * /api/investor-profiles:
 *   post:
 *     summary: Create an investor PAN profile
 *     description: Creates an encrypted investor profile for the authenticated user after explicit PAN-holder consent. Returns masked PAN only.
 *     tags:
 *       - Investor Profiles
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - displayName
 *               - relationship
 *               - pan
 *               - consentAccepted
 *             properties:
 *               displayName:
 *                 type: string
 *               relationship:
 *                 type: string
 *                 enum: [self, spouse, parent, child, sibling, friend, other]
 *               pan:
 *                 type: string
 *               consentAccepted:
 *                 type: boolean
 *               consentHolderConfirmed:
 *                 type: boolean
 *               consentVersion:
 *                 type: string
 *     responses:
 *       201:
 *         description: Investor profile created (masked PAN returned).
 *       400:
 *         description: Sanitized validation failure.
 *       401:
 *         description: Unauthorized.
 *       409:
 *         description: Duplicate PAN for this user.
 */
investorProfileRouter.post(
  "/",
  createInvestorProfileValidator,
  validateSanitized,
  allowFields(ALLOWED_CREATE_FIELDS),
  createInvestorProfile
);

/**
 * @swagger
 * /api/investor-profiles:
 *   get:
 *     summary: List authenticated user's investor profiles
 *     description: Returns all investor profiles owned by the authenticated user with masked PAN values only.
 *     tags:
 *       - Investor Profiles
 *     responses:
 *       200:
 *         description: List of masked investor profiles.
 *       401:
 *         description: Unauthorized.
 */
investorProfileRouter.get("/", getInvestorProfiles);

/**
 * @swagger
 * /api/investor-profiles/{id}:
 *   patch:
 *     summary: Update an investor profile
 *     description: Updates display name, relationship, or re-encrypts PAN (requires fresh consentAccepted=true).
 *     tags:
 *       - Investor Profiles
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Updated profile with masked PAN.
 *       400:
 *         description: Validation error.
 *       401:
 *         description: Unauthorized.
 *       404:
 *         description: Investor profile not found.
 *       409:
 *         description: Duplicate PAN for this user.
 */
investorProfileRouter.patch(
  "/:id",
  updateInvestorProfileValidator,
  validateSanitized,
  allowFields(ALLOWED_UPDATE_FIELDS),
  updateInvestorProfile
);

/**
 * @swagger
 * /api/investor-profiles/{id}:
 *   delete:
 *     summary: Delete an investor profile
 *     description: Hard-deletes the investor profile and encrypted PAN fields owned by the authenticated user.
 *     tags:
 *       - Investor Profiles
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Profile deleted.
 *       401:
 *         description: Unauthorized.
 *       404:
 *         description: Investor profile not found.
 */
investorProfileRouter.delete(
  "/:id",
  profileIdParamValidator,
  validateSanitized,
  deleteInvestorProfile
);

module.exports = investorProfileRouter;
