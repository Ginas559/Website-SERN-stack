"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");

const ACTIVE_INDEX_DIR = path.resolve(__dirname, "../../../ai-data");

const BOOKS_QUERY = `
    SELECT b.id, b.title, b.description, b.author, b.publisher, b.publication_year
    FROM dbo.books AS b
    WHERE b.isDelete = 0
    ORDER BY b.id;
`;

const CATEGORIES_QUERY = `
    SELECT bc.book_id, c.id AS category_id, c.name AS category_name
    FROM dbo.book_categories AS bc
    INNER JOIN dbo.books AS b ON b.id = bc.book_id
    INNER JOIN dbo.categories AS c ON c.id = bc.category_id
    WHERE b.isDelete = 0
      AND c.isDelete = 0
    ORDER BY bc.book_id, c.id;
`;

function assertOutsideDirectory(directoryPath, candidatePath) {
    const relativePath = path.relative(directoryPath, candidatePath);
    const isInsideDirectory = relativePath === ""
        || (relativePath !== ".." && !relativePath.startsWith(`..${path.sep}`) && !path.isAbsolute(relativePath));

    if (isInsideDirectory) {
        throw new Error("Snapshot output must be outside the active AI index directory.");
    }
}

function assertOutputOutsideActiveIndex(outputPath) {
    const resolvedPath = path.resolve(outputPath);
    assertOutsideDirectory(ACTIVE_INDEX_DIR, resolvedPath);
    return resolvedPath;
}

async function resolveSafeOutputPath(outputPath) {
    const resolvedPath = assertOutputOutsideActiveIndex(outputPath);
    let realParent;
    try {
        realParent = await fs.realpath(path.dirname(resolvedPath));
    } catch (error) {
        if (error.code === "ENOENT") {
            throw new Error(
                "Snapshot output parent directory must already exist.",
                { cause: error },
            );
        }
        throw error;
    }

    let realActiveIndex = ACTIVE_INDEX_DIR;
    try {
        realActiveIndex = await fs.realpath(ACTIVE_INDEX_DIR);
    } catch (error) {
        if (error.code !== "ENOENT") {
            throw error;
        }
    }

    const realOutputPath = path.join(realParent, path.basename(resolvedPath));
    assertOutsideDirectory(realActiveIndex, realOutputPath);
    return realOutputPath;
}

function optionalText(value, fieldName) {
    if (value === null || value === undefined) {
        return null;
    }
    if (typeof value !== "string") {
        throw new TypeError(`${fieldName} must be a string or null.`);
    }

    const normalized = value.trim();
    return normalized || null;
}

function positiveSqlId(value, fieldName) {
    if (!Number.isSafeInteger(value) || value <= 0 || value > 2147483647) {
        throw new TypeError(`${fieldName} must be a positive SQL Server int.`);
    }
    return value;
}

function buildBookSnapshot(bookRows, categoryRows, exportedAt = new Date()) {
    if (!Array.isArray(bookRows) || !Array.isArray(categoryRows)) {
        throw new TypeError("SQL query results must be arrays.");
    }

    const activeBookIds = new Set();
    const eligibleBooks = [];
    const excludedBooks = [];

    for (const row of bookRows) {
        const id = positiveSqlId(row.id, "book.id");
        if (activeBookIds.has(id)) {
            throw new Error(`Duplicate book ID in SQL snapshot: ${id}.`);
        }
        activeBookIds.add(id);

        const title = optionalText(row.title, "book.title");
        if (!title) {
            excludedBooks.push({ id, reason: "missing_title" });
            continue;
        }

        const year = row.publication_year ?? null;
        if (year !== null && (!Number.isInteger(year) || year < -32768 || year > 32767)) {
            throw new TypeError(`Invalid publication_year for book ID ${id}.`);
        }

        eligibleBooks.push({
            id,
            title,
            description: optionalText(row.description, "book.description"),
            author: optionalText(row.author, "book.author"),
            publisher: optionalText(row.publisher, "book.publisher"),
            publication_year: year,
            categories: [],
        });
    }

    const eligibleById = new Map(eligibleBooks.map((book) => [book.id, book]));
    const categoriesByBook = new Map();

    for (const row of categoryRows) {
        const bookId = positiveSqlId(row.book_id, "category.book_id");
        if (!activeBookIds.has(bookId)) {
            throw new Error(`Category row references unknown active book ID ${bookId}.`);
        }
        if (!eligibleById.has(bookId)) {
            continue;
        }

        const categoryId = positiveSqlId(row.category_id, "category.id");
        const name = optionalText(row.category_name, "category.name");
        if (!name) {
            continue;
        }

        let categories = categoriesByBook.get(bookId);
        if (!categories) {
            categories = new Map();
            categoriesByBook.set(bookId, categories);
        }
        categories.set(categoryId, { id: categoryId, name });
    }

    for (const book of eligibleBooks) {
        const categories = categoriesByBook.get(book.id);
        if (categories) {
            book.categories = [...categories.values()]
                .sort((left, right) => left.id - right.id);
        }
    }

    return {
        schema_version: 1,
        exported_at: exportedAt.toISOString(),
        source: {
            table: "dbo.books",
            active_filter: "isDelete = 0",
        },
        source_book_count: bookRows.length,
        eligible_book_count: eligibleBooks.length,
        excluded_books: excludedBooks,
        books: eligibleBooks.sort((left, right) => left.id - right.id),
    };
}

async function collectBookSnapshot({ pool, sqlClient, now = () => new Date() }) {
    if (!pool || !sqlClient) {
        throw new TypeError("pool and sqlClient are required.");
    }
    if (!sqlClient.ISOLATION_LEVEL || sqlClient.ISOLATION_LEVEL.SNAPSHOT === undefined) {
        throw new Error("The SQL client does not support SNAPSHOT isolation.");
    }

    const transaction = new sqlClient.Transaction(pool);
    let transactionStarted = false;

    try {
        await transaction.begin(sqlClient.ISOLATION_LEVEL.SNAPSHOT);
        transactionStarted = true;

        const booksResult = await new sqlClient.Request(transaction).query(BOOKS_QUERY);
        const categoriesResult = await new sqlClient.Request(transaction).query(CATEGORIES_QUERY);
        const snapshot = buildBookSnapshot(
            booksResult.recordset,
            categoriesResult.recordset,
            now(),
        );

        await transaction.commit();
        transactionStarted = false;
        return snapshot;
    } catch (error) {
        if (transactionStarted) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                throw new AggregateError(
                    [error, rollbackError],
                    "AI book snapshot export failed and the SQL transaction could not be rolled back.",
                    { cause: rollbackError },
                );
            }
        }
        throw error;
    }
}

async function exportBookSnapshot({ pool, outputPath, sqlClient, now = () => new Date() }) {
    if (!outputPath) {
        throw new TypeError("outputPath is required.");
    }

    const resolvedOutputPath = await resolveSafeOutputPath(outputPath);
    const snapshot = await collectBookSnapshot({ pool, sqlClient, now });

    await fs.writeFile(
        resolvedOutputPath,
        `${JSON.stringify(snapshot, null, 2)}\n`,
        { encoding: "utf8", flag: "wx" },
    );
    return snapshot;
}

async function main() {
    const outputPath = process.argv[2];
    if (!outputPath) {
        throw new Error("Usage: node src/scripts/exportAiBooks.js <snapshot-output.json>");
    }

    require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
    const { sql, connectDB } = require("../config/connectDB");
    const pool = await connectDB();
    try {
        const snapshot = await exportBookSnapshot({ pool, outputPath, sqlClient: sql });
        console.log(`Exported ${snapshot.eligible_book_count} eligible books.`);
    } finally {
        await pool.close();
    }
}

if (require.main === module) {
    main().catch((error) => {
        const { describeError } = require("../utils/scriptError");
        console.error(`AI book snapshot export failed: ${describeError(error)}`);
        process.exitCode = 1;
    });
}

module.exports = {
    BOOKS_QUERY,
    CATEGORIES_QUERY,
    assertOutputOutsideActiveIndex,
    buildBookSnapshot,
    collectBookSnapshot,
    exportBookSnapshot,
};
