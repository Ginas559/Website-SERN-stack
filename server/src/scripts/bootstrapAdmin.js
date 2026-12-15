const path = require("node:path");

require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });

const bcrypt = require("bcryptjs");
const { v4: uuidv4 } = require("uuid");
const { connectDB, sql } = require("../config/connectDB");

const lockResource = "WebsiteSERN:bootstrapAdmin";
const lockTimeoutMs = 15000;
const adminLookupMigrations = [
    "003_rebuild_users_table.sql",
    "017_user_roles.sql",
];
const requiredMigrations = [
    ...adminLookupMigrations,
    "019_unicode_user_fields.sql",
    "027_add_internal_staff_roles_and_cccd.sql",
    "029_add_branch_scope_to_users_and_orders.sql",
];

class BootstrapError extends Error {
    constructor(message) {
        super(message);
        this.name = "BootstrapError";
    }
}

function getDatabaseErrorCode(error) {
    return error.number || error.code || "unexpected error";
}

function requiredEnvironmentValue(name) {
    const value = process.env[name];
    if (typeof value !== "string" || value.length === 0) {
        throw new BootstrapError(`Required environment variable ${name} is missing.`);
    }
    return value;
}

function getAdminConfiguration() {
    const username = requiredEnvironmentValue("BOOTSTRAP_ADMIN_USERNAME").trim();
    const fullName = requiredEnvironmentValue("BOOTSTRAP_ADMIN_FULL_NAME").trim();
    const email = requiredEnvironmentValue("BOOTSTRAP_ADMIN_EMAIL").trim().toLowerCase();
    const password = requiredEnvironmentValue("BOOTSTRAP_ADMIN_PASSWORD");
    const phoneValue = process.env.BOOTSTRAP_ADMIN_PHONE;
    const addressValue = process.env.BOOTSTRAP_ADMIN_ADDRESS;
    const phoneNumber = typeof phoneValue === "string" && phoneValue.trim()
        ? phoneValue.trim()
        : null;
    const address = typeof addressValue === "string" && addressValue.trim()
        ? addressValue.trim()
        : null;

    if (username.length < 3 || username.length > 255) {
        throw new BootstrapError("BOOTSTRAP_ADMIN_USERNAME must be between 3 and 255 characters.");
    }
    if (fullName.length < 2 || fullName.length > 255) {
        throw new BootstrapError("BOOTSTRAP_ADMIN_FULL_NAME must be between 2 and 255 characters.");
    }
    if (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new BootstrapError("BOOTSTRAP_ADMIN_EMAIL must be a valid email address.");
    }
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
        throw new BootstrapError("BOOTSTRAP_ADMIN_PASSWORD must meet the existing password requirements.");
    }
    if (phoneNumber && (phoneNumber.length > 255 || !/^\+?[0-9\s().-]{8,20}$/.test(phoneNumber))) {
        throw new BootstrapError("BOOTSTRAP_ADMIN_PHONE is invalid.");
    }
    if (address && (address.length < 2 || address.length > 255)) {
        throw new BootstrapError("BOOTSTRAP_ADMIN_ADDRESS must be between 2 and 255 characters.");
    }

    return { username, fullName, email, password, phoneNumber, address };
}

function assertDatabaseConfiguration() {
    for (const name of ["DB_SERVER", "DB_NAME", "DB_USER", "DB_PASSWORD"]) {
        requiredEnvironmentValue(name);
    }
}

async function assertMigrationRecords(transaction, migrations) {
    const migrationTableResult = await new sql.Request(transaction).query(`
        SELECT CASE
            WHEN OBJECT_ID(N'dbo.DatabaseMigrations', N'U') IS NULL THEN 0
            ELSE 1
        END AS ExistsFlag;
    `);
    if (Number(migrationTableResult.recordset[0].ExistsFlag) !== 1) {
        throw new BootstrapError("dbo.DatabaseMigrations is missing; refusing to bootstrap against an unverified schema.");
    }

    const migrationRequest = new sql.Request(transaction);
    const migrationParameters = migrations.map((migration, index) => {
        const parameterName = `migration${index}`;
        migrationRequest.input(parameterName, sql.NVarChar(255), migration);
        return `@${parameterName}`;
    });
    const appliedResult = await migrationRequest.query(`
        SELECT MigrationName
        FROM dbo.DatabaseMigrations
        WHERE MigrationName IN (${migrationParameters.join(", ")});
    `);
    const appliedMigrations = new Set(appliedResult.recordset.map((row) => row.MigrationName));
    const missingMigrations = migrations.filter((migration) => !appliedMigrations.has(migration));
    if (missingMigrations.length > 0) {
        throw new BootstrapError(
            `Required schema migrations are not applied: ${missingMigrations.join(", ")}.`,
        );
    }
}

async function assertAdminLookupSchema(transaction) {
    await assertMigrationRecords(transaction, adminLookupMigrations);

    const result = await new sql.Request(transaction).query(`
        SELECT requiredColumn.name
        FROM (VALUES
            (N'role', N'varchar', 20, 0),
            (N'isVerified', N'tinyint', 1, 0),
            (N'isDelete', N'tinyint', 1, 0)
        ) AS requiredColumn(name, typeName, maxLength, isNullable)
        LEFT JOIN sys.columns AS columnInfo
            ON columnInfo.object_id = OBJECT_ID(N'dbo.Users')
           AND columnInfo.name = requiredColumn.name
        LEFT JOIN sys.types AS columnType
            ON columnType.user_type_id = columnInfo.user_type_id
        WHERE columnInfo.column_id IS NULL
           OR columnType.name <> requiredColumn.typeName
           OR columnInfo.max_length <> requiredColumn.maxLength
           OR columnInfo.is_nullable <> requiredColumn.isNullable;
    `);
    if (result.recordset.length > 0) {
        const invalidColumns = result.recordset.map((row) => row.name).join(", ");
        throw new BootstrapError(`dbo.Users Admin lookup schema is incompatible: ${invalidColumns}.`);
    }
}

async function assertInsertSchema(transaction) {
    await assertMigrationRecords(transaction, requiredMigrations);

    const schemaResult = await new sql.Request(transaction).query(`
        SELECT requiredColumn.name
        FROM (VALUES
            (N'id', N'char', 36, 0),
            (N'username', N'nvarchar', 510, 0),
            (N'full_name', N'nvarchar', 510, 1),
            (N'email', N'nvarchar', 510, 0),
            (N'phone_number', N'nvarchar', 510, 1),
            (N'address', N'nvarchar', 510, 1),
            (N'password', N'varchar', 255, 0),
            (N'role', N'varchar', 20, 0),
            (N'isVerified', N'tinyint', 1, 0),
            (N'isDelete', N'tinyint', 1, 0),
            (N'branch_id', N'int', 4, 1),
            (N'cccd', N'nvarchar', 24, 1)
        ) AS requiredColumn(name, typeName, maxLength, isNullable)
        LEFT JOIN sys.columns AS columnInfo
            ON columnInfo.object_id = OBJECT_ID(N'dbo.Users')
           AND columnInfo.name = requiredColumn.name
        LEFT JOIN sys.types AS columnType
            ON columnType.user_type_id = columnInfo.user_type_id
        WHERE columnInfo.column_id IS NULL
           OR columnType.name <> requiredColumn.typeName
           OR columnInfo.max_length <> requiredColumn.maxLength
           OR columnInfo.is_nullable <> requiredColumn.isNullable;
    `);
    if (schemaResult.recordset.length > 0) {
        const invalidColumns = schemaResult.recordset.map((row) => row.name).join(", ");
        throw new BootstrapError(`dbo.Users schema is incompatible for bootstrap: ${invalidColumns}.`);
    }

    const keyConstraintResult = await new sql.Request(transaction).query(`
        SELECT requiredKey.constraintName
        FROM (VALUES
            (N'PK_users', N'PK', N'id'),
            (N'UQ_users_username', N'UQ', N'username'),
            (N'UQ_users_email', N'UQ', N'email')
        ) AS requiredKey(constraintName, constraintType, columnName)
        LEFT JOIN sys.key_constraints AS keyConstraint
            ON keyConstraint.parent_object_id = OBJECT_ID(N'dbo.Users')
           AND keyConstraint.name = requiredKey.constraintName
           AND keyConstraint.type = requiredKey.constraintType
        LEFT JOIN sys.indexes AS keyIndex
            ON keyIndex.object_id = keyConstraint.parent_object_id
           AND keyIndex.index_id = keyConstraint.unique_index_id
        WHERE keyConstraint.object_id IS NULL
           OR keyIndex.is_disabled = 1
           OR NOT EXISTS (
               SELECT 1
               FROM sys.index_columns AS indexColumn
               INNER JOIN sys.columns AS columnInfo
                   ON columnInfo.object_id = indexColumn.object_id
                  AND columnInfo.column_id = indexColumn.column_id
               WHERE indexColumn.object_id = keyConstraint.parent_object_id
                 AND indexColumn.index_id = keyConstraint.unique_index_id
                 AND indexColumn.key_ordinal = 1
                 AND columnInfo.name = requiredKey.columnName
           )
           OR (
               SELECT COUNT(*)
               FROM sys.index_columns AS indexColumn
               WHERE indexColumn.object_id = keyConstraint.parent_object_id
                 AND indexColumn.index_id = keyConstraint.unique_index_id
                 AND indexColumn.key_ordinal > 0
           ) <> 1;
    `);
    if (keyConstraintResult.recordset.length > 0) {
        const names = keyConstraintResult.recordset.map((row) => row.constraintName).join(", ");
        throw new BootstrapError(`dbo.Users key constraints are missing or incompatible: ${names}.`);
    }

    const checkConstraintResult = await new sql.Request(transaction).query(`
        SELECT requiredCheck.constraintName
        FROM (VALUES
            (N'CK_users_role', N'[role]=''Admin'''),
            (N'CK_users_cccd_format', N'[cccd] IS NULL')
        ) AS requiredCheck(constraintName, requiredDefinition)
        LEFT JOIN sys.check_constraints AS checkConstraint
            ON checkConstraint.parent_object_id = OBJECT_ID(N'dbo.Users')
           AND checkConstraint.name = requiredCheck.constraintName
           AND checkConstraint.is_disabled = 0
           AND checkConstraint.is_not_trusted = 0
           AND CHARINDEX(
               UPPER(requiredCheck.requiredDefinition),
               UPPER(checkConstraint.definition)
           ) > 0
        WHERE checkConstraint.object_id IS NULL;
    `);
    if (checkConstraintResult.recordset.length > 0) {
        const names = checkConstraintResult.recordset.map((row) => row.constraintName).join(", ");
        throw new BootstrapError(`dbo.Users check constraints are missing or incompatible: ${names}.`);
    }

    const cccdIndexResult = await new sql.Request(transaction).query(`
        SELECT CASE WHEN EXISTS (
            SELECT 1
            FROM sys.indexes AS userIndex
            WHERE userIndex.object_id = OBJECT_ID(N'dbo.Users')
              AND userIndex.name = N'UX_users_cccd_not_null'
              AND userIndex.is_unique = 1
              AND userIndex.is_disabled = 0
              AND userIndex.has_filter = 1
              AND UPPER(userIndex.filter_definition) LIKE N'%CCCD%IS NOT NULL%'
              AND EXISTS (
                  SELECT 1
                  FROM sys.index_columns AS indexColumn
                  INNER JOIN sys.columns AS columnInfo
                      ON columnInfo.object_id = indexColumn.object_id
                     AND columnInfo.column_id = indexColumn.column_id
                  WHERE indexColumn.object_id = userIndex.object_id
                    AND indexColumn.index_id = userIndex.index_id
                    AND indexColumn.key_ordinal = 1
                    AND columnInfo.name = N'cccd'
              )
        ) THEN 1 ELSE 0 END AS IsValid;
    `);
    if (Number(cccdIndexResult.recordset[0].IsValid) !== 1) {
        throw new BootstrapError("dbo.Users cccd filtered unique index is missing or incompatible.");
    }

    const branchForeignKeyResult = await new sql.Request(transaction).query(`
        SELECT CASE WHEN EXISTS (
            SELECT 1
            FROM sys.foreign_keys AS foreignKey
            WHERE foreignKey.parent_object_id = OBJECT_ID(N'dbo.Users')
              AND foreignKey.name = N'FK_users_branches'
              AND foreignKey.is_disabled = 0
              AND foreignKey.is_not_trusted = 0
        ) THEN 1 ELSE 0 END AS IsValid;
    `);
    if (Number(branchForeignKeyResult.recordset[0].IsValid) !== 1) {
        throw new BootstrapError("dbo.Users branch foreign key is missing or incompatible.");
    }

    const unexpectedRequiredResult = await new sql.Request(transaction).query(`
        SELECT columnInfo.name
        FROM sys.columns AS columnInfo
        WHERE columnInfo.object_id = OBJECT_ID(N'dbo.Users')
          AND columnInfo.is_nullable = 0
          AND columnInfo.is_identity = 0
          AND columnInfo.is_computed = 0
          AND columnInfo.default_object_id = 0
          AND columnInfo.name NOT IN (
              N'id', N'username', N'full_name', N'email', N'phone_number',
              N'address', N'password', N'role', N'isVerified', N'isDelete',
              N'branch_id', N'cccd'
          );
    `);
    if (unexpectedRequiredResult.recordset.length > 0) {
        const columnNames = unexpectedRequiredResult.recordset.map((row) => row.name).join(", ");
        throw new BootstrapError(`dbo.Users has unhandled required columns: ${columnNames}.`);
    }

    const triggerPermissionResult = await new sql.Request(transaction).query(`
        SELECT HAS_PERMS_BY_NAME(N'dbo.Users', N'OBJECT', N'VIEW DEFINITION') AS HasViewDefinition;
    `);
    if (Number(triggerPermissionResult.recordset[0].HasViewDefinition) !== 1) {
        throw new BootstrapError("Cannot verify dbo.Users triggers; VIEW DEFINITION permission is required.");
    }

    const triggerResult = await new sql.Request(transaction).query(`
        SELECT name
        FROM sys.triggers
        WHERE parent_id = OBJECT_ID(N'dbo.Users')
          AND is_disabled = 0;
    `);
    if (triggerResult.recordset.length > 0) {
        const triggerNames = triggerResult.recordset.map((row) => row.name).join(", ");
        throw new BootstrapError(`Enabled trigger(s) exist on dbo.Users and require review: ${triggerNames}.`);
    }
}

async function acquireBootstrapLock(transaction) {
    const result = await new sql.Request(transaction)
        .input("resource", sql.NVarChar(255), lockResource)
        .input("lockTimeout", sql.Int, lockTimeoutMs)
        .query(`
            DECLARE @lockResult INT;
            EXEC @lockResult = sys.sp_getapplock
                @Resource = @resource,
                @LockMode = N'Exclusive',
                @LockOwner = N'Transaction',
                @LockTimeout = @lockTimeout;
            SELECT @lockResult AS LockResult;
        `);

    const lockResult = Number(result.recordset[0].LockResult);
    if (!Number.isInteger(lockResult) || lockResult < 0) {
        throw new BootstrapError(`Could not acquire the Admin bootstrap lock (sp_getapplock result ${lockResult}).`);
    }
}

async function getActiveAdmins(transaction) {
    const result = await new sql.Request(transaction)
        .input("role", sql.VarChar(20), "Admin")
        .input("isDelete", sql.TinyInt, 0)
        .query(`
            SELECT id, isVerified
            FROM dbo.Users
            WHERE role = @role
              AND isDelete = @isDelete;
        `);
    return result.recordset;
}

async function assertNoAccountConflict(transaction, { username, email }) {
    const result = await new sql.Request(transaction)
        .input("username", sql.NVarChar(255), username)
        .input("email", sql.NVarChar(255), email)
        .query(`
            SELECT TOP (1) id
            FROM dbo.Users
            WHERE username = @username
               OR email = @email;
        `);

    if (result.recordset.length > 0) {
        throw new BootstrapError("The configured Admin username or email is already in use.");
    }
}

async function createAdmin(transaction, admin) {
    const passwordHash = await bcrypt.hash(admin.password, 12);
    await new sql.Request(transaction)
        .input("id", sql.Char(36), uuidv4())
        .input("username", sql.NVarChar(255), admin.username)
        .input("fullName", sql.NVarChar(255), admin.fullName)
        .input("email", sql.NVarChar(255), admin.email)
        .input("phoneNumber", sql.NVarChar(255), admin.phoneNumber)
        .input("address", sql.NVarChar(255), admin.address)
        .input("passwordHash", sql.VarChar(255), passwordHash)
        .input("role", sql.VarChar(20), "Admin")
        .input("isVerified", sql.TinyInt, 1)
        .input("isDelete", sql.TinyInt, 0)
        .input("branchId", sql.Int, null)
        .input("cccd", sql.NVarChar(12), null)
        .query(`
            INSERT INTO dbo.Users (
                id, username, full_name, email, phone_number, [address], [password],
                role, isVerified, isDelete, branch_id, cccd
            )
            VALUES (
                @id, @username, @fullName, @email, @phoneNumber, @address, @passwordHash,
                @role, @isVerified, @isDelete, @branchId, @cccd
            );
        `);
}

async function bootstrapAdmin(pool) {
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
        await acquireBootstrapLock(transaction);
        await assertAdminLookupSchema(transaction);

        const activeAdmins = await getActiveAdmins(transaction);
        if (activeAdmins.some((admin) => Number(admin.isVerified) !== 1)) {
            throw new BootstrapError("An active Admin account is not verified; no account was changed.");
        }
        if (activeAdmins.length > 1) {
            throw new BootstrapError("Multiple active Admin accounts exist; no account was changed.");
        }
        if (activeAdmins.length === 1) {
            await transaction.commit();
            console.log("An active, verified Admin already exists; bootstrap skipped.");
            return;
        }

        await assertInsertSchema(transaction);
        const admin = getAdminConfiguration();
        await assertNoAccountConflict(transaction, admin);
        await createAdmin(transaction, admin);
        await transaction.commit();
        console.log("Initial Admin account created.");
    } catch (error) {
        try {
            await transaction.rollback();
        } catch (rollbackError) {
            console.error(`Admin bootstrap rollback failed (${getDatabaseErrorCode(rollbackError)}).`);
        }
        throw error;
    }
}

async function main() {
    assertDatabaseConfiguration();

    let pool;
    try {
        pool = await connectDB();
        await bootstrapAdmin(pool);
    } finally {
        if (pool) {
            await pool.close();
        }
    }
}

if (require.main === module) {
    main().catch((error) => {
        if (error instanceof BootstrapError) {
            console.error(`Admin bootstrap failed: ${error.message}`);
        } else {
            console.error(
                `Admin bootstrap failed (${getDatabaseErrorCode(error)}). No credentials or password hashes were logged.`,
            );
        }
        process.exitCode = 1;
    });
}

module.exports = {
    BootstrapError,
    getAdminConfiguration,
    assertDatabaseConfiguration,
    bootstrapAdmin,
    main,
};
