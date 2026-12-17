const mongoose = require("mongoose");
const IpoApplication = require("../models/ipoApplicationModel");
const InvestorProfile = require("../models/investorProfileModel");
// Use the module object (not destructured const) so test-time stubs
// on upstoxIpoService.fetchUpstoxIPODetails are picked up at call-time.
const upstoxIpoService = require("../services/upstoxIpoService");
const ipoController = require("./ipoController");
const { sanitizeErrorMessage } = require("../utils/panRedactor");

/**
 * Shape returned to the client.
 * Never includes PAN, encryption keys or other sensitive fields.
 */
function toApplicationDTO(doc) {
  const populatedProfile = doc.investorProfile;
  const investorProfile = populatedProfile
    ? {
        _id: populatedProfile._id ?? populatedProfile,
        displayName: populatedProfile.displayName ?? null,
        relationship: populatedProfile.relationship ?? null,
        maskedPan: populatedProfile.maskedPan ?? null,
      }
    : null;

  return {
    _id: doc._id,
    investorProfile,
    ipoId: doc.ipoId,
    ipoName: doc.ipoName,
    ipoSymbol: doc.ipoSymbol ?? null,
    issueType: doc.issueType,
    category: doc.category,
    lotsApplied: doc.lotsApplied,
    sharesApplied: doc.sharesApplied,
    officialLotSize: doc.officialLotSize,
    bidPrice: doc.bidPrice,
    amountBlocked: doc.amountBlocked,
    applicationNumber: doc.applicationNumber ?? null,
    applicationStatus: doc.applicationStatus,
    allottedShares: doc.allottedShares ?? null,
    statusSource: doc.statusSource,
    upiMandateStatus: doc.upiMandateStatus || "not_applicable",
    allotmentResult: doc.allotmentResult || "pending",
    allotmentCheckedAt: doc.allotmentCheckedAt || null,
    lastUpdatedAt: doc.lastUpdatedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Fetch and normalize IPO from Upstox via the module-level reference
 * so that test stubs applied to upstoxIpoService take effect.
 */
async function resolveIpoDetails(ipoId) {
  const result = await upstoxIpoService.fetchUpstoxIPODetails(ipoId);
  return ipoController.normalizeUpstoxIPO(result.item);
}

/**
 * Validates bidPrice against the authoritative IPO price band when published.
 * Returns an error message string if invalid, or null if valid.
 */
function validateBidPriceAgainstBand(bidPrice, normalizedIpo) {
  const minPrice = normalizedIpo.minimum_price;
  const maxPrice = normalizedIpo.maximum_price;
  const hasMin = Number.isFinite(minPrice) && minPrice > 0;
  const hasMax = Number.isFinite(maxPrice) && maxPrice > 0;

  if (hasMin && hasMax && (bidPrice < minPrice || bidPrice > maxPrice)) {
    return `Bid price ₹${bidPrice} is outside the IPO price band (₹${minPrice} – ₹${maxPrice}).`;
  }
  if (hasMin && !hasMax && bidPrice < minPrice) {
    return `Bid price ₹${bidPrice} is below the minimum IPO price (₹${minPrice}).`;
  }
  if (!hasMin && hasMax && bidPrice > maxPrice) {
    return `Bid price ₹${bidPrice} exceeds the maximum IPO price (₹${maxPrice}).`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// POST /api/ipo-applications
// ---------------------------------------------------------------------------
async function createIpoApplication(req, res) {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const userId = req.user._id;
    const {
      ipoId,
      investorProfileId,
      category,
      lotsApplied: rawLots,
      bidPrice: rawBidPrice,
      applicationNumber,
    } = req.body;

    const lotsApplied = Number(rawLots);
    const bidPrice = Number(rawBidPrice);

    // 1. Verify investor profile belongs to this user
    const profile = await InvestorProfile.findOne({
      _id: new mongoose.Types.ObjectId(investorProfileId),
      user: userId,
    }).lean();

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Investor profile not found or does not belong to you.",
      });
    }

    // 2. Fetch authoritative IPO data — do not trust client-supplied name/lot size
    let normalizedIpo;
    try {
      normalizedIpo = await resolveIpoDetails(ipoId);
    } catch (ipoErr) {
      const statusCode = ipoErr.statusCode === 404 ? 404 : 422;
      return res.status(statusCode).json({
        success: false,
        message:
          ipoErr.statusCode === 404
            ? "IPO not found. Please verify the IPO id."
            : "Could not retrieve authoritative IPO details. Please try again.",
      });
    }

    // 3. Validate lot size is known
    const officialLotSize = normalizedIpo.lotSize;
    if (!officialLotSize || officialLotSize < 1) {
      return res.status(422).json({
        success: false,
        message:
          "IPO lot size is not yet published. Cannot record application without an official lot size.",
      });
    }

    // 4. Validate bid price against price band where possible
    const priceBandError = validateBidPriceAgainstBand(bidPrice, normalizedIpo);
    if (priceBandError) {
      return res.status(422).json({
        success: false,
        message: priceBandError,
      });
    }

    // 5. Calculate shares and estimated amount on the backend
    const sharesApplied = lotsApplied * officialLotSize;
    const amountBlocked = parseFloat((sharesApplied * bidPrice).toFixed(2));
    if (!Number.isFinite(sharesApplied) || !Number.isFinite(amountBlocked)) {
      return res.status(400).json({
        success: false,
        message: "Invalid lot quantity or bid price calculation.",
      });
    }

    // 6. Check for duplicate (same user + profile + ipoId)
    const duplicate = await IpoApplication.findOne({
      user: userId,
      investorProfile: new mongoose.Types.ObjectId(investorProfileId),
      ipoId,
    })
      .select("_id")
      .lean();

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message:
          "An application for this IPO already exists for this investor profile. Use PATCH to update it.",
      });
    }

    // 7. Create record
    const application = await IpoApplication.create({
      user: userId,
      investorProfile: new mongoose.Types.ObjectId(investorProfileId),
      ipoId,
      ipoName: normalizedIpo.name || ipoId,
      ipoSymbol: normalizedIpo.symbol || null,
      issueType: normalizedIpo.is_sme ? "sme" : "regular",
      category,
      lotsApplied,
      sharesApplied,
      officialLotSize,
      bidPrice,
      amountBlocked,
      applicationNumber: applicationNumber || null,
      applicationStatus: "applied",
      allottedShares: null,
      statusSource: "manual_user",
      lastUpdatedAt: new Date(),
    });

    // 8. Re-fetch with populated investor profile for the DTO
    const populated = await IpoApplication.findOne({
      _id: application._id,
      user: userId,
    })
      .populate("investorProfile", "displayName relationship maskedPan")
      .lean();

    return res.status(201).json({
      success: true,
      message: "IPO application recorded successfully.",
      application: toApplicationDTO(populated),
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "An application for this IPO already exists for this investor profile.",
      });
    }

    console.error(
      "Create IPO application error:",
      sanitizeErrorMessage(error, "Unexpected error")
    );
    return res.status(500).json({
      success: false,
      message: "Failed to record IPO application.",
    });
  }
}

// ---------------------------------------------------------------------------
// GET /api/ipo-applications
// ---------------------------------------------------------------------------
async function getIpoApplications(req, res) {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const applications = await IpoApplication.find({ user: req.user._id })
      .populate("investorProfile", "displayName relationship maskedPan")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      applications: applications.map(toApplicationDTO),
    });
  } catch (error) {
    console.error(
      "Get IPO applications error:",
      sanitizeErrorMessage(error, "Unexpected error")
    );
    return res.status(500).json({
      success: false,
      message: "Failed to fetch IPO applications.",
    });
  }
}

// ---------------------------------------------------------------------------
// PATCH /api/ipo-applications/:id
// ---------------------------------------------------------------------------
async function updateIpoApplication(req, res) {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const userId = req.user._id;

    const application = await IpoApplication.findOne({
      _id: req.params.id,
      user: userId,
    });

    if (!application) {
      return res.status(404).json({
        success: false,
        message: "IPO application not found.",
      });
    }

    const {
      category,
      lotsApplied: rawLots,
      bidPrice: rawBidPrice,
      applicationNumber,
      applicationStatus,
      allottedShares: rawAllotted,
    } = req.body;

    const nextLots =
      rawLots !== undefined ? Number(rawLots) : application.lotsApplied;
    const nextBidPrice =
      rawBidPrice !== undefined ? Number(rawBidPrice) : application.bidPrice;

    if (
      rawLots !== undefined &&
      (!Number.isInteger(nextLots) || nextLots < 1)
    ) {
      return res.status(400).json({
        success: false,
        message: "lotsApplied must be a positive integer.",
      });
    }

    if (
      rawBidPrice !== undefined &&
      (!Number.isFinite(nextBidPrice) || nextBidPrice <= 0)
    ) {
      return res.status(400).json({
        success: false,
        message: "bidPrice must be a positive finite number.",
      });
    }

    const updatingLots =
      rawLots !== undefined && nextLots !== application.lotsApplied;
    const updatingBid =
      rawBidPrice !== undefined && nextBidPrice !== application.bidPrice;

    // Validate updated bidPrice against authoritative IPO price band
    if (rawBidPrice !== undefined) {
      let normalizedIpo;
      try {
        normalizedIpo = await resolveIpoDetails(application.ipoId);
      } catch (ipoErr) {
        const statusCode = ipoErr.statusCode === 404 ? 404 : 422;
        return res.status(statusCode).json({
          success: false,
          message:
            ipoErr.statusCode === 404
              ? "IPO not found. Cannot validate updated bid price."
              : "Could not retrieve authoritative IPO details to validate bid price. Please try again.",
        });
      }

      const priceBandError = validateBidPriceAgainstBand(
        nextBidPrice,
        normalizedIpo
      );
      if (priceBandError) {
        return res.status(422).json({
          success: false,
          message: priceBandError,
        });
      }
    }

    const nextSharesApplied =
      updatingLots || updatingBid
        ? nextLots * application.officialLotSize
        : application.sharesApplied;
    const nextAmountBlocked =
      updatingLots || updatingBid
        ? parseFloat((nextSharesApplied * nextBidPrice).toFixed(2))
        : application.amountBlocked;

    if (
      !Number.isFinite(nextSharesApplied) ||
      nextSharesApplied < 1 ||
      !Number.isFinite(nextAmountBlocked) ||
      nextAmountBlocked < 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid lot quantity or bid price calculation.",
      });
    }

    const nextAllottedShares =
      rawAllotted !== undefined
        ? rawAllotted === null
          ? null
          : Number(rawAllotted)
        : application.allottedShares;

    if (
      nextAllottedShares !== null &&
      (!Number.isInteger(nextAllottedShares) ||
        nextAllottedShares < 0 ||
        nextAllottedShares > nextSharesApplied)
    ) {
      return res.status(422).json({
        success: false,
        message: `allottedShares (${nextAllottedShares}) cannot exceed sharesApplied (${nextSharesApplied}).`,
      });
    }

    if (category !== undefined) {
      application.category = category;
    }

    if (rawLots !== undefined) {
      application.lotsApplied = nextLots;
    }

    if (rawBidPrice !== undefined) {
      application.bidPrice = nextBidPrice;
    }

    if (updatingLots || updatingBid) {
      application.sharesApplied = nextSharesApplied;
      application.amountBlocked = nextAmountBlocked;
    }

    if (applicationNumber !== undefined) {
      application.applicationNumber = applicationNumber || null;
    }

    if (applicationStatus !== undefined) {
      application.applicationStatus = applicationStatus;
    }

    if (rawAllotted !== undefined) {
      application.allottedShares = nextAllottedShares;
    }

    if (applicationStatus !== undefined || rawAllotted !== undefined) {
      application.statusSource = "manual_user";
    }

    application.lastUpdatedAt = new Date();
    await application.save();

    const populated = await IpoApplication.findOne({
      _id: application._id,
      user: userId,
    })
      .populate("investorProfile", "displayName relationship maskedPan")
      .lean();

    return res.status(200).json({
      success: true,
      message: "IPO application updated.",
      application: toApplicationDTO(populated),
    });
  } catch (error) {
    console.error(
      "Update IPO application error:",
      sanitizeErrorMessage(error, "Unexpected error")
    );
    return res.status(500).json({
      success: false,
      message: "Failed to update IPO application.",
    });
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/ipo-applications/:id
// ---------------------------------------------------------------------------
async function deleteIpoApplication(req, res) {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const deleted = await IpoApplication.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: "IPO application not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "IPO application record deleted.",
    });
  } catch (error) {
    console.error(
      "Delete IPO application error:",
      sanitizeErrorMessage(error, "Unexpected error")
    );
    return res.status(500).json({
      success: false,
      message: "Failed to delete IPO application.",
    });
  }
}

module.exports = {
  createIpoApplication,
  getIpoApplications,
  updateIpoApplication,
  deleteIpoApplication,
  toApplicationDTO,
};

