const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const userModel = require("../../src/models/userModel");
const stubs = createStubManager();

describe("Unit: pending user model writes", () => {
    it("stores staff role, CCCD and unverified state with its OTP in one transaction", async () => {
        const queries = [];
        const transactionState = { committed: false, rolledBack: false };
        const fakePool = {};
        let failOtpInsert = false;

        class FakeTransaction {
            async begin() {}
            async commit() {
                transactionState.committed = true;
            }
            async rollback() {
                transactionState.rolledBack = true;
            }
        }

        class FakeRequest {
            constructor() {
                this.inputs = {};
            }
            input(name, type, value) {
                this.inputs[name] = value;
                return this;
            }
            async query(query) {
                queries.push({ query, inputs: this.inputs });
                if (query.includes("FROM dbo.branches WITH (UPDLOCK, HOLDLOCK)")) {
                    return { recordset: [{ id: this.inputs.branchId, is_active: 1 }] };
                }
                if (query.includes("SELECT TOP 1 role, branch_id, isVerified, isDelete")) {
                    return { recordset: [{ role: "Employee", branch_id: 12, isVerified: false, isDelete: false }] };
                }
                if (query.includes("SELECT TOP 1 role, branch_id")) {
                    return { recordset: [{ role: "Employee", branch_id: 12 }] };
                }
                if (failOtpInsert && query.includes("INSERT INTO dbo.EmailVerificationOtps")) {
                    throw new Error("OTP insert failed");
                }
                if (query.includes("INSERT INTO dbo.Users")) {
                    return {
                        recordset: [{
                            id: this.inputs.id,
                            username: this.inputs.username,
                            email: this.inputs.email,
                            role: this.inputs.role || "Customer",
                            isVerified: 0
                        }]
                    };
                }
                if (query.includes("UPDATE otp")) {
                    return { recordset: [{ UserId: this.inputs.userId }], rowsAffected: [1] };
                }
                if (query.includes("UPDATE dbo.Users")) {
                    return { recordset: [], rowsAffected: [1] };
                }
                return { recordset: [], rowsAffected: [1] };
            }
        }

        stubs.stub(sql, "connect", async () => fakePool);
        stubs.stub(sql, "Transaction", FakeTransaction);
        stubs.stub(sql, "Request", FakeRequest);

        try {
            const result = await userModel.createPendingUserWithEmailOtp({
                id: "staff-id",
                username: "staff_staff-id",
                fullName: "Staff User",
                email: "staff@example.com",
                phone: "0900000000",
                address: "Long An",
                passwordHash: "bcrypt-hash",
                otpHash: Buffer.alloc(32, 7),
                expiresAt: new Date(Date.now() + 60_000),
                role: "Employee",
                cccd: "012345678901",
                branchId: 12
            });

            const userInsert = queries.find(({ query }) => query.includes("INSERT INTO dbo.Users"));
            const otpInsert = queries.find(({ query }) => query.includes("INSERT INTO dbo.EmailVerificationOtps"));
            assert.ok(userInsert);
            assert.ok(otpInsert);
            assert.match(userInsert.query, /role, cccd, branch_id, isVerified/);
            assert.match(userInsert.query, /@role, @cccd, @branchId, 0\)/);
            assert.equal(userInsert.inputs.role, "Employee");
            assert.equal(userInsert.inputs.cccd, "012345678901");
            assert.equal(userInsert.inputs.branchId, 12);
            assert.equal(otpInsert.inputs.userId, "staff-id");
            assert.equal(result.isVerified, 0);
            assert.equal(Object.prototype.hasOwnProperty.call(result, "cccd"), false);
            assert.equal(transactionState.committed, true);
            assert.equal(transactionState.rolledBack, false);

            queries.length = 0;
            transactionState.committed = false;
            const otpWasConsumed = await userModel.consumeEmailOtpAndVerifyUser("staff-id", Buffer.alloc(32, 7));
            const verificationUpdate = queries.find(({ query }) => query.includes("UPDATE dbo.Users"));
            assert.equal(otpWasConsumed, true);
            assert.ok(verificationUpdate);
            assert.match(verificationUpdate.query, /SET isVerified = 1/);
            assert.doesNotMatch(verificationUpdate.query, /branch_id\s*=/i);
            assert.equal(transactionState.committed, true);

            queries.length = 0;
            await userModel.createPendingUserWithEmailOtp({
                id: "customer-id",
                username: "customer",
                fullName: "Customer User",
                email: "customer@example.com",
                phone: "0900000001",
                address: "Long An",
                passwordHash: "bcrypt-hash",
                otpHash: Buffer.alloc(32, 8),
                expiresAt: new Date(Date.now() + 60_000)
            });
            const customerInsert = queries.find(({ query }) => query.includes("INSERT INTO dbo.Users"));
            const customerInsertColumns = customerInsert.query.slice(0, customerInsert.query.indexOf("OUTPUT"));
            assert.match(customerInsertColumns, /INSERT INTO dbo\.Users \(id, username, full_name, email, phone_number, \[address\], \[password\]\)/);
            assert.doesNotMatch(customerInsertColumns, /cccd|isVerified/i);

            transactionState.committed = false;
            transactionState.rolledBack = false;
            failOtpInsert = true;
            await assert.rejects(() => userModel.createPendingUserWithEmailOtp({
                id: "staff-failure",
                username: "staff_staff-failure",
                fullName: "Staff User",
                email: "staff-failure@example.com",
                phone: "0900000002",
                address: "Long An",
                passwordHash: "bcrypt-hash",
                otpHash: Buffer.alloc(32, 9),
                expiresAt: new Date(Date.now() + 60_000),
                role: "Manager",
                cccd: "112345678901",
                branchId: 12
            }), /OTP insert failed/);
            assert.equal(transactionState.committed, false);
            assert.equal(transactionState.rolledBack, true);
        } finally {
            stubs.restoreAll();
        }
    });
});
