const mongoose = require("mongoose");
const InvestorProfile = require("../models/investorProfileModel");
const { encryptPan, computePanHmac } = require("../utils/panCrypto");
const { sanitizeErrorMessage } = require("../utils/panRedactor");

function toProfileDTO(doc) {
  return {
    _id: doc._id,
    displayName: doc.displayName,
    relationship: doc.relationship,
    maskedPan: doc.maskedPan,
    panLast4: doc.panLast4,
    consent: {
      accepted: Boolean(doc.consent?.accepted),
      acceptedAt: doc.consent?.acceptedAt || null,
      version: doc.consent?.version || "1.0",
      holderConfirmed: Boolean(doc.consent?.holderConfirmed),
    },
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function createInvestorProfile(req, res) {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const {
      displayName,
      relationship,
      pan,
      consentVersion = "1.0",
      consentHolderConfirmed = true,
    } = req.body;

    const userId = req.user._id;
    const panHmac = computePanHmac({ pan, userId });

    const existing = await InvestorProfile.findOne({
      user: userId,
      panHmac,
    })
      .select("_id")
      .lean();

    if (existing) {
      return res.status(409).json({
        success: false,
        message: "An investor profile with this PAN already exists.",
      });
    }

    const profileId = new mongoose.Types.ObjectId();
    const encrypted = encryptPan({ pan, userId, profileId });

    const profile = await InvestorProfile.create({
      _id: profileId,
      user: userId,
      displayName,
      relationship,
      panCiphertext: encrypted.panCiphertext,
      panIv: encrypted.panIv,
      panAuthTag: encrypted.panAuthTag,
      panHmac,
      panLast4: encrypted.panLast4,
      maskedPan: encrypted.maskedPan,
      keyVersion: encrypted.keyVersion,
      consent: {
        accepted: true,
        acceptedAt: new Date(),
        version: consentVersion,
        holderConfirmed: Boolean(consentHolderConfirmed),
      },
    });

    return res.status(201).json({
      success: true,
      message: "Investor profile created successfully.",
      profile: toProfileDTO(profile),
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An investor profile with this PAN already exists.",
      });
    }

    const statusCode = error.statusCode || 500;
    console.error(
      "Create investor profile error:",
      sanitizeErrorMessage(error, "Unexpected error")
    );

    return res.status(statusCode).json({
      success: false,
      message:
        statusCode === 500
          ? "Failed to create investor profile."
          : sanitizeErrorMessage(error),
    });
  }
}

async function getInvestorProfiles(req, res) {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const profiles = await InvestorProfile.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      profiles: profiles.map(toProfileDTO),
    });
  } catch (error) {
    console.error(
      "Get investor profiles error:",
      sanitizeErrorMessage(error, "Unexpected error")
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch investor profiles.",
    });
  }
}

async function updateInvestorProfile(req, res) {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const userId = req.user._id;
    const profile = await InvestorProfile.findOne({
      _id: req.params.id,
      user: userId,
    });

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: "Investor profile not found.",
      });
    }

    const {
      displayName,
      relationship,
      pan,
      consentVersion,
      consentHolderConfirmed,
    } = req.body;

    if (displayName !== undefined) {
      profile.displayName = displayName;
    }
    if (relationship !== undefined) {
      profile.relationship = relationship;
    }

    if (pan !== undefined) {
      const panHmac = computePanHmac({ pan, userId });

      const duplicate = await InvestorProfile.findOne({
        user: userId,
        panHmac,
        _id: { $ne: profile._id },
      })
        .select("_id")
        .lean();

      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: "Another investor profile with this PAN already exists.",
        });
      }

      const encrypted = encryptPan({
        pan,
        userId,
        profileId: profile._id,
      });

      profile.panCiphertext = encrypted.panCiphertext;
      profile.panIv = encrypted.panIv;
      profile.panAuthTag = encrypted.panAuthTag;
      profile.panHmac = panHmac;
      profile.panLast4 = encrypted.panLast4;
      profile.maskedPan = encrypted.maskedPan;
      profile.keyVersion = encrypted.keyVersion;
      profile.consent = {
        accepted: true,
        acceptedAt: new Date(),
        version: consentVersion || profile.consent?.version || "1.0",
        holderConfirmed:
          consentHolderConfirmed !== undefined
            ? Boolean(consentHolderConfirmed)
            : Boolean(profile.consent?.holderConfirmed ?? true),
      };
    }

    await profile.save();

    return res.status(200).json({
      success: true,
      message: "Investor profile updated successfully.",
      profile: toProfileDTO(profile),
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Another investor profile with this PAN already exists.",
      });
    }

    const statusCode = error.statusCode || 500;
    console.error(
      "Update investor profile error:",
      sanitizeErrorMessage(error, "Unexpected error")
    );

    return res.status(statusCode).json({
      success: false,
      message:
        statusCode === 500
          ? "Failed to update investor profile."
          : sanitizeErrorMessage(error),
    });
  }
}

async function deleteInvestorProfile(req, res) {
  try {
    if (!req.user || !req.user._id) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const deleted = await InvestorProfile.findOneAndDelete({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: "Investor profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Investor profile and encrypted PAN deleted successfully.",
    });
  } catch (error) {
    console.error(
      "Delete investor profile error:",
      sanitizeErrorMessage(error, "Unexpected error")
    );

    return res.status(500).json({
      success: false,
      message: "Failed to delete investor profile.",
    });
  }
}

module.exports = {
  createInvestorProfile,
  getInvestorProfiles,
  updateInvestorProfile,
  deleteInvestorProfile,
  toProfileDTO,
};
