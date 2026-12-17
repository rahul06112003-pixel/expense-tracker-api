const mongoose = require("mongoose");

const APPLICATION_STATUSES = [
  "applied",
  "pending",
  "allotted",
  "partially_allotted",
  "not_allotted",
];

const APPLICATION_CATEGORIES = [
  "retail",
  "shni",
  "bhni",
  "employee",
  "shareholder",
];

const STATUS_SOURCES = ["manual_user", "official_api", "assisted_portal"];

const UPI_MANDATE_STATUSES = [
  "not_applicable",
  "pending",
  "approved",
  "declined",
  "expired",
];

const ALLOTMENT_RESULTS = [
  "pending",
  "allotted",
  "not_allotted",
  "no_record_found",
  "verification_unavailable",
];

const ISSUE_TYPES = ["regular", "sme"];

const ipoApplicationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    investorProfile: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InvestorProfile",
      required: true,
    },

    ipoId: {
      type: String,
      required: true,
      trim: true,
    },

    ipoName: {
      type: String,
      required: true,
      trim: true,
    },

    ipoSymbol: {
      type: String,
      default: null,
      trim: true,
    },

    issueType: {
      type: String,
      required: true,
      enum: ISSUE_TYPES,
    },

    category: {
      type: String,
      required: true,
      enum: APPLICATION_CATEGORIES,
    },

    lotsApplied: {
      type: Number,
      required: true,
      min: [1, "lotsApplied must be at least 1"],
    },

    sharesApplied: {
      type: Number,
      required: true,
      min: [1, "sharesApplied must be at least 1"],
    },

    officialLotSize: {
      type: Number,
      required: true,
      min: [1, "officialLotSize must be at least 1"],
    },

    bidPrice: {
      type: Number,
      required: true,
      min: [0.01, "bidPrice must be a positive number"],
    },

    amountBlocked: {
      type: Number,
      required: true,
      min: [0, "amountBlocked must be non-negative"],
    },

    applicationNumber: {
      type: String,
      default: null,
      trim: true,
      maxlength: 100,
    },

    applicationStatus: {
      type: String,
      required: true,
      enum: APPLICATION_STATUSES,
      default: "applied",
    },

    allottedShares: {
      type: Number,
      default: null,
      min: [0, "allottedShares cannot be negative"],
    },

    statusSource: {
      type: String,
      required: true,
      enum: STATUS_SOURCES,
      default: "manual_user",
    },

    upiMandateStatus: {
      type: String,
      enum: UPI_MANDATE_STATUSES,
      default: "not_applicable",
    },

    allotmentResult: {
      type: String,
      enum: ALLOTMENT_RESULTS,
      default: "pending",
    },

    allotmentCheckedAt: {
      type: Date,
      default: null,
    },

    lastUpdatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

ipoApplicationSchema.index(
  { user: 1, investorProfile: 1, ipoId: 1 },
  { unique: true }
);

ipoApplicationSchema.index({ user: 1, createdAt: -1 });

const IpoApplication = mongoose.model("IpoApplication", ipoApplicationSchema);

module.exports = IpoApplication;
module.exports.APPLICATION_STATUSES = APPLICATION_STATUSES;
module.exports.APPLICATION_CATEGORIES = APPLICATION_CATEGORIES;
module.exports.STATUS_SOURCES = STATUS_SOURCES;
module.exports.UPI_MANDATE_STATUSES = UPI_MANDATE_STATUSES;
module.exports.ALLOTMENT_RESULTS = ALLOTMENT_RESULTS;
module.exports.ISSUE_TYPES = ISSUE_TYPES;

