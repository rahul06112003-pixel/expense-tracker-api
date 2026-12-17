const express = require("express");
const validate = require("../middleware/validationMiddleware");
const {
  listIposValidator,
  ipoDetailsValidator,
} = require("../validators/ipoValidator");
const {
  getIPOListings,
  getIPODetails,
} = require("../controller/ipoController");

const ipoRouter = express.Router();

/**
 * @swagger
 * /api/ipos:
 *   get:
 *     summary: Get IPO market listings
 *     description: Fetches read-only IPO market listings from Upstox (with Xflot fallback) grouped by status or filtered with pagination.
 *     tags:
 *       - IPO
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [upcoming, open, closed, listed]
 *         description: Filter IPOs by lifecycle status
 *       - in: query
 *         name: issue_type
 *         schema:
 *           type: string
 *           enum: [regular, sme]
 *         description: Filter by Mainboard (regular) or SME
 *       - in: query
 *         name: page_number
 *         schema:
 *           type: integer
 *           minimum: 1
 *         description: Page number when querying a specific status
 *       - in: query
 *         name: records
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 30
 *         description: Records per page (max 30)
 *     responses:
 *       200:
 *         description: IPO listings retrieved successfully.
 *       400:
 *         description: Invalid query parameters.
 *       429:
 *         description: Upstream rate limit exceeded.
 *       502:
 *         description: Upstream provider error.
 */
ipoRouter.get("/", listIposValidator, validate, getIPOListings);

/**
 * @swagger
 * /api/ipos/{id}:
 *   get:
 *     summary: Get IPO details by ID
 *     description: Fetches comprehensive read-only IPO metadata (price band, lot size, timeline, registrar, subscription, prospectus URLs) from Upstox.
 *     tags:
 *       - IPO
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Unique Upstox IPO slug identifier (e.g., crystal-crop-protection-limited-ipo)
 *     responses:
 *       200:
 *         description: IPO details retrieved successfully.
 *       400:
 *         description: Invalid IPO id.
 *       404:
 *         description: IPO not found.
 *       502:
 *         description: Upstream provider error.
 */
ipoRouter.get("/:id", ipoDetailsValidator, validate, getIPODetails);

module.exports = ipoRouter;
