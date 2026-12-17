const mongoose = require("mongoose");
const InvestorProfile = require("../models/investorProfileModel");
const IpoApplication = require("../models/ipoApplicationModel");
const upstoxIpoService = require("../services/upstoxIpoService");
const ipoController = require("./ipoController");
const allotmentService = require("../services/allotmentService");
const registrarService = require("../services/registrarService");
const { decryptPan } = require("../utils/panCrypto");
const { sanitizeErrorMessage } = require("../utils/panRedactor");

const STATUS_LABELS = {
  allotted: "Allotted",
  not_allotted: "Not Allotted",
  pending: "Pending",
  no_record_found: "No Record Found",
  verification_unavailable: "Verification Unavailable",
};

function formatStatusLabel(status) {
  return STATUS_LABELS[status] || "Verification Unavailable";
}

async function checkIpoAllotment(req, res) {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const userId = req.user._id;
    const { ipoId, investorProfileIds } = req.body;
    const uniqueIds = [...new Set(investorProfileIds.map(String))];

    // 1. Verify all requested investor profiles belong to the authenticated user
    const profiles = await InvestorProfile.find({
      _id: { $in: uniqueIds.map((id) => new mongoose.Types.ObjectId(id)) },
      user: userId,
    })
      .select("+panCiphertext +panIv +panAuthTag")
      .lean();

    if (profiles.length !== uniqueIds.length) {
      return res.status(404).json({
        success: false,
        message:
          "One or more selected investor profiles were not found or do not belong to you.",
      });
    }

    // 2. Fetch authoritative IPO metadata (symbol + registrar_info)
    let normalizedIpo;
    try {
      const details = await upstoxIpoService.fetchUpstoxIPODetails(ipoId);
      normalizedIpo = ipoController.normalizeUpstoxIPO(details.item);
    } catch (ipoErr) {
      const statusCode = ipoErr.statusCode === 404 ? 404 : 422;
      return res.status(statusCode).json({
        success: false,
        message:
          ipoErr.statusCode === 404
            ? "IPO not found. Please verify the selected IPO."
            : "Could not retrieve IPO details for allotment verification.",
      });
    }

    const officialRegistrar = registrarService.resolveOfficialRegistrar(
      normalizedIpo.registrar_info
    );
    const providerConfigured = allotmentService.isNseCredentialsConfigured();
    const checkedAt = new Date().toISOString();

    // 3. If NSE Member/Bank credentials are not configured, do not pretend API works
    if (!providerConfigured) {
      const results = profiles.map((profile) => ({
        investorProfileId: profile._id,
        displayName: profile.displayName,
        relationship: profile.relationship,
        maskedPan: profile.maskedPan,
        status: "verification_unavailable",
        statusLabel: formatStatusLabel("verification_unavailable"),
        statusSource: "official_api",
        allottedShares: null,
        checkedAt,
        message:
          "Official NSE EIPO Member/Bank API credentials are not configured. Use the verified official registrar portal instead.",
      }));

      return res.status(200).json({
        success: true,
        providerConfigured: false,
        requiredCredentials: allotmentService.getRequiredNseCredentialsInfo(),
        ipo: {
          id: normalizedIpo.id,
          name: normalizedIpo.name,
          symbol: normalizedIpo.symbol,
        },
        officialRegistrar,
        checkedAt,
        results,
      });
    }

    // 4. Query NSE EIPO API per investor profile (decrypt PAN inside backend only)
    const results = [];
    for (const profile of profiles) {
      let existingApp = await IpoApplication.findOne({
        user: userId,
        investorProfile: profile._id,
        ipoId,
      });

      let decryptedPan;
      try {
        decryptedPan = decryptPan({
          panCiphertext: profile.panCiphertext,
          panIv: profile.panIv,
          panAuthTag: profile.panAuthTag,
          userId,
          profileId: profile._id,
        });
      } catch {
        results.push({
          investorProfileId: profile._id,
          displayName: profile.displayName,
          relationship: profile.relationship,
          maskedPan: profile.maskedPan,
          status: "verification_unavailable",
          statusLabel: formatStatusLabel("verification_unavailable"),
          statusSource: "official_api",
          allottedShares: null,
          checkedAt,
          message: "Unable to decrypt stored PAN for verification.",
        });
        continue;
      }

      const lookup = await allotmentService.fetchNseAllotmentForPan({
        symbol: normalizedIpo.symbol || normalizedIpo.id,
        panNumber: decryptedPan,
        applicationNumber: existingApp?.applicationNumber || undefined,
      });

      // Clear local reference promptly
      decryptedPan = "";

      if (existingApp) {
        existingApp.allotmentResult = lookup.status;
        existingApp.allotmentCheckedAt = new Date(checkedAt);
        if (lookup.status !== "verification_unavailable") {
          existingApp.statusSource = "official_api";
          if (lookup.status === "allotted") {
            existingApp.applicationStatus = "allotted";
            if (lookup.allottedShares != null) {
              existingApp.allottedShares = Math.min(
                lookup.allottedShares,
                existingApp.sharesApplied
              );
            }
          } else if (lookup.status === "not_allotted") {
            existingApp.applicationStatus = "not_allotted";
            existingApp.allottedShares = 0;
          } else if (lookup.status === "pending") {
            existingApp.applicationStatus = "pending";
          }
          existingApp.lastUpdatedAt = new Date(checkedAt);
        }
        await existingApp.save();
      }

      results.push({
        investorProfileId: profile._id,
        displayName: profile.displayName,
        relationship: profile.relationship,
        maskedPan: profile.maskedPan,
        status: lookup.status,
        statusLabel: formatStatusLabel(lookup.status),
        statusSource: "official_api",
        allottedShares: lookup.allottedShares,
        checkedAt,
        message: lookup.message,
      });
    }

    return res.status(200).json({
      success: true,
      providerConfigured: true,
      ipo: {
        id: normalizedIpo.id,
        name: normalizedIpo.name,
        symbol: normalizedIpo.symbol,
      },
      officialRegistrar,
      checkedAt,
      results,
    });
  } catch (error) {
    console.error(
      "Check IPO allotment error:",
      sanitizeErrorMessage(error, "Unexpected error")
    );
    return res.status(500).json({
      success: false,
      message: "Failed to check IPO allotment.",
    });
  }
}

async function confirmAssistedAllotment(req, res) {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const userId = req.user._id;
    const {
      ipoId,
      investorProfileId,
      status,
      allottedShares: rawAllotted,
    } = req.body;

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

    let normalizedIpo;
    try {
      const details = await upstoxIpoService.fetchUpstoxIPODetails(ipoId);
      normalizedIpo = ipoController.normalizeUpstoxIPO(details.item);
    } catch (ipoErr) {
      const statusCode = ipoErr.statusCode === 404 ? 404 : 422;
      return res.status(statusCode).json({
        success: false,
        message:
          ipoErr.statusCode === 404
            ? "IPO not found."
            : "Could not retrieve IPO details.",
      });
    }

    const checkedAt = new Date();
    const allottedShares =
      rawAllotted === undefined || rawAllotted === null
        ? status === "not_allotted"
          ? 0
          : null
        : Number(rawAllotted);

    const existingApp = await IpoApplication.findOne({
      user: userId,
      investorProfile: profile._id,
      ipoId,
    });

    if (existingApp) {
      if (
        allottedShares !== null &&
        allottedShares > existingApp.sharesApplied
      ) {
        return res.status(422).json({
          success: false,
          message: `allottedShares (${allottedShares}) cannot exceed sharesApplied (${existingApp.sharesApplied}).`,
        });
      }

      existingApp.allotmentResult = status;
      existingApp.allotmentCheckedAt = checkedAt;
      existingApp.statusSource = "assisted_portal";
      existingApp.lastUpdatedAt = checkedAt;

      if (status === "allotted" || status === "not_allotted" || status === "pending") {
        existingApp.applicationStatus = status;
      }
      if (allottedShares !== null) {
        existingApp.allottedShares = allottedShares;
      }

      await existingApp.save();
    }

    return res.status(200).json({
      success: true,
      message: "User-confirmed assisted registrar result saved.",
      updatedApplication: Boolean(existingApp),
      result: {
        investorProfileId: profile._id,
        displayName: profile.displayName,
        relationship: profile.relationship,
        maskedPan: profile.maskedPan,
        ipoId: normalizedIpo.id,
        ipoName: normalizedIpo.name,
        ipoSymbol: normalizedIpo.symbol,
        status,
        statusLabel: formatStatusLabel(status),
        statusSource: "assisted_portal",
        allottedShares,
        checkedAt: checkedAt.toISOString(),
        message: "Confirmed by user via official registrar portal.",
      },
    });
  } catch (error) {
    console.error(
      "Confirm assisted allotment error:",
      sanitizeErrorMessage(error, "Unexpected error")
    );
    return res.status(500).json({
      success: false,
      message: "Failed to save assisted allotment confirmation.",
    });
  }
}

module.exports = {
  STATUS_LABELS,
  checkIpoAllotment,
  confirmAssistedAllotment,
};
