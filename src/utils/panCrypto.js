const crypto = require("crypto");
const config = require("../config/env");

const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IV_BYTES = 12;
const KEY_BYTES = 32;

function createCryptoConfigError(message) {
  const error = new Error(message);
  error.statusCode = 503;
  return error;
}

function normalizePan(rawPan) {
  if (typeof rawPan !== "string") {
    return "";
  }
  return rawPan.trim().toUpperCase();
}

function isValidPanFormat(rawPan) {
  return PAN_REGEX.test(normalizePan(rawPan));
}

function maskPan(rawPan) {
  const normalized = normalizePan(rawPan);
  if (!PAN_REGEX.test(normalized)) {
    return "XXXXXXXXXX";
  }
  return `XXXXXX${normalized.slice(-4)}`;
}

function parseKeyBuffer(rawKey, keyName) {
  const trimmed = rawKey && String(rawKey).trim();
  if (!trimmed) {
    throw createCryptoConfigError(`${keyName} is not configured on the server.`);
  }

  let keyBuf;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    keyBuf = Buffer.from(trimmed, "hex");
  } else {
    keyBuf = Buffer.from(trimmed, "base64");
  }

  if (keyBuf.length !== KEY_BYTES) {
    throw createCryptoConfigError(
      `${keyName} must decode to exactly 32 bytes (64 hex chars or 44-char base64).`
    );
  }

  return keyBuf;
}

function getHmacKeyBuffer() {
  const trimmed = config.panHmacKey && String(config.panHmacKey).trim();
  if (!trimmed || trimmed.length < 32) {
    throw createCryptoConfigError(
      "PAN_HMAC_KEY is not configured or is shorter than 32 characters."
    );
  }
  return Buffer.from(trimmed, "utf8");
}

function buildAad(userId, profileId) {
  if (!userId || !profileId) {
    throw new Error("Both userId and profileId are required for AAD binding.");
  }
  return Buffer.from(`${String(userId)}:${String(profileId)}`, "utf8");
}

function encryptPan({ pan, userId, profileId }) {
  const normalized = normalizePan(pan);
  if (!isValidPanFormat(normalized)) {
    const err = new Error("Invalid PAN format.");
    err.statusCode = 400;
    throw err;
  }

  const key = parseKeyBuffer(config.panEncryptionKey, "PAN_ENCRYPTION_KEY");
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(buildAad(userId, profileId));

  const ciphertext = Buffer.concat([
    cipher.update(normalized, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    panCiphertext: ciphertext.toString("base64"),
    panIv: iv.toString("base64"),
    panAuthTag: authTag.toString("base64"),
    panLast4: normalized.slice(-4),
    maskedPan: maskPan(normalized),
    keyVersion: Number(config.panKeyVersion) || 1,
  };
}

function decryptPan({ panCiphertext, panIv, panAuthTag, userId, profileId }) {
  const key = parseKeyBuffer(config.panEncryptionKey, "PAN_ENCRYPTION_KEY");
  const iv = Buffer.from(panIv, "base64");
  const authTag = Buffer.from(panAuthTag, "base64");
  const ciphertext = Buffer.from(panCiphertext, "base64");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(buildAad(userId, profileId));
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);

  return plaintext.toString("utf8");
}

function computePanHmac({ pan, userId }) {
  if (!userId) {
    throw new Error("userId is required to compute PAN HMAC.");
  }
  const normalized = normalizePan(pan);
  if (!isValidPanFormat(normalized)) {
    const err = new Error("Invalid PAN format.");
    err.statusCode = 400;
    throw err;
  }

  const hmacKey = getHmacKeyBuffer();
  return crypto
    .createHmac("sha256", hmacKey)
    .update(`${String(userId)}:${normalized}`, "utf8")
    .digest("hex");
}

module.exports = {
  PAN_REGEX,
  normalizePan,
  isValidPanFormat,
  maskPan,
  encryptPan,
  decryptPan,
  computePanHmac,
};
