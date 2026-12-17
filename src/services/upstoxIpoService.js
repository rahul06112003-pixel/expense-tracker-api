const config = require("../config/env");

const UPSTOX_BASE_URL = "https://api.upstox.com/v2";
const REQUEST_TIMEOUT_MS = 10000;
const CACHE_TTL_MS = 5 * 60 * 1000;

const VALID_STATUSES = ["open", "upcoming", "closed", "listed"];
const VALID_ISSUE_TYPES = ["regular", "sme"];

const cache = new Map();
const inFlightRequests = new Map();

function createUpstreamError(message, statusCode, retryAfterSeconds = null) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (retryAfterSeconds != null) {
    error.retryAfterSeconds = retryAfterSeconds;
  }
  return error;
}

/**
 * Selects the read-only token for Upstox IPO market data endpoints.
 * Upstox Analytics Token (long-lived, read-only) is supported for /v2/ipos
 * without static IP whitelisting; standard OAuth access token is also accepted
 * as fallback when Analytics Token is not configured.
 */
function getUpstoxIpoToken() {
  const analyticsToken =
    config.upstoxAnalyticsToken && String(config.upstoxAnalyticsToken).trim();
  if (analyticsToken) {
    return analyticsToken;
  }

  const accessToken =
    config.upstoxAccessToken && String(config.upstoxAccessToken).trim();
  if (accessToken) {
    return accessToken;
  }

  return null;
}

function parseRetryAfter(headerValue) {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.ceil(seconds);
  }
  return null;
}

async function fetchUpstoxJSON(path, { allowStaleOnError = true } = {}) {
  const token = getUpstoxIpoToken();
  if (!token) {
    throw createUpstreamError(
      "Upstox IPO market data token is not configured.",
      503
    );
  }

  const cached = cache.get(path);
  const now = Date.now();

  if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return {
      payload: cached.payload,
      cached: true,
      stale: false,
      fetchedAt: cached.fetchedAt,
    };
  }

  const existingRequest = inFlightRequests.get(path);
  if (existingRequest) {
    return existingRequest;
  }

  const requestPromise = (async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(`${UPSTOX_BASE_URL}${path}`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
        signal: controller.signal,
      });

      if (response.status === 401 || response.status === 403) {
        throw createUpstreamError(
          "Upstox IPO authorization failed. Verify server access token configuration.",
          503
        );
      }

      if (response.status === 404) {
        throw createUpstreamError("IPO not found", 404);
      }

      if (response.status === 400) {
        let errorPayload = null;
        try {
          errorPayload = await response.json();
        } catch {
          errorPayload = null;
        }
        const firstError = Array.isArray(errorPayload?.errors)
          ? errorPayload.errors[0]
          : null;
        const msg = String(firstError?.message || "");
        if (
          firstError?.errorCode === "UDAPI100500" ||
          /not found/i.test(msg)
        ) {
          throw createUpstreamError("IPO not found", 404);
        }
        throw createUpstreamError(
          msg || "Invalid request to Upstox IPO API.",
          400
        );
      }

      if (response.status === 429) {
        const retryAfter = parseRetryAfter(response.headers.get("retry-after"));
        throw createUpstreamError(
          "Upstox IPO rate limit exceeded. Please try again later.",
          429,
          retryAfter
        );
      }

      if (!response.ok) {
        throw createUpstreamError(
          `Upstox IPO upstream error (HTTP ${response.status})`,
          502
        );
      }

      let body;
      try {
        body = await response.json();
      } catch {
        throw createUpstreamError(
          "Invalid JSON response received from Upstox IPO API.",
          502
        );
      }

      if (!body || body.status !== "success") {
        throw createUpstreamError(
          "Unexpected response status from Upstox IPO API.",
          502
        );
      }

      const fetchedAt = Date.now();
      cache.set(path, {
        payload: body,
        fetchedAt,
      });

      return {
        payload: body,
        cached: false,
        stale: false,
        fetchedAt,
      };
    } catch (error) {
      if (error.name === "AbortError" || error.code === "ABORT_ERR") {
        const timeoutErr = createUpstreamError(
          "Upstox IPO request timed out.",
          504
        );
        if (allowStaleOnError && cached) {
          return {
            payload: cached.payload,
            cached: true,
            stale: true,
            fetchedAt: cached.fetchedAt,
          };
        }
        throw timeoutErr;
      }

      const canUseStale =
        allowStaleOnError &&
        cached &&
        error.statusCode !== 404 &&
        error.statusCode !== 503;

      if (canUseStale) {
        console.warn("Serving stale cached Upstox IPO data:", error.message);
        return {
          payload: cached.payload,
          cached: true,
          stale: true,
          fetchedAt: cached.fetchedAt,
        };
      }

      if (error.statusCode) {
        throw error;
      }

      throw createUpstreamError("Failed to reach Upstox IPO API.", 502);
    } finally {
      clearTimeout(timeoutId);
      inFlightRequests.delete(path);
    }
  })();

  inFlightRequests.set(path, requestPromise);
  return requestPromise;
}

async function fetchUpstoxIPOListings({
  status = "open",
  issueType,
  pageNumber = 1,
  records = 30,
} = {}) {
  const params = new URLSearchParams();

  if (status && VALID_STATUSES.includes(status)) {
    params.set("status", status);
  }
  if (issueType && VALID_ISSUE_TYPES.includes(issueType)) {
    params.set("issue_type", issueType);
  }
  params.set("page_number", String(pageNumber));
  params.set("records", String(Math.min(Math.max(Number(records) || 30, 1), 30)));

  const result = await fetchUpstoxJSON(`/ipos?${params.toString()}`);
  const items = Array.isArray(result.payload.data) ? result.payload.data : [];
  const page = result.payload.meta_data?.page || {
    page_number: pageNumber,
    total_pages: items.length > 0 ? 1 : 0,
    records: items.length,
    total_records: items.length,
  };

  return {
    items,
    page,
    cached: result.cached,
    stale: result.stale,
    fetchedAt: result.fetchedAt,
  };
}

async function fetchUpstoxIPOOverview({ issueType } = {}) {
  const results = await Promise.all(
    VALID_STATUSES.map((status) =>
      fetchUpstoxIPOListings({
        status,
        issueType,
        pageNumber: 1,
        records: 30,
      })
    )
  );

  const byStatus = {};
  const pagination = {};
  let stale = false;
  let latestFetchedAt = 0;

  VALID_STATUSES.forEach((status, index) => {
    byStatus[status] = results[index].items;
    pagination[status] = results[index].page;
    if (results[index].stale) {
      stale = true;
    }
    if (results[index].fetchedAt > latestFetchedAt) {
      latestFetchedAt = results[index].fetchedAt;
    }
  });

  return {
    byStatus,
    pagination,
    stale,
    fetchedAt: latestFetchedAt || Date.now(),
  };
}

async function fetchUpstoxIPODetails(id) {
  if (!id || typeof id !== "string" || !id.trim()) {
    throw createUpstreamError("A valid IPO id is required.", 400);
  }

  const trimmedId = id.trim();
  const result = await fetchUpstoxJSON(`/ipos/${encodeURIComponent(trimmedId)}`);

  if (!result.payload.data || typeof result.payload.data !== "object") {
    throw createUpstreamError("IPO not found", 404);
  }

  return {
    item: result.payload.data,
    cached: result.cached,
    stale: result.stale,
    fetchedAt: result.fetchedAt,
  };
}

function clearUpstoxIpoCache() {
  cache.clear();
}

module.exports = {
  VALID_STATUSES,
  VALID_ISSUE_TYPES,
  fetchUpstoxIPOListings,
  fetchUpstoxIPOOverview,
  fetchUpstoxIPODetails,
  clearUpstoxIpoCache,
};
