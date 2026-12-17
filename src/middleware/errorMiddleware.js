
const { sanitizeErrorMessage } = require("../utils/panRedactor");

const errorHandler = (err, req, res, next) => {

    res.status(err.statusCode || 500).json({
        success: false,
        message: sanitizeErrorMessage(err, "Internal Server Error"),
    })
}

module.exports = errorHandler