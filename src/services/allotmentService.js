const config = require("../config/env");
const { redactPanInText } = require("../utils/panRedactor");

const ALLOTMENT_RESULT_STATUSES = [
  "allotted",
  "not_allotted",
  "pending",
  "no_record_found",
  "verification_unavailable",
];

const REQUEST_TIMEOUT_MS = 10000;

function isNseCredentialsConfigured() {
  const baseUrl = config.nseEipoBaseUrl && String(config.nseEipoBaseUrl).trim();
  const authToken =
    config.nseEipoAuthToken && String(config.nseEipoAuthToken).trim();
  if (!baseUrl || !authToken) {
    return false;
  }
  try {
    const parsed = new URL(baseUrl);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function getRequiredNseCredentialsInfo() {
  return {
    requiredEnvVars: [
      "NSE_EIPO_BASE_URL",
      "NSE_EIPO_VERSION",
      "NSE_EIPO_AUTH_TOKEN",
      "NSE_EIPO_MEMBER_CODE",
    ],
    documentation:
      "NSE EIPO Web API Protocol v2.0.0 (Member/Bank authentication & IP whitelisting required)",
  };
}

function normalizeStatusFromNseRecord(record) {
  if (!record || typeof record !== "object") {
    return { status: "no_record_found", allottedShares: null };
  }

  const rawStatus = String(
    record.allotmentStatus ||
      record.status ||
      record.allotment_status ||
      ""
  )
    .trim()
    .toLowerCase();

  const sharesRaw =
    record.allottedShares ??
    record.allotmentQty ??
    record.allotted_shares ??
    record.sharesAllotted;
  const parsedShares =
    sharesRaw != null && Number.isFinite(Number(sharesRaw))
      ? Number(sharesRaw)
      : null;

  if (
    rawStatus === "allotted" ||
    rawStatus === "partially_allotted" ||
    (parsedShares != null && parsedShares > 0)
  ) {
    return {
      status: "allotted",
      allottedShares: parsedShares,
    };
  }

  if (rawStatus === "not_allotted" || rawStatus === "not allotted" || rawStatus === "rejected") {
    return {
      status: "not_allotted",
      allottedShares: 0,
    };
  }

  if (
    rawStatus === "pending" ||
    rawStatus === "in_progress" ||
    rawStatus === "awaiting_allotment"
  ) {
    return {
      status: "pending",
      allottedShares: null,
    };
  }

  return {
    status: "no_record_found",
    allottedShares: null,
  };
}

/**
 * Queries the official NSE EIPO Web API v2.0.0 `POST /<version>/allotment/fetch`
 * for a single investor PAN and IPO symbol.
 * Never logs or returns the raw PAN.
 */
async function fetchNseAllotmentForPan({
  symbol,
  panNumber,
  applicationNumber,
  fetchImpl = fetch,
}) {
  if (!isNseCredentialsConfigured()) {
    return {
      status: "verification_unavailable",
      allottedShares: null,
      statusSource: "official_api",
      message:
        "Official NSE EIPO Member/Bank API credentials are not configured on this server.",
    };
  }

  if (!symbol || typeof symbol !== "string" || !symbol.trim()) {
    return {
      status: "verification_unavailable",
      allottedShares: null,
      statusSource: "official_api",
      message: "IPO symbol is required for official NSE allotment lookup.",
    };
  }

  const normalizedSymbol = symbol.trim().toUpperCase();
  const normalizedPan = String(panNumber || "").trim().toUpperCase();
  const baseUrl = String(config.nseEipoBaseUrl).trim().replace(/\/+$/, "");
  const version = String(config.nseEipoVersion || "v2.0.0")
    .trim()
    .replace(/^\/+|\/+$/g, "");
  const endpoint = `${baseUrl}/${version}/allotment/fetch`;

  const payload = { symbol: normalizedSymbol };
  if (normalizedPan) payload.panNumber = normalizedPan;
  if (applicationNumber) payload.applicationNumber = String(applicationNumber).trim();

  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Bearer ${String(config.nseEipoAuthToken).trim()}`,
  };
  if (config.nseEipoMemberCode && String(config.nseEipoMemberCode).trim()) {
    headers["X-Member-Code"] = String(config.nseEipoMemberCode).trim();
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (response.status === 401 || response.status === 403) {
      return {
        status: "verification_unavailable",
        allottedShares: null,
        statusSource: "official_api",
        message:
          "NSE EIPO API authorization failed or credentials have expired.",
      };
    }

    if (response.status === 429) {
      return {
        status: "verification_unavailable",
        allottedShares: null,
        statusSource: "official_api",
        message: "NSE EIPO API rate limit exceeded. Please try again later.",
      };
    }

    if (response.status === 404) {
      return {
        status: "no_record_found",
        allottedShares: null,
        statusSource: "official_api",
        message: "No allotment record found for this PAN and IPO symbol.",
      };
    }

    if (!response.ok) {
      return {
        status: "verification_unavailable",
        allottedShares: null,
        statusSource: "official_api",
        message: `Official allotment provider returned HTTP ${response.status}.`,
      };
    }

    let body;
    try {
      body = await response.json();
    } catch {
      return {
        status: "verification_unavailable",
        allottedShares: null,
        statusSource: "official_api",
        message: "Invalid response received from official allotment provider.",
      };
    }

    const rawRecords = Array.isArray(body?.data)
      ? body.data
      : Array.isArray(body?.records)
        ? body.records
        : body?.data && typeof body.data === "object"
          ? [body.data]
          : [];

    const matchedRecord = rawRecords.find((rec) => {
      const recSymbol = String(rec?.symbol || normalizedSymbol)
        .trim()
        .toUpperCase();
      const recPan = String(rec?.panNumber || rec?.pan || "")
        .trim()
        .toUpperCase();
      return recSymbol === normalizedSymbol && recPan === normalizedPan;
    });

    if (!matchedRecord) {
      return {
        status: "no_record_found",
        allottedShares: null,
        statusSource: "official_api",
        message: "No matching allotment record found for this PAN and symbol.",
      };
    }

    const mapped = normalizeStatusFromNseRecord(matchedRecord);
    return {
      status: mapped.status,
      allottedShares: mapped.allottedShares,
      statusSource: "official_api",
      message:
        mapped.status === "allotted"
          ? "Allotment confirmed via official NSE EIPO API."
          : mapped.status === "not_allotted"
            ? "No shares allotted per official NSE EIPO API."
            : mapped.status === "pending"
              ? "Allotment is still pending."
              : "No matching allotment record found.",
    };
  } catch (error) {
    const safeMsg =
      error?.name === "AbortError"
        ? "Official NSE EIPO API request timed out."
        : redactPanInText(
            error?.message || "Failed to reach official NSE EIPO API."
          );
    return {
      status: "verification_unavailable",
      allottedShares: null,
      statusSource: "official_api",
      message: safeMsg,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

module.exports = {
  ALLOTMENT_RESULT_STATUSES,
  isNseCredentialsConfigured,
  getRequiredNseCredentialsInfo,
  normalizeStatusFromNseRecord,
  fetchNseAllotmentForPan,
};
