const {
  fetchUpstoxIPOListings,
  fetchUpstoxIPOOverview,
  fetchUpstoxIPODetails,
} = require("../services/upstoxIpoService");
const {
  fetchXflotIPOListings,
  fetchXflotIPODetails,
} = require("../services/xflotIpoService");

function formatPriceBand(minPrice, maxPrice) {
  const hasMin = Number.isFinite(minPrice) && minPrice > 0;
  const hasMax = Number.isFinite(maxPrice) && maxPrice > 0;

  if (hasMin && hasMax) {
    return minPrice === maxPrice ? `₹${minPrice}` : `₹${minPrice} - ₹${maxPrice}`;
  }
  if (hasMax) {
    return `₹${maxPrice}`;
  }
  if (hasMin) {
    return `₹${minPrice}`;
  }
  return "Not announced";
}

function normalizeUpstoxIPO(ipo) {
  const minPrice = Number(ipo.minimum_price);
  const maxPrice = Number(ipo.maximum_price);
  const lotSize = Number(ipo.lot_size);
  const minQty = Number(ipo.minimum_quantity);

  const hasMaxPrice = Number.isFinite(maxPrice) && maxPrice > 0;
  const hasLotSize = Number.isFinite(lotSize) && lotSize > 0;
  const hasMinQty = Number.isFinite(minQty) && minQty > 0;

  const effectiveMinShares = hasMinQty ? minQty : hasLotSize ? lotSize : null;
  const minInvestment =
    hasMaxPrice && effectiveMinShares != null
      ? effectiveMinShares * maxPrice
      : null;

  const isSME = String(ipo.issue_type || "").toLowerCase() === "sme";
  const timeline = ipo.timeline || null;
  const rhpUrl = ipo.rhp_url || null;
  const drhpUrl = ipo.drhp_url || null;

  const totalSubscription =
    ipo.total_subscription != null && ipo.total_subscription !== ""
      ? Number(ipo.total_subscription)
      : null;

  return {
    id: ipo.id,
    slug: ipo.id || ipo.symbol || ipo.name,
    symbol: ipo.symbol || null,
    name: ipo.name || null,
    status: ipo.status || null,
    isin: ipo.isin || null,
    industry: ipo.industry || null,

    issue_type: ipo.issue_type || (isSME ? "sme" : "regular"),
    board: isSME ? "sme" : "mainboard",
    is_sme: isSME,

    minimum_price: Number.isFinite(minPrice) && minPrice > 0 ? minPrice : null,
    maximum_price: hasMaxPrice ? maxPrice : null,
    band: formatPriceBand(minPrice, maxPrice),
    cut_off_price: ipo.cut_off_price ?? null,
    face_value: ipo.face_value ?? null,
    tick_size: ipo.tick_size ?? null,

    lotSize: hasLotSize ? lotSize : null,
    minimum_quantity: hasMinQty ? minQty : null,
    minInvestment,

    issue_size: ipo.issue_size ?? null,
    issue_price: ipo.cut_off_price ?? null,
    listing_price: ipo.listing_price ?? null,
    listing_exchange: ipo.listing_exchange ?? null,
    listing_gains: null,

    open: ipo.bidding_start_date || timeline?.application_start_date || null,
    close: ipo.bidding_end_date || timeline?.application_end_date || null,
    daily_start_time: ipo.daily_start_time ?? null,
    daily_end_time: ipo.daily_end_time ?? null,
    allotment_date: timeline?.allotment_date ?? null,
    refund_date: timeline?.refund_initiation_date ?? null,
    listing: timeline?.listing_date ?? null,
    timeline,

    registrar_info: ipo.registrar_info || null,

    subscription: {
      total: Number.isFinite(totalSubscription) ? totalSubscription : null,
      investors: Array.isArray(ipo.investors) ? ipo.investors : [],
    },
    total_subscription: Number.isFinite(totalSubscription)
      ? totalSubscription
      : null,

    prospectus: {
      rhp_url: rhpUrl,
      drhp_url: drhpUrl,
    },
    document_url: rhpUrl || drhpUrl || null,

    provider: "upstox",
  };
}

function normalizeXflotIPO(ipo) {
  const minPrice = Number(ipo.priceMin);
  const maxPrice = Number(ipo.priceMax);
  const lotSize = Number(ipo.lotSize);

  const hasPriceBand =
    Number.isFinite(minPrice) &&
    Number.isFinite(maxPrice) &&
    minPrice > 0 &&
    maxPrice > 0;

  const hasLotSize = Number.isFinite(lotSize) && lotSize > 0;
  const isSME = ipo.board === "SME";

  return {
    ...ipo,
    id: ipo.slug || ipo.symbol || ipo.name,
    slug: ipo.slug || ipo.symbol || ipo.name,
    board: isSME ? "sme" : "mainboard",
    is_sme: isSME,
    issue_type: isSME ? "sme" : "regular",
    open: ipo.openDate || null,
    close: ipo.closeDate || null,
    listing: ipo.listingDate || null,
    band: hasPriceBand ? formatPriceBand(minPrice, maxPrice) : "Not announced",
    minInvestment: hasPriceBand && hasLotSize ? lotSize * maxPrice : null,
    lotSize: hasLotSize ? lotSize : null,
    issue_size: ipo.issueSizeCr ?? null,
    issue_price: ipo.issuePrice ?? null,
    listing_price: ipo.listingPrice ?? null,
    listing_gains: ipo.listingGainPct ?? null,
    provider: "xflot",
  };
}

function groupXflotListings(ipos, { statusFilter, issueTypeFilter } = {}) {
  const getStatus = (ipo) =>
    (ipo.status || ipo.lifecycle?.phase || "").toLowerCase();

  let filtered = ipos.map(normalizeXflotIPO);

  if (issueTypeFilter) {
    filtered = filtered.filter((ipo) => ipo.issue_type === issueTypeFilter);
  }
  if (statusFilter) {
    filtered = filtered.filter(
      (ipo) => getStatus(ipo) === statusFilter.toLowerCase()
    );
  }

  return {
    open: filtered.filter((ipo) => getStatus(ipo) === "open"),
    upcoming: filtered.filter((ipo) => getStatus(ipo) === "upcoming"),
    closed: filtered.filter((ipo) => getStatus(ipo) === "closed"),
    listed: filtered.filter((ipo) => getStatus(ipo) === "listed"),
  };
}

async function getIPOListings(req, res) {
  const { status, issue_type: issueType, page_number: pageNumber, records } =
    req.query;
  const isFilteredPageQuery = Boolean(status || pageNumber || records);

  try {
    if (isFilteredPageQuery) {
      const result = await fetchUpstoxIPOListings({
        status: status || "open",
        issueType,
        pageNumber: pageNumber || 1,
        records: records || 30,
      });

      const normalized = result.items.map(normalizeUpstoxIPO);
      const activeStatus = status || "open";

      return res.status(200).json({
        success: true,
        provider: "upstox",
        fallback: false,
        stale: result.stale,
        fetchedAt: new Date(result.fetchedAt).toISOString(),
        open: activeStatus === "open" ? normalized : [],
        upcoming: activeStatus === "upcoming" ? normalized : [],
        closed: activeStatus === "closed" ? normalized : [],
        listed: activeStatus === "listed" ? normalized : [],
        items: normalized,
        pagination: result.page,
      });
    }

    const overview = await fetchUpstoxIPOOverview({ issueType });

    return res.status(200).json({
      success: true,
      provider: "upstox",
      fallback: false,
      stale: overview.stale,
      fetchedAt: new Date(overview.fetchedAt).toISOString(),
      open: overview.byStatus.open.map(normalizeUpstoxIPO),
      upcoming: overview.byStatus.upcoming.map(normalizeUpstoxIPO),
      closed: overview.byStatus.closed.map(normalizeUpstoxIPO),
      listed: overview.byStatus.listed.map(normalizeUpstoxIPO),
      pagination: overview.pagination,
    });
  } catch (upstoxError) {
    console.error("Upstox IPO listing error:", upstoxError.message);

    // Do not fall back on explicit client/rate-limit errors when no fallback is needed,
    // or attempt Xflot fallback only if Upstox upstream is unavailable.
    try {
      const xflotData = await fetchXflotIPOListings();
      const rawIpos = Array.isArray(xflotData.ipos) ? xflotData.ipos : [];
      const grouped = groupXflotListings(rawIpos, {
        statusFilter: status,
        issueTypeFilter: issueType,
      });

      return res.status(200).json({
        success: true,
        provider: "xflot",
        fallback: true,
        fallbackReason: "Primary Upstox IPO feed is currently unavailable.",
        open: grouped.open,
        upcoming: grouped.upcoming,
        closed: grouped.closed,
        listed: grouped.listed,
      });
    } catch (fallbackError) {
      console.error("Xflot IPO fallback error:", fallbackError.message);

      if (upstoxError.retryAfterSeconds) {
        res.set("Retry-After", String(upstoxError.retryAfterSeconds));
      }

      const statusCode = upstoxError.statusCode || 502;
      return res.status(statusCode).json({
        success: false,
        message: "Failed to fetch IPO listings from market data providers.",
      });
    }
  }
}

async function getIPODetails(req, res) {
  const { id } = req.params;

  try {
    const result = await fetchUpstoxIPODetails(id);
    const normalized = normalizeUpstoxIPO(result.item);

    return res.status(200).json({
      success: true,
      provider: "upstox",
      fallback: false,
      stale: result.stale,
      fetchedAt: new Date(result.fetchedAt).toISOString(),
      ipo: normalized,
    });
  } catch (upstoxError) {
    if (upstoxError.statusCode === 404) {
      return res.status(404).json({
        success: false,
        message: "IPO not found",
      });
    }

    console.error("Upstox IPO detail error:", upstoxError.message);

    try {
      const xflotDetail = await fetchXflotIPODetails(id);
      const rawIpo = xflotDetail.ipo || xflotDetail.data || xflotDetail;

      if (!rawIpo || typeof rawIpo !== "object" || !rawIpo.name) {
        return res.status(404).json({
          success: false,
          message: "IPO not found",
        });
      }

      return res.status(200).json({
        success: true,
        provider: "xflot",
        fallback: true,
        fallbackReason: "Primary Upstox IPO feed is currently unavailable.",
        ipo: normalizeXflotIPO(rawIpo),
      });
    } catch (fallbackError) {
      console.error("Xflot IPO detail fallback error:", fallbackError.message);

      if (upstoxError.retryAfterSeconds) {
        res.set("Retry-After", String(upstoxError.retryAfterSeconds));
      }

      const statusCode = upstoxError.statusCode || 502;
      return res.status(statusCode).json({
        success: false,
        message: "Failed to fetch IPO details",
      });
    }
  }
}

module.exports = {
  getIPOListings,
  getIPODetails,
  normalizeUpstoxIPO,
  normalizeXflotIPO,
};
