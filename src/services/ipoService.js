const config = require("../config/env");

const IPO_SOURCE_URL = "https://stock.indianapi.in/ipo";

async function fetchIPOData() {
  const response = await fetch(IPO_SOURCE_URL, {
    headers: {
      "X-API-Key": config.indianApiKey,
    },
  });

  if (!response.ok) {
    throw new Error(`IndianAPI failed: ${response.status}`);
  }

  const data = await response.json();

  return data;
}

module.exports = { fetchIPOData };