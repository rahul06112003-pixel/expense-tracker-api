const mongoose = require("mongoose");

const { Schema } = mongoose;

const RELATIONSHIPS = [
  "self",
  "spouse",
  "parent",
  "child",
  "sibling",
  "friend",
  "other",
];

const investorProfileSchema = new Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 50,
    },
    relationship: {
      type: String,
      required: true,
      enum: RELATIONSHIPS,
    },
    panCiphertext: {
      type: String,
      required: true,
      select: false,
    },
    panIv: {
      type: String,
      required: true,
      select: false,
    },
    panAuthTag: {
      type: String,
      required: true,
      select: false,
    },
    panHmac: {
      type: String,
      required: true,
      select: false,
    },
    panLast4: {
      type: String,
      required: true,
      minlength: 4,
      maxlength: 4,
    },
    maskedPan: {
      type: String,
      required: true,
    },
    keyVersion: {
      type: Number,
      required: true,
      default: 1,
    },
    consent: {
      accepted: {
        type: Boolean,
        required: true,
        validate: {
          validator: (value) => value === true,
          message: "Explicit PAN-holder consent is required.",
        },
      },
      acceptedAt: {
        type: Date,
        required: true,
      },
      version: {
        type: String,
        required: true,
        default: "1.0",
      },
      holderConfirmed: {
        type: Boolean,
        required: true,
        default: true,
      },
    },
  },
  { timestamps: true }
);

investorProfileSchema.index({ user: 1, panHmac: 1 }, { unique: true });

const InvestorProfile = mongoose.model("InvestorProfile", investorProfileSchema);

module.exports = InvestorProfile;
module.exports.RELATIONSHIPS = RELATIONSHIPS;
