
const config = require("./src/config/env");

const instrumentKey = "NSE_EQ|INE211501023";

async function testUpstoxMarketQuote() {
  try {
    const url = new URL(
      "https://api.upstox.com/v2/market-quote/quotes"
    );

    url.searchParams.set("instrument_key", instrumentKey);

    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${config.upstoxAnalyticsToken}`,
      },
    });

    console.log("HTTP Status:", response.status);

    const body = await response.text();

    if (!response.ok) {
      console.log("API error:", body);
      return;
    }

    const result = JSON.parse(body);

    console.log("API status:", result.status);

    const quote = Object.values(result.data || {})[0];

    if (!quote) {
      console.log("No market quote returned for this instrument.");
      return;
    }

    console.log("Market quote:", {
      symbol: quote.symbol,
      lastPrice: quote.last_price,
      open: quote.ohlc?.open,
      high: quote.ohlc?.high,
      low: quote.ohlc?.low,
      close: quote.ohlc?.close,
      netChange: quote.net_change,
      volume: quote.volume,
      timestamp: quote.timestamp,
      lastTradeTime: quote.last_trade_time,
    });
  } catch (error) {
    console.error("Market quote test failed:", error.message);
  }
}

testUpstoxMarketQuote();
