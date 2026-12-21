const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setupTestEnv } = require("../helpers/testEnv");

setupTestEnv();

const { buildChildEnv, pythonBinary, readFileKeys, SHADOWING } = require("../../src/scripts/serveAiService");

describe("Unit: AI service launcher environment", () => {
    it("drops only the variables that outrank .env.ai", () => {
        const { env, cleared } = buildChildEnv({
            GEMINI_API_KEY: "gateway-key",
            GOOGLE_GEMINI_BASE_URL: "http://127.0.0.1:9999",
            GOOGLE_API_KEY: "",
            AI_INTERNAL_TOKEN: "shared-secret",
            PATH: "/usr/bin",
        });

        assert.deepEqual(cleared.sort(), ["GEMINI_API_KEY", "GOOGLE_GEMINI_BASE_URL"]);
        assert.equal(env.GEMINI_API_KEY, undefined);
        assert.equal(env.GOOGLE_GEMINI_BASE_URL, undefined);
        assert.equal(env.AI_INTERNAL_TOKEN, "shared-secret");
        assert.equal(env.PATH, "/usr/bin");
    });

    it("reports nothing to clear when the shell is already clean", () => {
        const { env, cleared } = buildChildEnv({ AI_INTERNAL_TOKEN: "shared-secret" });

        assert.deepEqual(cleared, []);
        assert.equal(env.AI_INTERNAL_TOKEN, "shared-secret");
        for (const name of SHADOWING) {
            assert.equal(env[name], undefined);
        }
    });

    it("does not mutate the caller environment", () => {
        const original = { GEMINI_API_KEY: "gateway-key" };
        buildChildEnv(original);

        assert.deepEqual(original, { GEMINI_API_KEY: "gateway-key" });
    });

    it("reads key=value lines from the gitignored env file", () => {
        const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "aienv-")), ".env.ai");
        fs.writeFileSync(file, "# comment\r\nGEMINI_API_KEY = abc123 \r\nAI_INTERNAL_TOKEN=tok\n");

        assert.deepEqual(readFileKeys(file), { GEMINI_API_KEY: "abc123", AI_INTERNAL_TOKEN: "tok" });
    });

    it("treats a missing env file as no keys instead of throwing", () => {
        assert.deepEqual(readFileKeys(path.join(os.tmpdir(), "definitely-absent.env.ai")), {});
    });

    it("finds no interpreter when the virtualenv is absent", () => {
        assert.equal(pythonBinary(fs.mkdtempSync(path.join(os.tmpdir(), "novenv-"))), undefined);
    });
});
