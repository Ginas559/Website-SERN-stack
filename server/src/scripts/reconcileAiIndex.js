"use strict";

const path = require("node:path");

async function runReconcile({ pool, sqlClient, client, now = () => new Date(), collect }) {
    if (!collect) {
        collect = require("./exportAiBooks").collectBookSnapshot;
    }
    const snapshot = await collect({ pool, sqlClient, now });

    if (!snapshot.books.length) {
        return { skipped: "no_eligible_books", sourceBookCount: snapshot.source_book_count };
    }

    const report = await client.syncBooks(snapshot.books, { prune: true });
    return {
        skipped: null,
        sourceBookCount: snapshot.source_book_count,
        eligibleBookCount: snapshot.eligible_book_count,
        excludedBookCount: snapshot.excluded_books.length,
        ...report,
    };
}

async function main() {
    require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
    const { sql, connectDB } = require("../config/connectDB");
    const aiIndexClient = require("../services/aiIndexClient");

    const pool = await connectDB();
    try {
        const report = await runReconcile({ pool, sqlClient: sql, client: aiIndexClient });
        console.log(JSON.stringify(report, null, 2));
        if (report.errors && report.errors.length) {
            process.exitCode = 1;
        }
    } finally {
        await pool.close();
    }
}

if (require.main === module) {
    main().catch((error) => {
        const { describeError } = require("../utils/scriptError");
        console.error(`AI index reconcile failed: ${describeError(error)}`);
        process.exitCode = 1;
    });
}

module.exports = { runReconcile };
