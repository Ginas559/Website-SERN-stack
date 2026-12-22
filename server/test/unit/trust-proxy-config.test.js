const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv } = require("../helpers/testEnv");

setupTestEnv();

const config = require("../../src/config/config");
const { parseTrustProxy } = config;

describe("Unit: TRUST_PROXY resolution", () => {
    it("defaults to one hop only in production and stays off otherwise", () => {
        assert.equal(parseTrustProxy(undefined, true), 1);
        assert.equal(parseTrustProxy("", true), 1);
        assert.equal(parseTrustProxy(undefined, false), false);
        assert.equal(parseTrustProxy("", false), false);
    });

    it("accepts explicit hop counts and boolean forms", () => {
        assert.equal(parseTrustProxy("true", false), 1);
        assert.equal(parseTrustProxy("2", true), 2);
        assert.equal(parseTrustProxy("0", true), false);
        assert.equal(parseTrustProxy("false", true), false);
        assert.equal(parseTrustProxy(" 1 ", true), 1);
    });

    it("rejects values that would let a client spoof its own IP bucket", () => {
        for (const value of ["-1", "abc", "1.5", "loopback"]) {
            assert.throws(() => parseTrustProxy(value, true), /TRUST_PROXY/);
        }
    });

    it("is off under the test environment so req.ip cannot be forged", () => {
        assert.equal(config.trustProxy, false);
    });
});
