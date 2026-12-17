require("dotenv").config()


module.exports = {
    port: process.env.PORT || 3000,
    mongoUri: process.env.MONGO_URI,
    jwtSecret: process.env.JWT_SECRET,
    clientUrl: process.env.CLIENT_URL,
    indianApiKey: process.env.INDIAN_API_KEY,
    upstoxAnalyticsToken: process.env.UPSTOX_ANALYTICS_TOKEN,
    upstoxAccessToken: process.env.UPSTOX_ACCESS_TOKEN,
    panEncryptionKey: process.env.PAN_ENCRYPTION_KEY,
    panHmacKey: process.env.PAN_HMAC_KEY,
    panKeyVersion: Number(process.env.PAN_KEY_VERSION) || 1,
    geminiApiKey: process.env.GEMINI_API_KEY,
    geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    nseEipoBaseUrl: process.env.NSE_EIPO_BASE_URL || "",
    nseEipoVersion: process.env.NSE_EIPO_VERSION || "v2.0.0",
    nseEipoAuthToken: process.env.NSE_EIPO_AUTH_TOKEN || "",
    nseEipoMemberCode: process.env.NSE_EIPO_MEMBER_CODE || "",
}

