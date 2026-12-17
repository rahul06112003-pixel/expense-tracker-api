
const BASE_URL = "https://www.xflot.com/api/public/market";

const CACHE_TTL_MS = 5 * 60 * 1000;
const MIN_POLL_INTERVAL_MS = 60 * 1000;

const cache = new Map();

let lastRequestAt = 0;
const inFlightRequests = new Map();
let requestQueue = Promise.resolve();

function enqueueRequest(task) {
  const currentRequest = requestQueue.then(async () => {
    const elapsed = Date.now() - lastRequestAt;

    const waitTime = Math.max(
      0,
      MIN_POLL_INTERVAL_MS - elapsed
    );

    if (lastRequestAt > 0 && waitTime > 0) {
      await new Promise((resolve) => {
        setTimeout(resolve, waitTime);
      });
    }

    lastRequestAt = Date.now();

    return task();
  });

  requestQueue = currentRequest.catch(() => {});

  return currentRequest;
}


async function fetchXflotJSON(path) {
  const cached = cache.get(path);
  const now = Date.now();

  // 1. Return fresh cached data immediately.
  if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  // 2. Reuse an existing request for the same endpoint.
  const existingRequest = inFlightRequests.get(path);

  if (existingRequest) {
    return existingRequest;
  }

  // 3. If refresh is not allowed yet, use cached data.
  const coolingDown =
    lastRequestAt > 0 &&
    now - lastRequestAt < MIN_POLL_INTERVAL_MS;

  if (cached && coolingDown) {
    return cached.data;
  }

  // 4. Schedule the API request through our queue.
  const requestPromise = enqueueRequest(async () => {
    const response = await fetch(`${BASE_URL}${path}`);

    if (!response.ok) {
      throw new Error(`Xflot API failed: ${response.status}`);
    }

    const data = await response.json();

    if (data.ok !== true) {
      throw new Error("Invalid response from Xflot");
    }

    // Save the new response and its fetch time.
    cache.set(path, {
      data,
      fetchedAt: Date.now(),
    });

    return data;
  })
    .catch((error) => {
      // Use old data if refreshing fails.
      if (cached) {
        console.error("Using cached Xflot data:", error.message);
        return cached.data;
      }

      throw error;
    })
    .finally(() => {
      inFlightRequests.delete(path);
    });

  // Track this pending request.
  inFlightRequests.set(path, requestPromise);

  return requestPromise;
}


async function fetchXflotIPOListings() {
  return fetchXflotJSON("/ipos?limit=200");
}

async function fetchXflotIPODetails(slug) {
  if (!slug || typeof slug !== "string") {
    throw new Error("A valid IPO slug is required");
  }

  return fetchXflotJSON(
    `/ipos/${encodeURIComponent(slug)}`
  );
}

module.exports = {
  fetchXflotIPOListings,
  fetchXflotIPODetails,
};
