const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { describe, it } = require("node:test");

const migrationName = "045_delete_shipping_max_fee_policy.sql";
const migrationPath = path.resolve(__dirname, "../../src/migration", migrationName);
const migration = fs.readFileSync(migrationPath, "utf8");

describe("Unit: shipping maximum fee policy migration", () => {
    it("uses a new runner-compatible migration number", () => {
        assert.match(migrationName, /^045_.+\.sql$/i);
        assert.match(migrationName, /^\d+_.+\.sql$/i);
        assert.equal(fs.existsSync(migrationPath), true);
    });

    it("deletes only the obsolete maximum-fee policy and skips missing tables", () => {
        assert.match(migration, /IF OBJECT_ID\(N'dbo\.store_policies', N'U'\) IS NOT NULL/);
        assert.match(
            migration,
            /DELETE FROM dbo\.store_policies\s+WHERE policy_key = N'shipping_max_fee';/
        );
        assert.doesNotMatch(migration, /DELETE FROM dbo\.store_policies[\s\S]*WHERE policy_key\s*<>/i);
        assert.doesNotMatch(migration, /UPDATE dbo\.store_policies/i);
    });
});
