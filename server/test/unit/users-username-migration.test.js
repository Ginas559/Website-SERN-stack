const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { describe, it } = require("node:test");

const migrationName = "042_drop_users_username.sql";
const migrationPath = path.resolve(__dirname, "../../src/migration", migrationName);
const migration = fs.readFileSync(migrationPath, "utf8");
const runnerPath = path.resolve(__dirname, "../../src/migration/migrationRunner.js");
const migrationRunner = fs.readFileSync(runnerPath, "utf8");

describe("Unit: Users username removal migration", () => {
    it("uses a runner-compatible migration filename", () => {
        assert.match(migrationName, /^\d+_.+\.sql$/i);
        assert.equal(fs.existsSync(migrationPath), true);
        assert.ok(migrationRunner.includes("/^\\d+_.+\\.sql$/i"));
    });

    it("throws when dbo.Users does not exist", () => {
        assert.match(migration, /IF OBJECT_ID\(N'dbo\.Users', N'U'\) IS NULL[\s\S]*THROW 51042/);
    });

    it("drops UQ_users_username independently when it exists", () => {
        assert.match(
            migration,
            /IF EXISTS \([\s\S]*FROM sys\.key_constraints[\s\S]*name = N'UQ_users_username'[\s\S]*parent_object_id = OBJECT_ID\(N'dbo\.Users'\)[\s\S]*\)[\s\S]*BEGIN[\s\S]*ALTER TABLE dbo\.Users DROP CONSTRAINT UQ_users_username;[\s\S]*END;/
        );
    });

    it("drops username independently when the column exists", () => {
        assert.match(
            migration,
            /IF COL_LENGTH\(N'dbo\.Users', N'username'\) IS NOT NULL[\s\S]*BEGIN[\s\S]*ALTER TABLE dbo\.Users DROP COLUMN username;[\s\S]*END;/
        );
    });

    it("drops the constraint before the column", () => {
        assert.ok(
            migration.indexOf("ALTER TABLE dbo.Users DROP CONSTRAINT UQ_users_username")
            < migration.indexOf("ALTER TABLE dbo.Users DROP COLUMN username")
        );
    });

    it("does not alter any other table or column", () => {
        assert.doesNotMatch(migration, /DROP TABLE/i);
        assert.doesNotMatch(migration, /ALTER TABLE(?! dbo\.Users)/i);
        assert.doesNotMatch(migration, /DROP COLUMN(?! username)/i);
    });
});
