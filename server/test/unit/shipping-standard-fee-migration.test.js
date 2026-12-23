const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { describe, it } = require("node:test");

const migrationName = "043_delete_shipping_standard_fee_policy.sql";
const migrationPath = path.resolve(__dirname, "../../src/migration", migrationName);
const migration = fs.readFileSync(migrationPath, "utf8");

describe("Unit: shipping standard fee policy migration", () => {
    it("uses a runner-compatible migration filename", () => {
        assert.match(migrationName, /^\d+_.+\.sql$/i);
        assert.equal(fs.existsSync(migrationPath), true);
    });

    it("deletes only the obsolete shipping standard fee policy", () => {
        assert.match(
            migration,
            /DELETE FROM dbo\.store_policies[\s\S]*WHERE policy_key = N'shipping_standard_fee';/
        );
        assert.doesNotMatch(migration, /DELETE FROM dbo\.store_policies[\s\S]*WHERE policy_key\s*<>/i);
    });

    it("skips safely when store_policies does not exist", () => {
        assert.match(migration, /IF OBJECT_ID\(N'dbo\.store_policies', N'U'\) IS NOT NULL/);
    });
});
