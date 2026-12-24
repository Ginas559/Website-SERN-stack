function errorHandler(error, req, res, next) {
    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
    const isOperational = Boolean(error.isOperational) && statusCode < 500;
    const exposeError = isOperational || error.exposeMessage === true;

    if (!isOperational) {
        console.error({
            method: req.method,
            path: req.originalUrl,
            statusCode,
            error
        });
    }

    if (statusCode === 429) {
        const retryAfterSeconds = Number(error.details?.retryAfterSeconds);
        if (Number.isInteger(retryAfterSeconds) && retryAfterSeconds > 0) {
            res.set("Retry-After", String(retryAfterSeconds));
        }
    }

    const response = {
        message: exposeError ? error.message : "Đã xảy ra lỗi máy chủ."
    };
    if (exposeError && error.code) response.code = error.code;
    if (exposeError && error.details) Object.assign(response, error.details);

    res.status(statusCode).json(response);
}

module.exports = errorHandler;
