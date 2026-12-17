const PAN_PATTERN = /\b[A-Za-z]{5}[0-9]{4}[A-Za-z]\b/g;

function redactPanInText(value) {
  if (typeof value !== "string" || !value) {
    return value;
  }
  return value.replace(PAN_PATTERN, "[REDACTED_PAN]");
}

function sanitizeErrorMessage(error, fallback = "Operation failed") {
  if (!error || typeof error.message !== "string") {
    return fallback;
  }
  return redactPanInText(error.message);
}

module.exports = {
  PAN_PATTERN,
  redactPanInText,
  sanitizeErrorMessage,
};
