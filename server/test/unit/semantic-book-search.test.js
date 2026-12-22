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

        assert.deepEqual(sentToPython, { query: "backend books", topK: 20 });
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

    it("requests only topK candidates when no post-filter is active", async () => {
        let sentToPython;
        stubs.stub(aiSearchClient, "searchBooks", async (request) => {
            sentToPython = request;
            return [{ bookId: 12, score: 0.9 }];
        });
        stubs.stub(bookModel, "findClientBooksByIds", async () => ({
            books: [{ id: 12, title: "Hit", price: 100 }],
            total: 1,
            page: 1,
            limit: 3,
            totalPages: 1,
            priceRange: { min: 0, max: 1000 },
        }));
        stubs.stub(branchModel, "findDefault", async () => null);

        await bookService.getSemanticClientBooks({ query: "backend", topK: 3 });

        assert.deepEqual(sentToPython, { query: "backend", topK: 3 });
    });

    it("widens the candidate pool for filters and truncates back to topK in rank order", async () => {
        const candidates = Array.from({ length: 20 }, (_, index) => ({
            bookId: 100 + index,
            score: 1 - index / 100,
        }));
        let sentToPython;
        stubs.stub(aiSearchClient, "searchBooks", async (request) => {
            sentToPython = request;
            return candidates;
        });
        stubs.stub(bookModel, "findClientBooksByIds", async (bookIds, options) => {
            assert.equal(bookIds.length, 20);
            assert.equal(options.limit, 20);
            const survivors = [0, 2, 5, 9, 13, 7].map((offset) => ({
                id: 100 + offset,
                title: `Book ${offset}`,
                price: 100,
            }));
            return {
                books: survivors,
                total: survivors.length,
                page: 1,
                limit: 20,
                totalPages: 1,
                priceRange: { min: 0, max: 1000 },
            };
        });
        stubs.stub(branchModel, "findDefault", async () => null);

        const result = await bookService.getSemanticClientBooks({
            query: "backend",
            topK: 5,
            categoryId: 7,
        });

        assert.deepEqual(sentToPython, { query: "backend", topK: 20 });
        assert.deepEqual(
            result.books.map((book) => book.id),
            [100, 102, 105, 107, 109]
        );
        assert.equal(result.books[0].similarityScore, 1);
        assert.equal(result.books.length, 5);
        assert.equal(result.total, 5);
        assert.equal(result.limit, 5);
        assert.equal(result.totalPages, 1);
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
