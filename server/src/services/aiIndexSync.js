const { aiIndexSyncEnabled } = require("../config/config");
const bookModel = require("../models/bookModel");
const aiIndexClient = require("./aiIndexClient");
// buildBookSnapshot là chỗ duy nhất định nghĩa "sách đủ điều kiện index"
// (thiếu title thì loại, category dedupe + sort) nên tái dùng thay vì viết lại.
const { buildBookSnapshot } = require("../scripts/exportAiBooks");

const DEFAULT_DELAY_MS = 5000;
const DEFAULT_MAX_ATTEMPTS = 3;

function createAiIndexSync({
    client = aiIndexClient,
    model = bookModel,
    buildSnapshot = buildBookSnapshot,
    enabled = aiIndexSyncEnabled,
    delayMs = Number(process.env.AI_INDEX_SYNC_DELAY_MS || DEFAULT_DELAY_MS),
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
    logger = console,
} = {}) {
    const pending = new Map();
    let timer = null;
    let running = null;

    function schedule() {
        if (timer) return;
        timer = setTimeout(() => {
            timer = null;
            flush().catch(() => {});
        }, Number.isSafeInteger(delayMs) && delayMs >= 0 ? delayMs : DEFAULT_DELAY_MS);
        if (typeof timer.unref === "function") timer.unref();
    }

    function markBookDirty(id) {
        if (!enabled) return false;
        const bookId = Number(id);
        if (!Number.isInteger(bookId) || bookId <= 0) return false;
        if (!pending.has(bookId)) pending.set(bookId, 0);
        schedule();
        return true;
    }

    function retry(ids, previousAttempts) {
        let dropped = 0;
        for (const bookId of ids) {
            const attempts = (previousAttempts.get(bookId) ?? 0) + 1;
            if (attempts > maxAttempts) {
                pending.delete(bookId);
                dropped += 1;
                continue;
            }
            pending.set(bookId, attempts);
        }
        if (pending.size) schedule();
        return dropped;
    }

    async function applyTo(bookIds) {
        const summary = { upserted: 0, removed: 0, failed: [] };
        if (!bookIds.length) return summary;

        const { bookRows, categoryRows } = await model.findAiRowsByIds(bookIds);
        const found = new Map(bookRows.map((row) => [Number(row.id), row]));
        const activeRows = bookRows.filter((row) => !row.isDelete);
        const activeIds = new Set(activeRows.map((row) => Number(row.id)));

        const snapshot = buildSnapshot(
            activeRows,
            categoryRows.filter((row) => activeIds.has(Number(row.book_id))),
        );

        const removedIds = [
            ...bookIds.filter((id) => !found.has(id) || found.get(id).isDelete),
            ...snapshot.excluded_books.map((entry) => entry.id),
        ];

        for (const book of snapshot.books) {
            try {
                await client.upsertBook(book);
                summary.upserted += 1;
            } catch (error) {
                summary.failed.push({ bookId: book.id, message: error.message });
            }
        }

        for (const bookId of removedIds) {
            try {
                await client.removeBook(bookId);
                summary.removed += 1;
            } catch (error) {
                if (error.details?.status === 404 || error.details?.status === 422) continue;
                summary.failed.push({ bookId, message: error.message });
            }
        }

        return summary;
    }

    async function flush() {
        if (running) return running;

        const ids = [...pending.keys()];
        if (!ids.length) return { attempted: 0, upserted: 0, removed: 0, failed: [] };
        const previousAttempts = new Map(pending);
        for (const bookId of ids) pending.delete(bookId);

        running = (async () => {
            let summary;
            try {
                summary = await applyTo(ids);
            } catch (error) {
                summary = {
                    upserted: 0,
                    removed: 0,
                    failed: ids.map((bookId) => ({ bookId, message: error.message })),
                };
            }

            const retryable = summary.failed.map((entry) => entry.bookId);
            const dropped = retry(retryable, previousAttempts);
            if (dropped) {
                logger.error("AI index sync gave up on some books; run the reconcile script.", {
                    dropped,
                });
            }
            return { attempted: ids.length, ...summary };
        })();

        try {
            return await running;
        } finally {
            running = null;
        }
    }

    return {
        markBookDirty,
        flush,
        pendingCount: () => pending.size,
        isEnabled: () => Boolean(enabled),
    };
}

const defaultSync = createAiIndexSync();

module.exports = {
    createAiIndexSync,
    markBookDirty: defaultSync.markBookDirty,
    flush: defaultSync.flush,
    pendingCount: defaultSync.pendingCount,
};
