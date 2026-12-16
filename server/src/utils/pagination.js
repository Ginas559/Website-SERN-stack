const AppError = require("./AppError");
const { MAX_INT32 } = require("../constants/sqlFragments");

/** Raw values treated as "not supplied" and replaced by the default. */
const DEFAULT_SENTINELS = Object.freeze([undefined, null, ""]);

function resolveRawValue(raw, sentinels, fallback) {
    return sentinels.includes(raw) ? fallback : Number(raw);
}

/**
 * Normalizes `{ page, limit }` into `{ page, limit, offset }`.
 *
 * Two modes exist because the current call sites genuinely differ:
 * - `mode: "clamp"`  silently coerces bad input (services/models that never threw).
 * - `mode: "throw"`  rejects bad input with a 400 AppError using the caller's message.
 *
 * Every option below exists to keep one specific call site byte-compatible; the
 * defaults match the most common shape (page 1, limit 10, max 100, throws 400).
 *
 * @param {{page?: *, limit?: *}} [input]
 * @param {{
 *   defaultPage?: number,
 *   defaultLimit?: number,
 *   maxLimit?: number,
 *   maxPage?: number|((limit: number) => number),
 *   mode?: "throw"|"clamp",
 *   pageMessage?: string,
 *   limitMessage?: string,
 *   pageSentinels?: *[],
 *   limitSentinels?: *[],
 *   limitFirst?: boolean
 * }} [options]
 * @returns {{page: number, limit: number, offset: number}}
 */
function normalizePagination({ page, limit } = {}, {
    defaultPage = 1,
    defaultLimit = 10,
    maxLimit = 100,
    maxPage = MAX_INT32,
    mode = "throw",
    pageMessage = "Số trang không hợp lệ.",
    limitMessage = "Số lượng mỗi trang phải là số nguyên từ 1 đến 100.",
    pageSentinels = DEFAULT_SENTINELS,
    limitSentinels = DEFAULT_SENTINELS,
    limitFirst = false
} = {}) {
    if (mode === "clamp") {
        const safePage = Math.max(1, Number(page) || defaultPage);
        const safeLimit = Math.max(1, Math.min(maxLimit, Number(limit) || defaultLimit));
        return { page: safePage, limit: safeLimit, offset: (safePage - 1) * safeLimit };
    }

    const safePage = resolveRawValue(page, pageSentinels, defaultPage);
    const safeLimit = resolveRawValue(limit, limitSentinels, defaultLimit);
    const pageCeiling = typeof maxPage === "function" ? maxPage(safeLimit) : maxPage;

    const assertLimit = () => {
        if (!Number.isInteger(safeLimit) || safeLimit < 1 || safeLimit > maxLimit) {
            throw new AppError(limitMessage, 400);
        }
    };
    const assertPage = () => {
        if (!Number.isInteger(safePage) || safePage < 1 || safePage > pageCeiling) {
            throw new AppError(pageMessage, 400);
        }
    };

    if (limitFirst) {
        assertLimit();
        assertPage();
    } else {
        assertPage();
        assertLimit();
    }

    return { page: safePage, limit: safeLimit, offset: (safePage - 1) * safeLimit };
}

/**
 * Builds the paged envelope returned by the list models.
 *
 * @param {*[]} rows
 * @param {number} total
 * @param {number} page
 * @param {number} limit
 * @param {{rowsKey?: string, minTotalPages?: number}} [options] `minTotalPages: 1`
 * reproduces the `Math.ceil(total / limit) || 1` sites, `0` (default) reproduces the
 * sites that return `0` for an empty result set.
 */
function buildPage(rows, total, page, limit, { rowsKey = "data", minTotalPages = 0 } = {}) {
    return {
        [rowsKey]: rows,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || minTotalPages
    };
}

module.exports = {
    DEFAULT_SENTINELS,
    normalizePagination,
    buildPage
};
