const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
    markerPath,
    hasCompletedMarker,
    createCompletedMarker,
    importSnapshotMain,
} = require("../../src/scripts/deploySnapshot");

describe("deploy snapshot import markers", () => {
    let tempDir;

    beforeEach(() => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "deploy-snapshot-"));
    });

    afterEach(() => {
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it("skips import when the fixed marker exists", async () => {
        const markerDir = path.join(tempDir, "markers");
        createCompletedMarker(markerDir);
        let executeCount = 0;

        const imported = await importSnapshotMain({
            markerDir,
            executeImport: async () => {
                executeCount += 1;
            },
        });

        assert.equal(imported, false);
        assert.equal(executeCount, 0);
    });

    it("executes import and creates the fixed marker when it succeeds", async () => {
        const markerDir = path.join(tempDir, "markers");
        let executeCount = 0;

        const imported = await importSnapshotMain({
            markerDir,
            executeImport: async (dryRun) => {
                executeCount += 1;
                assert.equal(dryRun, false);
            },
        });

        assert.equal(imported, true);
        assert.equal(executeCount, 1);
        assert.equal(hasCompletedMarker(markerDir), true);
        assert.equal(path.basename(markerPath(markerDir)), "snapshot-import.done");
        assert.equal(
            fs.readFileSync(markerPath(markerDir), "utf8"),
            "completed\n"
        );
    });

    it("does not create a marker when import fails", async () => {
        const markerDir = path.join(tempDir, "markers");

        await assert.rejects(
            importSnapshotMain({
                markerDir,
                executeImport: async () => {
                    throw new Error("import failed");
                },
            }),
            /import failed/
        );

        assert.equal(hasCompletedMarker(markerDir), false);
    });

    it("does not check or create a marker during dry-run", async () => {
        const markerDir = path.join(tempDir, "markers");
        createCompletedMarker(markerDir);
        let executeCount = 0;
        const dryRunValues = [];

        const imported = await importSnapshotMain({
            dryRun: true,
            markerDir,
            executeImport: async (dryRun) => {
                executeCount += 1;
                dryRunValues.push(dryRun);
            },
        });

        assert.equal(imported, true);
        assert.equal(executeCount, 1);

        fs.rmSync(markerPath(markerDir), { force: true });
        const importedWithoutMarker = await importSnapshotMain({
            dryRun: true,
            markerDir,
            executeImport: async (dryRun) => {
                executeCount += 1;
                dryRunValues.push(dryRun);
            },
        });

        assert.equal(importedWithoutMarker, true);
        assert.equal(executeCount, 2);
        assert.deepEqual(dryRunValues, [true, true]);
        assert.equal(hasCompletedMarker(markerDir), false);
    });
});
