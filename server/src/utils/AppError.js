class AppError extends Error {
    constructor(message, statusCode = 500, cause, { code, details, exposeMessage = false } = {}) {
        super(message);
        this.statusCode = statusCode;
        this.isOperational = true;
        if (code) this.code = code;
        if (details) this.details = details;
        if (exposeMessage) this.exposeMessage = true;
        if (cause) this.cause = cause;
    }
}

module.exports = AppError;
