const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { describe, it } = require("node:test");

const migrationName = "044_ensure_shipping_per_km_fee_policy.sql";
const migrationPath = path.resolve(__dirname, "../../src/migration", migrationName);
const migration = fs.readFileSync(migrationPath, "utf8");

describe("Unit: shipping per-kilometer policy migration", () => {
    it("uses the next runner-compatible migration number", () => {
        assert.match(migrationName, /^044_.+\.sql$/i);
        assert.match(migrationName, /^\d+_.+\.sql$/i);
        assert.equal(fs.existsSync(migrationPath), true);
    });

    it("inserts the default rate only when the policy row is missing", () => {
        assert.match(migration, /IF OBJECT_ID\(N'dbo\.store_policies', N'U'\) IS NOT NULL/);
        assert.match(migration, /NOT EXISTS\s*\([\s\S]*policy_key = N'shipping_per_km_fee'/);
        assert.match(migration, /N'shipping_per_km_fee',\s*N'5000'/);
        assert.doesNotMatch(migration, /\bUPDATE\b|\bDELETE\b/i);
    });
});
