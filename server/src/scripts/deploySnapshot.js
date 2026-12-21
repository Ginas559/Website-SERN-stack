/**
 * Moves the demo dataset between databases through gzip JSON files in
 * src/scripts/deploySnapshot/, so the deployed database can be filled offline.
 *
 *   export  dumps the connected database (run where the demo data lives)
 *   import  writes the snapshot into the connected database without deleting
 *           anything: rows are matched by natural key, matched rows are refreshed
 *           for catalog tables and left alone for transactional ones, missing rows
 *           are inserted, and snapshot ids are remapped to the ids the target
 *           database assigns so foreign keys stay intact. Refreshing a matched row
 *           only writes non-null snapshot values, never its createdAt/updatedAt, and
 *           never a Manager for a branch that already has one, so target-only data is
 *           neither blanked nor displaced.
 *
 * Usage: node src/scripts/deploySnapshot.js export [--dir=<snapshotDir>]
 *        node src/scripts/deploySnapshot.js import [--dry-run] [--update-all]
 *            [--dir=<snapshotDir>] [--skip-tables=Table,Table] [--no-resync]
 */
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });

const { sql, connectDB } = require("../config/connectDB");

const lockResource = "WebsiteSERN:importDeploySnapshot";
const lockTimeoutMs = 15000;

class SnapshotError extends Error {
    constructor(message) {
        super(message);
        this.name = "SnapshotError";
    }
}

function getDatabaseErrorCode(error) {
    return error.number || error.code || "unexpected error";
}

const argv = process.argv.slice(2);
const MODE = argv.find((a) => !a.startsWith("--"));
const has = (name) => argv.includes(`--${name}`);
const val = (name) => {
    const hit = argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : null;
};

const DRY_RUN = has("dry-run");
const UPDATE_ALL = has("update-all");
const SNAPSHOT_DIR = path.resolve(val("dir") || path.join(__dirname, "deploySnapshot"));
const SKIP_TABLES = new Set((val("skip-tables") || "").split(",").map((s) => s.trim()).filter(Boolean));
const RESYNC_STOCK = !has("no-resync");

/**
 * Export order follows the foreign keys and is also the import order; the importer
 * remaps every foreign id listed by sys.foreign_keys on the target. "keys" is the
 * natural key used to find the equivalent row already present in the target
 * database. "onMatch: skip" keeps user and order history untouched.
 */
const SPECS = [
    { table: "branches", pk: "id", keys: ["code"] },
    { table: "categories", pk: "id", keys: ["name"] },
    {
        table: "Users", pk: "id", keys: ["email"],
        noUpdate: ["password", "verificationToken", "resetPasswordExpiresAt", "resetPasswordUsedAt", "createdAt"]
    },
    { table: "store_policies", pk: "id", keys: ["policy_key"] },
    { table: "books", pk: "id", keys: ["isbn"] },
    { table: "book_categories", pk: null, keys: ["book_id", "category_id"], onMatch: "skip" },
    { table: "branch_inventory", pk: null, keys: ["branch_id", "book_id"] },
    { table: "discounts", pk: "id", keys: ["code"] },
    { table: "flash_sales", pk: "id", keys: ["name"] },
    { table: "flash_sale_books", pk: null, keys: ["flash_sale_id", "book_id"], onMatch: "skip" },
    {
        table: "orders", pk: "id", keys: ["id"], onMatch: "skip",
        jsonIds: { ghn_info: { path: ["branchSnapshot", "id"], table: "branches" } }
    },
    { table: "order_details", pk: null, keys: ["order_id", "book_id"], onMatch: "skip" },
    { table: "order_assignments", pk: "id", keys: ["order_id", "shipper_id"], onMatch: "skip" },
    {
        table: "comments", pk: "id", keys: ["user_id", "book_id", "rate", "value", "parent_id"], replyPass: true
    },
    { table: "CommunityPosts", pk: "id", keys: ["user_id", "topic", "created_at"] },
    { table: "CommunityPostLikes", pk: null, keys: ["post_id", "user_id"], onMatch: "skip" },
    { table: "CommunityPostComments", pk: "id", keys: ["post_id", "user_id", "created_at"], onMatch: "skip" },
    { table: "carts", pk: "id", keys: ["user_id"], onMatch: "skip" },
    { table: "cart_details", pk: null, keys: ["cart_id", "book_id"] },
    { table: "wishlists", pk: "id", keys: ["user_id"], onMatch: "skip" },
    { table: "wishlist_books", pk: null, keys: ["wishlist_id", "book_id"], onMatch: "skip" },
    { table: "Notifications", pk: "id", keys: ["user_id", "dedupe_key"], onMatch: "skip" }
];

/** Keeps the feed and history readable when the files are inspected by hand. */
const ORDER_BY = {
    Users: "role, username",
    comments: "parent_id, id",
    CommunityPosts: "id",
    CommunityPostComments: "id",
    Notifications: "id",
    orders: "createdAt"
};

const INT_TYPES = new Set(["int", "smallint", "tinyint"]);
const NUM_TYPES = new Set(["decimal", "numeric", "money", "smallmoney", "float", "real", "bigint"]);
const DATE_TYPES = new Set(["date", "datetime", "datetime2", "smalldatetime", "datetimeoffset"]);
const SKIP_TYPES = new Set(["timestamp", "hierarchyid", "geography", "geometry"]);
const DUPLICATE_ERRORS = new Set([2627, 2601]);

/** Existing rows keep their own audit timestamps; only inserted rows take snapshot dates. */
const NO_REFRESH = new Set(["createdAt", "updatedAt"]);

const pad = (n, w) => String(n).padStart(w, "0");
const naive = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)} `
    + `${pad(d.getUTCHours(), 2)}:${pad(d.getUTCMinutes(), 2)}:${pad(d.getUTCSeconds(), 2)}.${pad(d.getUTCMilliseconds(), 3)}`;

/**
 * Date columns are stored as the naive text in the database (the driver reads naive
 * values as UTC parts), so writing that text keeps the import independent of the
 * timezone of whichever machine runs it. A replacer cannot do this because
 * Date.toJSON runs first. Sub-millisecond digits are dropped.
 */
function datesToText(rows) {
    return rows.map((row) => {
        let copy = null;
        for (const [key, value] of Object.entries(row)) {
            if (value instanceof Date) {
                copy = copy || { ...row };
                copy[key] = naive(value);
            }
        }
        return copy || row;
    });
}

/** Snapshot dates are the naive text stored in the database; a stray ISO instant is read back in UTC parts. */
function dateText(value, dateOnly) {
    let text = value instanceof Date ? naive(value) : String(value).trim();
    if (/(Z|[+-]\d{2}:?\d{2})$/.test(text)) {
        const parsed = new Date(text);
        if (!Number.isNaN(parsed.getTime())) text = naive(parsed);
    }
    text = text.replace("T", " ");
    return dateOnly ? text.slice(0, 10) : text;
}

const snapshotCache = new Map();
function readSnapshot(table) {
    if (snapshotCache.has(table)) return snapshotCache.get(table);
    const packed = path.join(SNAPSHOT_DIR, `${table}.json.gz`);
    const plain = path.join(SNAPSHOT_DIR, `${table}.json`);
    const file = fs.existsSync(packed) ? packed : fs.existsSync(plain) ? plain : null;
    if (!file) return null;
    const raw = file.endsWith(".gz") ? zlib.gunzipSync(fs.readFileSync(file)).toString("utf8") : fs.readFileSync(file, "utf8");
    const rows = JSON.parse(raw).rows;
    snapshotCache.set(table, rows);
    return rows;
}

async function describeTable(transaction, table) {
    const r = await new sql.Request(transaction).query(`SELECT c.name, ty.name AS type, c.max_length, c.is_identity, c.is_computed
        FROM sys.columns c
        JOIN sys.types ty ON ty.user_type_id = c.user_type_id AND ty.is_user_defined = 0
        WHERE c.object_id = OBJECT_ID(N'dbo.${table}')
        ORDER BY c.column_id`);
    if (!r.recordset.length) return null;
    const columns = new Map();
    for (const c of r.recordset) {
        const date = DATE_TYPES.has(c.type);
        columns.set(c.name, {
            name: c.name,
            type: c.type,
            identity: !!c.is_identity,
            computed: !!c.is_computed,
            date,
            numeric: NUM_TYPES.has(c.type) && !date,
            intish: INT_TYPES.has(c.type),
            big: c.type === "bigint",
            bit: c.type === "bit",
            guid: c.type === "uniqueidentifier",
            unsupported: SKIP_TYPES.has(c.type)
        });
    }
    return columns;
}

/** Text and date params go over the wire as unbounded nvarchar; declared lengths
 *  smaller than the value break the TDS stream. Dates are CAST in the statement. */
function paramType(col) {
    if (col.big) return sql.BigInt;
    if (col.intish) return sql.Int;
    if (col.numeric) return sql.Float;
    if (col.bit) return sql.Bit;
    if (col.guid) return sql.UniqueIdentifier;
    return sql.NVarChar;
}

function cleanValue(col, value) {
    if (value === null || value === undefined || value === "") {
        return value === "" && !col.numeric && !col.date ? "" : null;
    }
    if (col.date) return dateText(value, col.type === "date");
    if (col.bit) return value === 0 || value === false || value === "0" ? 0 : 1;
    if (col.numeric) {
        const n = typeof value === "number" ? value : Number(value);
        return Number.isFinite(n) ? n : null;
    }
    if (col.guid) return String(value);
    return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** Same shape for snapshot rows and target rows so natural keys compare equal. */
function keyOf(row, keys, columns) {
    return keys.map((k) => {
        const col = columns.get(k);
        if (!col) return "\u0001missing";
        const v = cleanValue(col, row[k]);
        return v === null ? "\u0000null" : String(v);
    }).join("\u0001");
}

function expression(col, param) {
    if (col.date) return `CAST(${param} AS ${col.type === "date" ? "date" : "datetime2"})`;
    return param;
}

/**
 * Datetime keys are compared as a one millisecond window because the snapshot
 * keeps three fractional digits while datetime2 can hold seven.
 */
function whereParts(keys, row, columns) {
    const parts = [];
    const params = [];
    keys.forEach((k, i) => {
        const col = columns.get(k);
        const value = cleanValue(col, row[k]);
        if (value === null) {
            parts.push(`[${k}] IS NULL`);
            return;
        }
        const name = `w${i}_${k}`;
        params.push([name, { type: paramType(col), value }]);
        if (!col.date) {
            parts.push(`[${k}] = @${name}`);
            return;
        }
        const day = col.type === "date";
        const cast = `CAST(@${name} AS ${day ? "date" : "datetime2"})`;
        parts.push(`[${k}] >= ${cast} AND [${k}] < DATEADD(${day ? "day" : "millisecond"}, 1, ${cast})`);
    });
    return { sql: parts.join(" AND "), params };
}

function bind(request, params) {
    for (const [name, p] of params) request.input(name, p.type, p.value);
    return request;
}

const schemaCache = new Map();
async function schemaOf(transaction, table) {
    if (!schemaCache.has(table)) schemaCache.set(table, await describeTable(transaction, table));
    return schemaCache.get(table);
}

/* ------------------------------------------------------------------- export */

async function exportSnapshot() {
    const pool = await connectDB();
    try {
        const meta = { exportedAt: new Date().toISOString(), database: process.env.DB_NAME, tables: {} };
        fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
        console.log(`exporting ${process.env.DB_NAME} -> ${SNAPSHOT_DIR}\n`);

        let totalRows = 0;
        let totalBytes = 0;
        for (const spec of SPECS) {
            const table = spec.table;
            const exists = await pool.request().query(
                `SELECT COUNT(*) n FROM sys.tables WHERE name = N'${table}'`
            );
            if (!exists.recordset[0].n) {
                console.warn(`${table.padEnd(22)} table not found, skipped`);
                continue;
            }
            const rows = await pool.request().query(
                `SELECT * FROM dbo.[${table}] ORDER BY ${ORDER_BY[table] || "1"}`
            ).then((r) => datesToText(r.recordset));

            const payload = JSON.stringify({ table, rowCount: rows.length, rows });
            const packed = zlib.gzipSync(payload, { level: 9 });
            fs.writeFileSync(path.join(SNAPSHOT_DIR, `${table}.json.gz`), packed);
            fs.rmSync(path.join(SNAPSHOT_DIR, `${table}.json`), { force: true });
            meta.tables[table] = { rowCount: rows.length, bytes: Buffer.byteLength(payload), gzipped: packed.length };
            totalRows += rows.length;
            totalBytes += packed.length;
            console.log(`${table.padEnd(22)} ${String(rows.length).padStart(5)} rows  ${(packed.length / 1024).toFixed(1)} KB gz`);
        }

        fs.writeFileSync(path.join(SNAPSHOT_DIR, "_meta.json"), JSON.stringify(meta, null, 1));
        console.log(`\n${totalRows} rows -> ${SNAPSHOT_DIR} (${(totalBytes / 1024 / 1024).toFixed(2)} MB gz)`);
    } finally {
        await pool.close();
    }
}

/* ------------------------------------------------------------------- import */

async function importSnapshotMain() {
    if (!fs.existsSync(SNAPSHOT_DIR)) throw new SnapshotError(`snapshot directory not found: ${SNAPSHOT_DIR}`);
    const meta = JSON.parse(fs.readFileSync(path.join(SNAPSHOT_DIR, "_meta.json"), "utf8"));
    const pool = await connectDB();
    try {
        const target = await new sql.Request(pool)
            .query("SELECT DB_NAME() AS db, @@SERVERNAME AS srv").then((r) => r.recordset[0]);

        console.log(`snapshot ${Object.keys(meta.tables || {}).length} tables, ${meta.exportedAt} from ${meta.database}`);
        console.log(`target   ${target.db} on ${target.srv}${DRY_RUN ? "   [dry run: rolled back]" : ""}\n`);

        await importSnapshot(pool, target);
    } finally {
        await pool.close();
    }
}

async function importSnapshot(pool, target) {
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    const maps = {};
    const touchedBooks = new Set();
    const stats = [];
    const problems = [];

    try {
        await acquireImportLock(transaction);
        const present = SPECS.filter((spec) => !SKIP_TABLES.has(spec.table) && readSnapshot(spec.table));
        const skipped = SPECS.filter((spec) => SKIP_TABLES.has(spec.table)).map((spec) => spec.table);
        if (skipped.length) console.log(`skipped by request: ${skipped.join(", ")}\n`);
        const fks = await loadForeignKeys(transaction);
        await preflightSchema(transaction, present, fks);

        const sequence = present.map((spec) => spec.table);
        const outOfOrder = [];
        for (const spec of present) {
            for (const [column, refTable] of Object.entries(fks[spec.table] || {})) {
                const at = sequence.indexOf(refTable);
                if (at === -1 || at === sequence.indexOf(spec.table)) continue;
                if (at > sequence.indexOf(spec.table)) {
                    outOfOrder.push(`${spec.table}.${column} -> ${refTable}`);
                }
            }
        }
        if (outOfOrder.length) {
            throw new SnapshotError(`import order cannot satisfy these foreign keys: ${[...new Set(outOfOrder)].join(", ")}`);
        }
        for (const spec of present) maps[spec.table] = maps[spec.table] || {};

        for (const spec of present) {
            const rows = readSnapshot(spec.table);
            const columns = await schemaOf(transaction, spec.table);
            const pk = spec.pk ? columns.get(spec.pk) : null;

            /* One read per table: natural key -> target primary key. */
            const select = [...new Set([...(pk ? [pk.name] : []), ...spec.keys])];
            const found = await new sql.Request(transaction)
                .query(`SELECT ${select.map((c) => `[${c}]`).join(", ")} FROM dbo.[${spec.table}]`);
            const existing = new Map(found.recordset.map((row) => [keyOf(row, spec.keys, columns), pk ? row[pk.name] : true]));

            const order = spec.replyPass
                ? [...rows.filter((r) => !r.parent_id), ...rows.filter((r) => r.parent_id)]
                : rows;
            const updatable = [...columns.values()]
                .filter((c) => !c.computed && !c.unsupported && c.name !== spec.pk
                    && !NO_REFRESH.has(c.name) && !(spec.noUpdate || []).includes(c.name))
                .map((c) => c.name);

            const tally = { table: spec.table, rows: rows.length, inserted: 0, updated: 0, kept: 0, blocked: 0, conflict: 0 };
            maps[spec.table] = maps[spec.table] || {};

            for (const raw of order) {
                const row = resolveFk(spec, raw, maps, problems, fks[spec.table]);
                const key = keyOf(row, spec.keys, columns);
                const hit = existing.get(key);

                if (hit !== undefined) {
                    if (pk) maps[spec.table][raw[pk.name]] = hit === true ? raw[pk.name] : hit;
                    if (spec.table === "books" && pk) touchedBooks.add(hit === true ? raw[pk.name] : hit);
                    const refresh = (spec.onMatch !== "skip" || UPDATE_ALL) && updatable.length;
                    if (refresh) await applyUpdate(transaction, spec, columns, row, updatable, tally);
                    else tally.kept += 1;
                    continue;
                }

                if (row.__missing && row.__missing.length) {
                    tally.blocked += 1;
                    continue;
                }
                const insertedId = await insertRow(transaction, spec, columns, row, tally, problems);
                if (insertedId === undefined) continue;
                existing.set(key, pk ? insertedId : true);
                if (pk) {
                    maps[spec.table][raw[pk.name]] = insertedId;
                    if (spec.table === "books") touchedBooks.add(insertedId);
                }
            }

            stats.push(tally);
            const note = tally.blocked ? `  ! ${tally.blocked} blocked` : "";
            const clash = tally.conflict ? `  * ${tally.conflict} key clash reused` : "";
            console.log(`${spec.table.padEnd(22)} ${String(rows.length).padStart(5)} rows  +${tally.inserted} new  ~${tally.updated} refreshed  =${tally.kept} kept${note}${clash}`);
        }

        if (RESYNC_STOCK && touchedBooks.size) await resyncStock(transaction, touchedBooks, stats);

        if (DRY_RUN) {
            await transaction.rollback();
            console.log("\ndry run finished, rolled back - nothing was written");
        } else {
            await transaction.commit();
            console.log(`\ncommitted to ${target.db}`);
        }

        const sum = (f) => stats.reduce((a, s) => a + (s[f] || 0), 0);
        console.log(`inserted ${sum("inserted")}, refreshed ${sum("updated")}, kept ${sum("kept")}, blocked ${sum("blocked")}, key clashes ${sum("conflict")}`);
        if (problems.length) {
            console.log(`\n${problems.length} note(s):`);
            for (const p of [...new Set(problems)].slice(0, 25)) console.log(`  ${p}`);
        }
    } catch (error) {
        try {
            await transaction.rollback();
            console.error("\nrolled back: no partial data written");
        } catch (rollbackError) {
            console.error(`\nimport rollback failed (${getDatabaseErrorCode(rollbackError)}).`);
        }
        throw error;
    }
}

async function acquireImportLock(transaction) {
    const result = await new sql.Request(transaction)
        .input("resource", sql.NVarChar(255), lockResource)
        .input("lockTimeout", sql.Int, lockTimeoutMs)
        .query(`DECLARE @lockResult INT;
            EXEC @lockResult = sys.sp_getapplock
                @Resource = @resource,
                @LockMode = N'Exclusive',
                @LockOwner = N'Transaction',
                @LockTimeout = @lockTimeout;
            SELECT @lockResult AS LockResult;`);

    const lockResult = Number(result.recordset[0].LockResult);
    if (!Number.isInteger(lockResult) || lockResult < 0) {
        throw new SnapshotError(`could not acquire the snapshot import lock (sp_getapplock result ${lockResult}); another import is running`);
    }
}

/** Lists every schema gap at once instead of failing halfway through the import. */
async function preflightSchema(transaction, specs, fks) {
    const gaps = [];
    for (const spec of specs) {
        const columns = await schemaOf(transaction, spec.table);
        if (!columns) {
            gaps.push(`dbo.${spec.table} (table missing)`);
            continue;
        }
        for (const column of [spec.pk, ...spec.keys, ...Object.keys(fks[spec.table] || {})]) {
            if (column && !columns.has(column)) gaps.push(`dbo.${spec.table}.${column}`);
        }
    }
    if (gaps.length) {
        throw new SnapshotError(`target schema is not ready for this snapshot: ${gaps.join(", ")} - run npm run migration:run first`);
    }
}

/** Foreign keys as declared on the target: { table: { column: referencedTable } }. */
async function loadForeignKeys(transaction) {
    const r = await new sql.Request(transaction).query(`
        SELECT tp.name AS parent, cf.name AS parent_col, tr.name AS ref_table
        FROM sys.foreign_keys fk
        JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
        JOIN sys.tables tp ON tp.object_id = fk.parent_object_id
        JOIN sys.columns cf ON cf.object_id = fkc.parent_object_id AND cf.column_id = fkc.parent_column_id
        JOIN sys.tables tr ON tr.object_id = fk.referenced_object_id
    `);
    const out = {};
    for (const x of r.recordset) (out[x.parent] ||= {})[x.parent_col] = x.ref_table;
    return out;
}

/** Replace snapshot foreign ids with target ids; keep the original when unknown. */
function resolveFk(spec, raw, maps, problems, fk) {
    const row = { ...raw };
    if (fk) {
        for (const [column, refTable] of Object.entries(fk)) {
            if (!(refTable in maps)) continue;
            if (row[column] === null || row[column] === undefined) continue;
            const mapped = maps[refTable][row[column]];
            if (mapped === undefined) {
                row.__missing = row.__missing || [];
                row.__missing.push(column);
                problems.push(`${spec.table}: ${column}=${row[column]} has no imported ${refTable} row`);
            } else {
                row[column] = mapped;
            }
        }
    }
    if (spec.jsonIds) {
        for (const [column, rule] of Object.entries(spec.jsonIds)) {
            if (typeof row[column] !== "string" || !row[column].startsWith("{")) continue;
            let parsed;
            try { parsed = JSON.parse(row[column]); } catch { continue; }
            let node = parsed;
            for (const part of rule.path.slice(0, -1)) node = node && node[part];
            const leaf = rule.path[rule.path.length - 1];
            if (!node || node[leaf] === undefined || node[leaf] === null) continue;
            const mapped = maps[rule.table] ? maps[rule.table][node[leaf]] : undefined;
            if (mapped !== undefined && mapped !== node[leaf]) {
                node[leaf] = mapped;
                row[column] = JSON.stringify(parsed);
            }
        }
    }
    return row;
}

async function applyUpdate(transaction, spec, columns, row, updatable, tally) {
    const changed = [];
    for (const name of updatable) {
        if (!(name in row)) continue;
        const col = columns.get(name);
        const param = { type: paramType(col), value: cleanValue(col, row[name]) };
        if (param.value !== null) changed.push([name, param]);
    }
    if (!changed.length) { tally.kept += 1; return; }
    const where = whereParts(spec.keys, row, columns);
    const request = bind(new sql.Request(transaction), where.params);
    const assignments = changed.map(([name, param]) => {
        request.input("u_" + name, param.type, param.value);
        return "[" + name + "] = " + expression(columns.get(name), "@u_" + name);
    });
    const sqlText = "UPDATE dbo.[" + spec.table + "] SET " + assignments.join(", ")
        + " WHERE " + where.sql;
    const r = await request.query(sqlText);
    if (r.rowsAffected[0]) tally.updated += 1;
    else tally.kept += 1;
}

async function insertRow(transaction, spec, columns, row, tally, problems) {
    const cols = [];
    const values = [];
    const params = [];
    for (const [name, value] of Object.entries(row)) {
        if (name === "__missing") continue;
        const col = columns.get(name);
        if (!col || col.computed || col.unsupported) continue;
        if (col.identity && name === spec.pk) continue;
        cols.push(`[${name}]`);
        values.push(expression(col, `@v_${name}`));
        params.push([`v_${name}`, { type: paramType(col), value: cleanValue(col, value) }]);
    }
    const pk = spec.pk ? columns.get(spec.pk) : null;
    const returning = pk && pk.identity ? ` OUTPUT INSERTED.[${pk.name}]` : "";
    const request = bind(new sql.Request(transaction), params);
    try {
        const r = await request.query(
            `INSERT INTO dbo.[${spec.table}] (${cols.join(", ")})${returning} VALUES (${values.join(", ")})`
        );
        tally.inserted += 1;
        if (pk && pk.identity) return r.recordset[0][pk.name];
        return pk ? row[pk.name] : true;
    } catch (error) {
        if (DUPLICATE_ERRORS.has(error.number)) {
            const where = whereParts(spec.keys, row, columns);
            const found = pk ? await bind(new sql.Request(transaction), where.params)
                .query(`SELECT TOP 1 [${pk.name}] id FROM dbo.[${spec.table}] WHERE ${where.sql}`) : null;
            const hitId = found && found.recordset.length ? found.recordset[0].id : undefined;
            if (hitId === undefined) {
                /* A different unique key collided (e.g. one live Manager per branch);
                   keep the target row and report the snapshot row as blocked. */
                tally.blocked += 1;
                const described = spec.keys.map((k) => `${k}=${row[k]}`).join(", ");
                problems.push(`${spec.table}: blocked ${described} - ${error.message.split("\n")[0]}`);
                return undefined;
            }
            tally.conflict += 1;
            return hitId;
        }
        throw new Error(`${spec.table}: ${error.message.split("\n")[0]}`, { cause: error });
    }
}

async function resyncStock(transaction, bookIds, stats) {
    const tally = { table: "books.quantity", rows: bookIds.size, inserted: 0, updated: 0, kept: 0, blocked: 0, conflict: 0 };
    const ids = [...bookIds].map(Number).filter(Number.isFinite);
    for (let i = 0; i < ids.length; i += 500) {
        const r = await new sql.Request(transaction).query(`UPDATE b SET quantity = s.total_qty
            FROM dbo.books b CROSS APPLY (
                SELECT COALESCE(SUM(bi.quantity), 0) AS total_qty
                FROM dbo.branch_inventory bi
                JOIN dbo.branches br ON br.id = bi.branch_id AND br.isDelete = 0 AND br.is_active = 1
                WHERE bi.book_id = b.id
            ) s WHERE b.id IN (${ids.slice(i, i + 500).join(",")})`);
        tally.updated += r.rowsAffected[0];
    }
    stats.push(tally);
    console.log(`${tally.table.padEnd(22)} ${String(tally.rows).padStart(5)} rows  ~${tally.updated} totals rebuilt from branch_inventory`);
}

/* --------------------------------------------------------------------- main */

async function run() {
    if (MODE === "export") return exportSnapshot();
    if (MODE === "import") return importSnapshotMain();
    throw new SnapshotError(
        `mode "${MODE || ""}" is not supported - use export or import (see the header of ${path.basename(__filename)})`
    );
}

if (require.main === module) {
    run().catch((error) => {
        console.error(`Snapshot ${MODE || "script"} failed: ${error.message}`);
        process.exitCode = 1;
    });
}

module.exports = { SPECS, exportSnapshot, importSnapshotMain };
