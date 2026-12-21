const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const aiSearchClient = require("../../src/services/aiSearchClient");
const bookModel = require("../../src/models/bookModel");
const branchModel = require("../../src/models/branchModel");
const bookService = require("../../src/services/bookService");

const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

function listen(handler) {
    const server = http.createServer(handler);
    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const address = server.address();
            resolve({
                server,
                baseUrl: `http://127.0.0.1:${address.port}`,
            });
        });
    });
}

function close(server) {
    return new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
    });
}

function validPayload(results) {
    return {
        model: "gemini-embedding-2",
        dimension: 768,
        results,
    };
}

function jsonResponse(response, status, payload) {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(payload));
}

async function withLocalClient(baseUrl, timeoutMs, callback) {
    const client = aiSearchClient.createAiSearchClient({
        baseUrl,
        timeoutMs,
        fetchImpl: global.fetch,
    });
    stubs.stub(aiSearchClient, "searchBooks", client.searchBooks);
    await callback();
}

describe("Integration: Node backend to local AI service", () => {
    it("uses the local AI HTTP contract and preserves semantic rank", async () => {
        let receivedRequest;
        const local = await listen((request, response) => {
            let body = "";
            request.on("data", (chunk) => {
                body += chunk;
            });
            request.on("end", () => {
                receivedRequest = {
                    method: request.method,
                    url: request.url,
                    body: JSON.parse(body),
                };
                jsonResponse(response, 200, validPayload([
                    { bookId: 12, score: 0.91 },
                    { bookId: 34, score: 0.72 },
                ]));
            });
        });

        try {
            stubs.stub(bookModel, "findClientBooksByIds", async (bookIds) => {
                assert.deepEqual(bookIds, [12, 34]);
                return {
                    books: [
                        { id: 34, title: "Second", price: 100 },
                        { id: 12, title: "First", price: 200 },
                    ],
                    total: 2,
                    page: 1,
                    limit: 2,
                    totalPages: 1,
                    priceRange: { min: 0, max: 500 },
                };
            });
            stubs.stub(branchModel, "findDefault", async () => null);

            await withLocalClient(local.baseUrl, 200, async () => {
                const result = await bookService.getSemanticClientBooks({
                    query: "backend books",
                    topK: 2,
                });

                assert.deepEqual(receivedRequest, {
                    method: "POST",
                    url: "/search",
                    body: { query: "backend books", topK: 2 },
                });
                assert.deepEqual(
                    result.books.map(({ id, similarityScore }) => ({ id, similarityScore })),
                    [
                        { id: 12, similarityScore: 0.91 },
                        { id: 34, similarityScore: 0.72 },
                    ]
                );
            });
        } finally {
            await close(local.server);
        }
    });

    it("maps timeout, connection failure, and invalid response to controlled errors", async () => {
        const timeoutLocal = await listen((_request, response) => {
            setTimeout(() => jsonResponse(response, 200, validPayload([])), 50);
        });

        try {
            await withLocalClient(timeoutLocal.baseUrl, 5, async () => {
                await assert.rejects(
                    bookService.getSemanticClientBooks({ query: "timeout", topK: 5 }),
                    (error) => error.statusCode === 504 && error.code === "AI_SERVICE_TIMEOUT"
                );
            });
        } finally {
            await close(timeoutLocal.server);
        }

        const closedLocal = await listen((_request, _response) => {});
        const closedUrl = closedLocal.baseUrl;
        await close(closedLocal.server);
        await withLocalClient(closedUrl, 100, async () => {
            await assert.rejects(
                bookService.getSemanticClientBooks({ query: "connection", topK: 5 }),
                (error) => error.statusCode === 503 &&
                    error.code === "AI_SERVICE_UNAVAILABLE"
            );
        });

        const invalidLocal = await listen((_request, response) => {
            jsonResponse(response, 200, {
                model: "gemini-embedding-2",
                dimension: 384,
                results: [],
            });
        });
        try {
            await withLocalClient(invalidLocal.baseUrl, 100, async () => {
                await assert.rejects(
                    bookService.getSemanticClientBooks({ query: "invalid", topK: 5 }),
                    (error) => error.statusCode === 502 &&
                        error.code === "AI_SERVICE_INVALID_RESPONSE"
                );
            });
        } finally {
            await close(invalidLocal.server);
        }
    });

    it("returns empty results without silently falling back", async () => {
        const emptyLocal = await listen((_request, response) => {
            jsonResponse(response, 200, validPayload([]));
        });

        try {
            stubs.stub(bookModel, "findClientBooksByIds", async (bookIds) => {
                assert.deepEqual(bookIds, []);
                return {
                    books: [],
                    total: 0,
                    page: 1,
                    limit: 5,
                    totalPages: 1,
                    priceRange: { min: 0, max: 500000 },
                };
            });
            stubs.stub(branchModel, "findDefault", async () => null);

            await withLocalClient(emptyLocal.baseUrl, 100, async () => {
                const result = await bookService.getSemanticClientBooks({
                    query: "no candidates",
                });
                assert.deepEqual(result.books, []);
                assert.equal(result.total, 0);
            });
        } finally {
            await close(emptyLocal.server);
        }
    });
});
