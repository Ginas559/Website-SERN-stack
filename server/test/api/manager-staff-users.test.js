const { describe, it, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupTestEnv, createStubManager } = require("../helpers/testEnv");

setupTestEnv();

const app = require("../../src/app");
const jwtUtils = require("../../src/utils/jwt");
const userModel = require("../../src/models/userModel");

const stubs = createStubManager();

afterEach(() => {
    stubs.restoreAll();
});

function accessToken(id, role) {
    return jwtUtils.generateAccessToken({ id, email: `${id}@example.com`, role });
}

describe("API: Manager branch-scoped staff listing", () => {
    it("allows only authenticated Managers based on the database role", async () => {
        stubs.stub(userModel, "findStatusById", async (id) => ({
            id,
            role: id === "manager" ? "Manager" : id,
            isDelete: 0,
            isVerified: 1
        }));
        stubs.stub(userModel, "findAllForManager", async () => ({
            users: [],
            total: 0,
            page: 1,
            limit: 10,
            totalPages: 0
        }));

        assert.equal((await request(app).get("/api/users/staff")).status, 401);

        for (const role of ["Employee", "Shipper", "Customer", "Admin"]) {
            const response = await request(app)
                .get("/api/users/staff")
                .set("Authorization", `Bearer ${accessToken(role, role)}`);
            assert.equal(response.status, 403, `${role} must not access the Manager endpoint`);
        }

        const manager = await request(app)
            .get("/api/users/staff")
            .set("Authorization", `Bearer ${accessToken("manager", "Customer")}`);
        assert.equal(manager.status, 200);
    });

    it("uses the authenticated Manager ID and ignores client-supplied branchId", async () => {
        let received;
        stubs.stub(userModel, "findStatusById", async (id) => ({
            id,
            role: "Manager",
            isDelete: 0,
            isVerified: 1
        }));
        stubs.stub(userModel, "findAllForManager", async (managerId, filters) => {
            received = { managerId, filters };
            return {
                users: [{
                    id: "employee-1",
                    username: "staff_employee-1",
                    full_name: "Employee One",
                    email: "employee@example.com",
                    phone_number: "0900000000",
                    role: "Employee",
                    isVerified: 0,
                    createdAt: "2026-01-01",
                    updatedAt: "2026-01-01"
                }],
                total: 1,
                page: 2,
                limit: 1,
                totalPages: 1
            };
        });

        const response = await request(app)
            .get("/api/users/staff?page=2&limit=1&search=employee&branchId=999")
            .set("Authorization", `Bearer ${accessToken("manager-1", "Manager")}`);

        assert.equal(response.status, 200);
        assert.deepEqual(received, {
            managerId: "manager-1",
            filters: { page: 2, limit: 1, search: "employee" }
        });
        assert.deepEqual(response.body, {
            users: [{
                id: "employee-1",
                username: "staff_employee-1",
                full_name: "Employee One",
                email: "employee@example.com",
                phone_number: "0900000000",
                role: "Employee",
                isVerified: 0,
                createdAt: "2026-01-01",
                updatedAt: "2026-01-01"
            }],
            total: 1,
            page: 2,
            limit: 1,
            totalPages: 1
        });
        const serialized = JSON.stringify(response.body);
        for (const sensitiveField of ["cccd", "password", "otp", "token"]) {
            assert.equal(serialized.toLowerCase().includes(sensitiveField), false);
        }
    });

    it("rejects a Manager whose database branch scope is invalid", async () => {
        stubs.stub(userModel, "findStatusById", async (id) => ({
            id,
            role: "Manager",
            isDelete: 0,
            isVerified: 1
        }));
        stubs.stub(userModel, "findAllForManager", async () => null);

        const response = await request(app)
            .get("/api/users/staff")
            .set("Authorization", `Bearer ${accessToken("manager-unassigned", "Manager")}`);

        assert.equal(response.status, 403);
    });
});
