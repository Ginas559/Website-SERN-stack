const AppError = require("./AppError");
const { MAX_INT32 } = require("../constants/sqlFragments");

/**
 * Verbatim message shared by every "who am I" guard in the service layer
 * (cartService, wishlistService, userService, orderService).
 */
const INVALID_USER_MESSAGE = "Người dùng không hợp lệ.";

/**
 * Throws the shared 401 guard error when the caller has no usable user id.
 * Mirrors `if (!userId) throw new AppError("Người dùng không hợp lệ.", 401);`.
 *
 * @param {*} id
 * @returns {*} the untouched id when present
 */
function requireUserId(id) {
    if (!id) {
        throw new AppError(INVALID_USER_MESSAGE, 401);
    }
    return id;
}

/**
 * Parses a positive integer id/value and rejects out-of-range numbers.
 *
 * `message` is used verbatim as the user-facing AppError message so every call
 * site keeps its existing wording.
 *
 * @param {*} value raw value to parse
 * @param {string} message exact Vietnamese message to throw
 * @param {{ max?: number, statusCode?: number }} [options]
 * @returns {number} the parsed integer
 */
function validatePositiveInt(value, message = "ID không hợp lệ.", { max = MAX_INT32, statusCode = 400 } = {}) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed > max) {
        throw new AppError(message, statusCode);
    }
    return parsed;
}

module.exports = {
    INVALID_USER_MESSAGE,
    requireUserId,
    validatePositiveInt
};
