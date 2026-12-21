const AppError = require("../utils/AppError");
const {
    pythonAiIndexSyncTimeoutMs,
    pythonAiServiceTimeoutMs,
    pythonAiServiceToken,
    pythonAiServiceUrl,
} = require("../config/config");

const MAX_BOOK_ID = 2147483647;
const MUTATION_STATUSES = new Set(["added", "updated", "unchanged", "removed"]);

function isBookDocument(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    if (!Number.isInteger(value.id) || value.id <= 0 || value.id > MAX_BOOK_ID) return false;
    if (typeof value.title !== "string" || !value.title.trim()) return false;
    if (value.description !== null && typeof value.description !== "string") return false;
    if (value.author !== null && typeof value.author !== "string") return false;
    if (value.publisher !== null && typeof value.publisher !== "string") return false;
    if (
        value.publication_year !== null
        && (!Number.isInteger(value.publication_year)
            || value.publication_year < -32768
            || value.publication_year > 32767)
    ) {
        return false;
    }
    return Array.isArray(value.categories)
        && value.categories.every(
            (category) => category
                && Number.isInteger(category.id)
                && category.id > 0
                && (category.name === undefined || category.name === null || typeof category.name === "string")
        );
}

function isValidCount(value) {
    return Number.isInteger(value) && value >= 0;
}

function isValidMutation(payload) {
    return Boolean(payload)
        && MUTATION_STATUSES.has(payload.status)
        && isValidCount(payload.indexedBooks)
        && (payload.buildId === null || typeof payload.buildId === "string")
        && isValidCount(payload.revision);
}

function isValidSync(payload) {
    return Boolean(payload)
        && ["added", "updated", "unchanged", "removed"].every((key) => isValidCount(payload[key]))
        && Array.isArray(payload.errors)
        && payload.errors.every(
            (error) => error && Number.isInteger(error.bookId) && typeof error.reason === "string"
        )
        && isValidCount(payload.indexedBooks)
        && isValidCount(payload.revision);
}

function isValidState(payload) {
    return Boolean(payload)
        && isValidCount(payload.indexedBooks)
        && isValidCount(payload.revision)
        && payload.fingerprints
        && typeof payload.fingerprints === "object"
        && !Array.isArray(payload.fingerprints)
        && Object.entries(payload.fingerprints).every(
            ([bookId, fingerprint]) => /^\d+$/.test(bookId) && typeof fingerprint === "string"
        );
}

function createAiIndexClient({
    baseUrl = pythonAiServiceUrl,
    timeoutMs = pythonAiServiceTimeoutMs,
    syncTimeoutMs = pythonAiIndexSyncTimeoutMs,
    token = pythonAiServiceToken,
    fetchImpl = global.fetch,
} = {}) {
    async function request(path, { method = "GET", body, validate, context, requestTimeoutMs = timeoutMs }) {
        if (!token) {
            throw new AppError("AI index token is not configured.", 503, undefined, {
                code: "AI_INDEX_TOKEN_MISSING",
            });
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);

        try {
            let response;
            try {
                response = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}${path}`, {
                    method,
                    headers: {
                        Authorization: `Bearer ${token}`,
                        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
                    },
                    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
                    signal: controller.signal,
                });
            } catch {
                throw new AppError(
                    controller.signal.aborted ? `${context} timed out.` : `${context} is unavailable.`,
                    controller.signal.aborted ? 504 : 503,
                    undefined,
                    { code: controller.signal.aborted ? "AI_SERVICE_TIMEOUT" : "AI_SERVICE_UNAVAILABLE" }
                );
            }

            let payload = null;
            try {
                payload = await response.json();
            } catch {
                payload = null;
            }

            if (!response.ok) {
                const detail = payload && typeof payload.detail === "string" ? payload.detail : "";
                throw new AppError(
                    `${context} failed (${response.status})${detail ? `: ${detail}` : "."}`,
                    response.status >= 500 ? 502 : response.status,
                    undefined,
                    { code: "AI_INDEX_WRITE_FAILED", details: { status: response.status } }
                );
            }

            if (!validate(payload)) {
                throw new AppError(
                    `${context} returned an invalid response.`,
                    502,
                    undefined,
                    { code: "AI_SERVICE_INVALID_RESPONSE" }
                );
            }

            return payload;
        } finally {
            clearTimeout(timeout);
        }
    }

    async function upsertBook(book) {
        if (!isBookDocument(book)) {
            throw new AppError("Sách đưa vào index ngữ nghĩa không hợp lệ.", 422, undefined, {
                code: "AI_INDEX_BOOK_INVALID",
            });
        }
        return request("/index/books", {
            method: "POST",
            body: { book },
            validate: isValidMutation,
            context: "AI index upsert",
        });
    }

    async function removeBook(bookId) {
        const id = Number(bookId);
        if (!Number.isInteger(id) || id <= 0 || id > MAX_BOOK_ID) {
            throw new AppError("ID sách không hợp lệ.", 400);
        }
        return request(`/index/books/${id}`, {
            method: "DELETE",
            validate: isValidMutation,
            context: "AI index remove",
        });
    }

    async function syncBooks(books, { prune = false } = {}) {
        if (!Array.isArray(books) || books.length === 0 || !books.every(isBookDocument)) {
            throw new AppError("Danh sách sách đồng bộ index không hợp lệ.", 422, undefined, {
                code: "AI_INDEX_BOOKS_INVALID",
            });
        }
        return request("/index/sync", {
            method: "POST",
            body: { books, prune: Boolean(prune) },
            validate: isValidSync,
            context: "AI index sync",
            requestTimeoutMs: syncTimeoutMs,
        });
    }

    async function getState() {
        return request("/index/state", {
            validate: isValidState,
            context: "AI index state",
        });
    }

    return { upsertBook, removeBook, syncBooks, getState };
}

module.exports = {
    createAiIndexClient,
    isBookDocument,
    ...createAiIndexClient(),
};
