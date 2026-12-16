const AppError = require("./AppError");

/** SQL Server error numbers reused by every write path. */
const SQL_ERROR_NUMBER = Object.freeze({
    DUPLICATE_KEY_ROW: 2601,
    DUPLICATE_KEY: 2627,
    FOREIGN_KEY: 547,
    DEADLOCK: 1205
});

function isDuplicateKeyError(error) {
    return Boolean(error)
        && (error.number === SQL_ERROR_NUMBER.DUPLICATE_KEY_ROW || error.number === SQL_ERROR_NUMBER.DUPLICATE_KEY);
}

function isForeignKeyError(error) {
    return Boolean(error) && error.number === SQL_ERROR_NUMBER.FOREIGN_KEY;
}

function isDeadlockError(error) {
    return Boolean(error) && error.number === SQL_ERROR_NUMBER.DEADLOCK;
}

/**
 * Maps a raw mssql write error onto the AppError the API already returned.
 *
 * The original error is always attached as the AppError cause, and any error
 * number that is not configured is rethrown untouched, exactly like the
 * per-model `handleXxxWriteError` helpers it replaces.
 *
 * @param {Error & {number?: number}} error
 * @param {{
 *   duplicateMsg?: string,
 *   fkMsg?: string,
 *   code?: number,
 *   fkCode?: number,
 *   includeDeadlock?: boolean
 * }} [options] `includeDeadlock` keeps the cart/wishlist behaviour where a 1205
 * deadlock is reported with the same 409 conflict message as a duplicate key.
 */
function handleSqlWriteError(error, {
    duplicateMsg,
    fkMsg,
    code = 409,
    fkCode = 400,
    includeDeadlock = false
} = {}) {
    if (duplicateMsg && (isDuplicateKeyError(error) || (includeDeadlock && isDeadlockError(error)))) {
        throw new AppError(duplicateMsg, code, error);
    }
    if (fkMsg && isForeignKeyError(error)) {
        throw new AppError(fkMsg, fkCode, error);
    }
    throw error;
}

module.exports = {
    SQL_ERROR_NUMBER,
    isDuplicateKeyError,
    isForeignKeyError,
    isDeadlockError,
    handleSqlWriteError
};
