const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const bookModel = require("../../src/models/bookModel");
const branchModel = require("../../src/models/branchModel");
const aiSearchClient = require("../../src/services/aiSearchClient");
const bookService = require("../../src/services/bookService");

const stubs = createStubManager();

afterEach(() => stubs.restoreAll());

describe("Unit: semantic book search orchestration", () => {
    it("hydrates SQL books in semantic order with their matching scores and filters", async () => {
        let sentToPython;
        let sqlLookup;
        stubs.stub(aiSearchClient, "searchBooks", async (request) => {
            sentToPython = request;
            return [
                { bookId: 12, score: 0.91 },
                { bookId: 34, score: 0.72 },
            ];
        });
        stubs.stub(bookModel, "findClientBooksByIds", async (bookIds, options) => {
            sqlLookup = { bookIds, options };
            return {
                books: [
                    { id: 34, title: "Second ranked", price: 100 },
                    { id: 12, title: "First ranked", price: 200 },
                ],
                total: 2,
                page: 1,
                limit: 2,
                totalPages: 1,
                priceRange: { min: 0, max: 1000 },
            };
        });
        stubs.stub(branchModel, "findDefault", async () => null);

        const result = await bookService.getSemanticClientBooks({
            query: "  backend books  ",
            topK: 2,
            categoryId: 3,
            minPrice: 50,
            maxPrice: 500,
        });

        assert.deepEqual(sentToPython, { query: "backend books", topK: 2 });
        assert.deepEqual(sqlLookup.bookIds, [12, 34]);
        assert.equal(sqlLookup.options.categoryId, 3);
        assert.equal(sqlLookup.options.minPrice, 50);
        assert.equal(sqlLookup.options.maxPrice, 500);
        assert.deepEqual(
            result.books.map(({ id, similarityScore }) => ({ id, similarityScore })),
            [
                { id: 12, similarityScore: 0.91 },
                { id: 34, similarityScore: 0.72 },
            ]
        );
        assert.equal(result.total, 2);
        assert.equal(result.page, 1);
        assert.equal(result.limit, 2);
    });

    it("returns an empty result set when Python returns no candidates", async () => {
        let sqlLookup;
        stubs.stub(aiSearchClient, "searchBooks", async () => []);
        stubs.stub(bookModel, "findClientBooksByIds", async (bookIds) => {
            sqlLookup = bookIds;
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

        const result = await bookService.getSemanticClientBooks({
            query: "backend",
        });

        assert.deepEqual(sqlLookup, []);
        assert.deepEqual(result.books, []);
        assert.equal(result.total, 0);
    });
});
