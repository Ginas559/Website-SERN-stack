const AppError = require("../utils/AppError");
const {
    pythonAiServiceTimeoutMs,
    pythonAiServiceUrl,
} = require("../config/config");

const MODEL_NAME = "gemini-embedding-2";
const VECTOR_DIMENSION = 768;
const MAX_BOOK_ID = 2147483647;

function isValidSearchResponse(payload, topK) {
    if (
        !payload ||
        typeof payload !== "object" ||
        Array.isArray(payload) ||
        payload.model !== MODEL_NAME ||
        payload.dimension !== VECTOR_DIMENSION ||
        !Array.isArray(payload.results) ||
        payload.results.length > topK
    ) {
        return false;
    }

    const bookIds = new Set();
    return payload.results.every((result) => {
        if (
            !result ||
            typeof result !== "object" ||
            !Number.isInteger(result.bookId) ||
            result.bookId <= 0 ||
            result.bookId > MAX_BOOK_ID ||
            typeof result.score !== "number" ||
            !Number.isFinite(result.score) ||
            bookIds.has(result.bookId)
        ) {
            return false;
        }
        bookIds.add(result.bookId);
        return true;
    });
}

function createAiSearchClient({
    baseUrl = pythonAiServiceUrl,
    timeoutMs = pythonAiServiceTimeoutMs,
    fetchImpl = global.fetch,
} = {}) {
    async function searchBooks({ query, topK }) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);

        try {
            let response;
            try {
                response = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/search`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ query, topK }),
                    signal: controller.signal,
                });
            } catch {
                if (controller.signal.aborted) {
                    throw new AppError(
                        "Semantic search timed out.",
                        504,
                        undefined,
                        { code: "AI_SERVICE_TIMEOUT" }
                    );
                }
                throw new AppError(
                    "Semantic search service is unavailable.",
                    503,
                    undefined,
                    { code: "AI_SERVICE_UNAVAILABLE" }
                );
            }

            if (!response.ok) {
                const statusCode = response.status === 503 ? 503 : 502;
                const code = response.status === 503
                    ? "AI_SERVICE_UNAVAILABLE"
                    : "AI_SERVICE_ERROR";
                throw new AppError(
                    statusCode === 503
                        ? "Semantic search service is unavailable."
                        : "Semantic search provider failed.",
                    statusCode,
                    undefined,
                    { code }
                );
            }

            let payload;
            try {
                payload = await response.json();
            } catch {
                if (controller.signal.aborted) {
                    throw new AppError(
                        "Semantic search timed out.",
                        504,
                        undefined,
                        { code: "AI_SERVICE_TIMEOUT" }
                    );
                }
                throw new AppError(
                    "Semantic search service returned an invalid response.",
                    502,
                    undefined,
                    { code: "AI_SERVICE_INVALID_RESPONSE" }
                );
            }

            if (!isValidSearchResponse(payload, topK)) {
                throw new AppError(
                    "Semantic search service returned an invalid response.",
                    502,
                    undefined,
                    { code: "AI_SERVICE_INVALID_RESPONSE" }
                );
            }

            return payload.results;
        } finally {
            clearTimeout(timeout);
        }
    }

    return { searchBooks };
}

module.exports = {
    ...createAiSearchClient(),
    createAiSearchClient,
};
