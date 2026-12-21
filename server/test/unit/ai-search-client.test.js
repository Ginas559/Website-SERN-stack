const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv } = require("../helpers/testEnv");

setupTestEnv();

const { createAiSearchClient } = require("../../src/services/aiSearchClient");

const validPayload = {
    model: "gemini-embedding-2",
    dimension: 768,
    results: [
        { bookId: 12, score: 0.91 },
        { bookId: 34, score: 0.72 },
    ],
};

function response(status, payload) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => payload,
    };
}

describe("Unit: Python AI search client", () => {
    it("posts query/topK to Python and validates the response", async () => {
        let captured;
        const client = createAiSearchClient({
            baseUrl: "http://127.0.0.1:8001/",
            timeoutMs: 100,
            fetchImpl: async (url, options) => {
                captured = { url, options };
                return response(200, validPayload);
            },
        });

        const results = await client.searchBooks({
            query: "  backend books  ",
            topK: 2,
        });

        assert.equal(captured.url, "http://127.0.0.1:8001/search");
        assert.equal(captured.options.method, "POST");
        assert.equal(captured.options.headers["Content-Type"], "application/json");
        assert.deepEqual(JSON.parse(captured.options.body), {
            query: "  backend books  ",
            topK: 2,
        });
        assert.deepEqual(results, validPayload.results);
    });

    it("maps connection errors and timeouts without exposing upstream details", async () => {
        const unavailable = createAiSearchClient({
            timeoutMs: 100,
            fetchImpl: async () => {
                throw new Error("sensitive upstream detail");
            },
        });
        await assert.rejects(
            unavailable.searchBooks({ query: "backend", topK: 2 }),
            (error) => error.statusCode === 503 &&
                error.code === "AI_SERVICE_UNAVAILABLE" &&
                !error.message.includes("sensitive upstream detail")
        );

        const timeout = createAiSearchClient({
            timeoutMs: 5,
            fetchImpl: (_url, { signal }) => new Promise((resolve, reject) => {
                signal.addEventListener("abort", () => reject(new Error("aborted")), {
                    once: true,
                });
            }),
        });
        await assert.rejects(
            timeout.searchBooks({ query: "backend", topK: 2 }),
            (error) => error.statusCode === 504 && error.code === "AI_SERVICE_TIMEOUT"
        );
    });

    it("maps Python unavailable and upstream failures to safe errors", async () => {
        for (const [status, expectedStatus] of [[503, 503], [502, 502], [422, 502]]) {
            const client = createAiSearchClient({
                timeoutMs: 100,
                fetchImpl: async () => response(status, { detail: "private upstream detail" }),
            });

            await assert.rejects(
                client.searchBooks({ query: "backend", topK: 2 }),
                (error) => error.statusCode === expectedStatus &&
                    !error.message.includes("private upstream detail")
            );
        }
    });

    it("rejects malformed, duplicate, non-finite, and over-limit results", async () => {
        const invalidPayloads = [
            { ...validPayload, dimension: 384 },
            { ...validPayload, results: [{ bookId: 1, score: 0.5 }, { bookId: 1, score: 0.4 }] },
            { ...validPayload, results: [{ bookId: 1, score: Number.NaN }] },
            { ...validPayload, results: [...validPayload.results, { bookId: 56, score: 0.2 }] },
        ];

        for (const payload of invalidPayloads) {
            const client = createAiSearchClient({
                timeoutMs: 100,
                fetchImpl: async () => response(200, payload),
            });

            await assert.rejects(
                client.searchBooks({ query: "backend", topK: 2 }),
                (error) => error.statusCode === 502 &&
                    error.code === "AI_SERVICE_INVALID_RESPONSE"
            );
        }
    });
});
