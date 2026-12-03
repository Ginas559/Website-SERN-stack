const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const readSource = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

test("auth route exclusions are preserved", () => {
    const routeSource = readSource("src/routes/authRoutes.js");

    assert.doesNotMatch(routeSource, /registrationRateLimiter/);
    assert.doesNotMatch(routeSource, /emailOtpRateLimiter/);
    assert.doesNotMatch(routeSource, /emailOtpResendRateLimiter/);
    assert.doesNotMatch(routeSource, /loginRateLimiter/);
    assert.match(routeSource, /changePasswordRateLimiter/);
    assert.match(routeSource, /refreshRateLimiter/);

    const registerRoute = routeSource.slice(routeSource.indexOf('router.post("/register"'), routeSource.indexOf('router.post("/verify-email"'));
    assert.doesNotMatch(registerRoute, /RateLimiter/);
});

test("change password middleware runs after protect and validation", () => {
    const routeSource = readSource("src/routes/authRoutes.js");
    const fullRoute = routeSource.slice(routeSource.indexOf('router.post("/change-password"'), routeSource.indexOf("module.exports"));
    assert.ok(fullRoute.indexOf("protect") < fullRoute.indexOf("validate"));
    assert.ok(fullRoute.indexOf("validate") < fullRoute.indexOf("changePasswordRateLimiter"));
    assert.ok(fullRoute.indexOf("changePasswordRateLimiter") < fullRoute.indexOf("controller.changePassword"));
});

test("rate limit scopes and limits are centralized", () => {
    const configSource = readSource("src/config/config.js");
    assert.match(configSource, /loginFailedLimit:\s*5/);
    assert.match(configSource, /loginFailedWindowMs:\s*15\s*\*\s*60\s*\*\s*1000/);
    assert.match(configSource, /changePasswordLimit:\s*5/);
    assert.match(configSource, /changePasswordWindowMs:\s*15\s*\*\s*60\s*\*\s*1000/);
    assert.match(configSource, /forgotPasswordLimit:\s*5/);
    assert.match(configSource, /forgotPasswordWindowMs:\s*60\s*\*\s*60\s*\*\s*1000/);

    const modelSource = readSource("src/models/userModel.js");
    assert.match(modelSource, /Scope = @scope AND Identifier = @identifier/);
    assert.match(modelSource, /UPDLOCK, HOLDLOCK/);
    assert.match(modelSource, /SERIALIZABLE/);
    assert.doesNotMatch(modelSource, /MERGE\s+dbo\.AuthRateLimitCounters/i);
});

test("counter migration has unique composite key and expiry index", () => {
    const migration = readSource("src/migration/023_create_auth_rate_limit_counters.sql");
    assert.match(migration, /PRIMARY KEY\s*\(Scope,\s*Identifier\)/i);
    assert.match(migration, /CREATE INDEX IX_AuthRateLimitCounters_ExpiresAt/i);
});

test("email OTP resend and verify code remains intact", () => {
    const serviceSource = readSource("src/services/authService.js");
    const modelSource = readSource("src/models/userModel.js");

    assert.match(serviceSource, /Number\(currentOtp\.IsExpired\) !== 1/);
    assert.match(modelSource, /recordIncorrectEmailOtpAttempt/);
    assert.match(modelSource, /FailedAttempts = FailedAttempts \+ 1/);
    assert.match(modelSource, /LockedUntil/);
});
