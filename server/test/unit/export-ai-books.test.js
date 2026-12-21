"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
    BOOKS_QUERY,
    CATEGORIES_QUERY,
    assertOutputOutsideActiveIndex,
    buildBookSnapshot,
    exportBookSnapshot,
} = require("../../src/scripts/exportAiBooks");

function createSqlClient({ bookRows, categoryRows, failOnCategories = false }) {
    const state = {
        isolationLevel: null,
        queries: [],
        committed: false,
        rollbackCount: 0,
    };

    class Transaction {
        async begin(isolationLevel) {
            state.isolationLevel = isolationLevel;
        }

        async commit() {
            state.committed = true;
        }

        async rollback() {
            state.rollbackCount += 1;
        }
    }

    class Request {
        async query(queryText) {
            state.queries.push(queryText);
            if (queryText === BOOKS_QUERY) {
                return { recordset: bookRows };
            }
            if (queryText === CATEGORIES_QUERY) {
                if (failOnCategories) {
                    throw new Error("mock category query failed");
                }
                return { recordset: categoryRows };
            }
            throw new Error("Unexpected SQL query.");
        }
    }

    return {
        client: {
            ISOLATION_LEVEL: { SNAPSHOT: 5 },
            Transaction,
            Request,
        },
        state,
    };
}

test("snapshot keeps SQL IDs, filters invalid titles, and groups categories without book duplication", () => {
    const snapshot = buildBookSnapshot(
        [
            {
                id: 21,
                title: "  Sách tiếng Việt  ",
                description: null,
                author: null,
                publisher: " Nhà xuất bản ",
                publication_year: 2020,
            },
            {
                id: 22,
                title: "   ",
                description: "ignored",
                author: null,
                publisher: null,
                publication_year: null,
            },
        ],
        [
            { book_id: 21, category_id: 7, category_name: "Lịch sử" },
            { book_id: 21, category_id: 7, category_name: "Lịch sử" },
            { book_id: 21, category_id: 3, category_name: "Tâm lý" },
            { book_id: 22, category_id: 8, category_name: "Không xuất" },
        ],
        new Date("2026-01-02T03:04:05.000Z"),
    );

    assert.equal(snapshot.eligible_book_count, 1);
    assert.deepEqual(snapshot.excluded_books, [{ id: 22, reason: "missing_title" }]);
    assert.equal(snapshot.books[0].id, 21);
    assert.equal(snapshot.books[0].title, "Sách tiếng Việt");
    assert.equal(snapshot.books[0].description, null);
    assert.equal(snapshot.books[0].author, null);
    assert.deepEqual(snapshot.books[0].categories, [
        { id: 3, name: "Tâm lý" },
        { id: 7, name: "Lịch sử" },
    ]);
});

test("export uses snapshot isolation and only SELECT queries, then writes a new snapshot file", async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ai-books-export-"));
    const outputPath = path.join(directory, "snapshot.json");
    const { client, state } = createSqlClient({
        bookRows: [
            {
                id: 9,
                title: "Dune",
                description: "A story",
                author: "Author",
                publisher: null,
                publication_year: null,
            },
        ],
        categoryRows: [{ book_id: 9, category_id: 4, category_name: "Fiction" }],
    });

    try {
        const snapshot = await exportBookSnapshot({
            pool: {},
            outputPath,
            sqlClient: client,
            now: () => new Date("2026-01-02T03:04:05.000Z"),
        });
        const written = JSON.parse(await fs.readFile(outputPath, "utf8"));

        assert.equal(snapshot.books[0].id, 9);
        assert.deepEqual(written, snapshot);
        assert.equal(state.isolationLevel, 5);
        assert.equal(state.committed, true);
        assert.equal(state.rollbackCount, 0);
        assert.equal(state.queries.length, 2);
        assert.match(state.queries[0], /WHERE b\.isDelete = 0/);
        assert.match(state.queries[1], /c\.isDelete = 0/);
        assert.doesNotMatch(state.queries.join("\n"), /quantity\s*[><=]/i);
        assert.ok(state.queries.every((queryText) => /^\s*SELECT\b/i.test(queryText)));
    } finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
});

test("duplicate source IDs are rejected", () => {
    assert.throws(
        () => buildBookSnapshot(
            [
                { id: 5, title: "One" },
                { id: 5, title: "Two" },
            ],
            [],
        ),
        /Duplicate book ID/,
    );
});

test("failed SQL export rolls back and does not create a snapshot", async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ai-books-export-fail-"));
    const outputPath = path.join(directory, "snapshot.json");
    const { client, state } = createSqlClient({
        bookRows: [{ id: 8, title: "Title" }],
        categoryRows: [],
        failOnCategories: true,
    });

    try {
        await assert.rejects(
            exportBookSnapshot({ pool: {}, outputPath, sqlClient: client }),
            /mock category query failed/,
        );
        assert.equal(state.rollbackCount, 1);
        await assert.rejects(fs.access(outputPath), { code: "ENOENT" });
    } finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
});

test("snapshot output cannot target the active index directory", () => {
    const activeIndexChild = path.resolve(__dirname, "../../../ai-data/staging/snapshot.json");
    assert.throws(
        () => assertOutputOutsideActiveIndex(activeIndexChild),
        /outside the active AI index directory/,
    );
});
