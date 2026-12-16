const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { setupTestEnv } = require("../helpers/testEnv");

setupTestEnv();

const { sql } = require("../../src/config/connectDB");
const {
    BootstrapError,
    getAdminConfiguration,
    assertDatabaseConfiguration,
    bootstrapAdmin,
} = require("../../src/scripts/bootstrapAdmin");

const MANAGED_ENV_KEYS = [
    "BOOTSTRAP_ADMIN_USERNAME",
    "BOOTSTRAP_ADMIN_FULL_NAME",
    "BOOTSTRAP_ADMIN_EMAIL",
    "BOOTSTRAP_ADMIN_PASSWORD",
    "BOOTSTRAP_ADMIN_PHONE",
    "BOOTSTRAP_ADMIN_ADDRESS",
    "DB_SERVER",
    "DB_NAME",
    "DB_USER",
    "DB_PASSWORD",
];

let savedEnv = {};
let originalTransaction;
let originalRequest;

beforeEach(() => {
    savedEnv = {};
    for (const key of MANAGED_ENV_KEYS) {
        savedEnv[key] = process.env[key];
    }
    originalTransaction = sql.Transaction;
    originalRequest = sql.Request;
});

afterEach(() => {
    for (const key of MANAGED_ENV_KEYS) {
        if (savedEnv[key] === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = savedEnv[key];
        }
    }
    sql.Transaction = originalTransaction;
    sql.Request = originalRequest;
});

function setValidAdminEnv() {
    process.env.BOOTSTRAP_ADMIN_USERNAME = "  rootadmin  ";
    process.env.BOOTSTRAP_ADMIN_FULL_NAME = "  Quản Trị Viên  ";
    process.env.BOOTSTRAP_ADMIN_EMAIL = "  Admin@Bookstore.VN  ";
    process.env.BOOTSTRAP_ADMIN_PASSWORD = "StrongPassword1";
    process.env.BOOTSTRAP_ADMIN_PHONE = "0901234567";
    process.env.BOOTSTRAP_ADMIN_ADDRESS = "1 Võ Văn Ngân, Thủ Đức";
}

function mockBootstrapSql({ activeAdmins }) {
    const state = { began: false, committed: false, rolledBack: false };

    sql.Transaction = class FakeTransaction {
        async begin() {
            state.began = true;
        }
        async commit() {
            state.committed = true;
        }
        async rollback() {
            state.rolledBack = true;
        }
    };

    sql.Request = class FakeRequest {
        input() {
            return this;
        }
        async query(sqlText) {
            if (sqlText.includes("sp_getapplock")) {
                return { recordset: [{ LockResult: 0 }] };
            }
            if (sqlText.includes("OBJECT_ID(N'dbo.DatabaseMigrations'")) {
                return { recordset: [{ ExistsFlag: 1 }] };
            }
            if (sqlText.includes("FROM dbo.DatabaseMigrations")) {
                return {
                    recordset: [
                        { MigrationName: "003_rebuild_users_table.sql" },
                        { MigrationName: "017_user_roles.sql" },
                    ],
                };
            }
            if (sqlText.includes("FROM (VALUES")) {
                return { recordset: [] };
            }
            if (sqlText.includes("WHERE role = @role")) {
                return { recordset: activeAdmins };
            }
            return { recordset: [] };
        }
    };

    return state;
}

describe("Unit: bootstrapAdmin script (KAN-170)", () => {
    it("TC-UNIT-BOOT-01: chuẩn hóa cấu hình admin hợp lệ và chặn biến môi trường sai/thiếu", () => {
        setValidAdminEnv();
        const cfg = getAdminConfiguration();
        assert.equal(cfg.username, "rootadmin");
        assert.equal(cfg.fullName, "Quản Trị Viên");
        assert.equal(cfg.email, "admin@bookstore.vn");
        assert.equal(cfg.phoneNumber, "0901234567");

        // Thiếu username
        delete process.env.BOOTSTRAP_ADMIN_USERNAME;
        assert.throws(() => getAdminConfiguration(), BootstrapError);

        // Email không hợp lệ
        setValidAdminEnv();
        process.env.BOOTSTRAP_ADMIN_EMAIL = "not-an-email";
        assert.throws(() => getAdminConfiguration(), /valid email/i);

        // Mật khẩu yếu (thiếu chữ hoa/số)
        setValidAdminEnv();
        process.env.BOOTSTRAP_ADMIN_PASSWORD = "weakpassword";
        assert.throws(() => getAdminConfiguration(), /password requirements/i);

        // SĐT sai định dạng
        setValidAdminEnv();
        process.env.BOOTSTRAP_ADMIN_PHONE = "abc";
        assert.throws(() => getAdminConfiguration(), /PHONE is invalid/i);
    });

    it("TC-UNIT-BOOT-02: assertDatabaseConfiguration yêu cầu đủ 4 biến kết nối DB", () => {
        process.env.DB_SERVER = "localhost";
        process.env.DB_NAME = "Bookstore";
        process.env.DB_USER = "sa";
        process.env.DB_PASSWORD = "Secret123";
        assert.doesNotThrow(() => assertDatabaseConfiguration());

        delete process.env.DB_PASSWORD;
        assert.throws(() => assertDatabaseConfiguration(), /DB_PASSWORD/);
    });

    it("TC-UNIT-BOOT-03: bỏ qua an toàn khi đã có 1 Admin hợp lệ và rollback khi dữ liệu Admin bất thường", async () => {
        // Trường hợp đã có 1 Admin active + verified -> commit & skip
        const skipState = mockBootstrapSql({
            activeAdmins: [{ id: "admin-1", isVerified: 1 }],
        });
        await bootstrapAdmin({});
        assert.equal(skipState.began, true);
        assert.equal(skipState.committed, true);
        assert.equal(skipState.rolledBack, false);

        // Trường hợp có Admin chưa verified -> rollback + ném BootstrapError
        const unverifiedState = mockBootstrapSql({
            activeAdmins: [{ id: "admin-1", isVerified: 0 }],
        });
        await assert.rejects(() => bootstrapAdmin({}), /not verified/i);
        assert.equal(unverifiedState.rolledBack, true);
        assert.equal(unverifiedState.committed, false);

        // Trường hợp có >1 Admin active -> rollback + ném BootstrapError
        const multiAdminState = mockBootstrapSql({
            activeAdmins: [
                { id: "admin-1", isVerified: 1 },
                { id: "admin-2", isVerified: 1 },
            ],
        });
        await assert.rejects(() => bootstrapAdmin({}), /Multiple active Admin/i);
        assert.equal(multiAdminState.rolledBack, true);
        assert.equal(multiAdminState.committed, false);
    });
});
