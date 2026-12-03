const path = require("node:path");

require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const { connectDB, sql } = require("../src/config/connectDB");

const usage = "Usage: node server/scripts/sync-missing-email-otp-records.js --dry-run|--apply";

function getMode(args) {
    if (args.length !== 1 || !["--dry-run", "--apply"].includes(args[0])) {
        throw new Error(usage);
    }

    return args[0] === "--dry-run" ? "dry-run" : "apply";
}

async function assertSchema(pool) {
    await pool.request().query(`
        IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
            THROW 51000, 'dbo.Users does not exist. No data was changed.', 1;

        IF OBJECT_ID(N'dbo.EmailVerificationOtps', N'U') IS NULL
            THROW 51001, 'dbo.EmailVerificationOtps does not exist. Apply the migration separately before running this script.', 1;

        IF NOT EXISTS (
               SELECT 1 FROM sys.columns
               WHERE object_id = OBJECT_ID(N'dbo.Users')
                 AND name = N'id'
                 AND TYPE_NAME(user_type_id) = N'char'
                 AND max_length = 36
                 AND is_nullable = 0
           )
           OR NOT EXISTS (
               SELECT 1 FROM sys.columns
               WHERE object_id = OBJECT_ID(N'dbo.Users')
                 AND name = N'isVerified'
                 AND TYPE_NAME(user_type_id) = N'tinyint'
                 AND is_nullable = 0
           )
           OR NOT EXISTS (
               SELECT 1 FROM sys.columns
               WHERE object_id = OBJECT_ID(N'dbo.EmailVerificationOtps')
                 AND name = N'UserId'
                 AND TYPE_NAME(user_type_id) = N'char'
                 AND max_length = 36
                 AND is_nullable = 0
           )
           OR NOT EXISTS (
               SELECT 1 FROM sys.columns
               WHERE object_id = OBJECT_ID(N'dbo.EmailVerificationOtps')
                 AND name = N'OtpHash'
                 AND TYPE_NAME(user_type_id) = N'binary'
                 AND max_length = 32
                 AND is_nullable = 0
           )
           OR NOT EXISTS (
               SELECT 1 FROM sys.columns
               WHERE object_id = OBJECT_ID(N'dbo.EmailVerificationOtps')
                 AND name = N'ExpiresAt'
                 AND TYPE_NAME(user_type_id) = N'datetime2'
                 AND is_nullable = 0
           )
           OR NOT EXISTS (
               SELECT 1 FROM sys.columns
               WHERE object_id = OBJECT_ID(N'dbo.EmailVerificationOtps')
                 AND name = N'FailedAttempts'
                 AND TYPE_NAME(user_type_id) = N'tinyint'
                 AND is_nullable = 0
           )
           OR NOT EXISTS (
               SELECT 1 FROM sys.columns
               WHERE object_id = OBJECT_ID(N'dbo.EmailVerificationOtps')
                 AND name = N'LockedUntil'
                 AND TYPE_NAME(user_type_id) = N'datetime2'
                 AND is_nullable = 1
           )
           OR NOT EXISTS (
               SELECT 1 FROM sys.columns
               WHERE object_id = OBJECT_ID(N'dbo.EmailVerificationOtps')
                 AND name = N'UsedAt'
                 AND TYPE_NAME(user_type_id) = N'datetime2'
                 AND is_nullable = 1
           )
           OR NOT EXISTS (
               SELECT 1 FROM sys.columns
               WHERE object_id = OBJECT_ID(N'dbo.EmailVerificationOtps')
                 AND name = N'CreatedAt'
                 AND TYPE_NAME(user_type_id) = N'datetime2'
                 AND is_nullable = 0
           )
           OR NOT EXISTS (
               SELECT 1
               FROM sys.key_constraints AS kc
               WHERE kc.parent_object_id = OBJECT_ID(N'dbo.EmailVerificationOtps')
                 AND kc.type = N'PK'
                 AND EXISTS (
                     SELECT 1
                     FROM sys.index_columns AS ic
                     INNER JOIN sys.columns AS c
                         ON c.object_id = ic.object_id
                        AND c.column_id = ic.column_id
                     WHERE ic.object_id = kc.parent_object_id
                       AND ic.index_id = kc.unique_index_id
                       AND ic.key_ordinal = 1
                       AND c.name = N'UserId'
                 )
                 AND 1 = (
                     SELECT COUNT(*)
                     FROM sys.index_columns AS ic
                     WHERE ic.object_id = kc.parent_object_id
                       AND ic.index_id = kc.unique_index_id
                       AND ic.key_ordinal > 0
                 )
           )
            THROW 51002, 'The OTP table schema is incompatible with migration 022. No data was changed.', 1;
    `);
}

async function runDryRun(pool) {
    const transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    try {
        const result = await new sql.Request(transaction).query(`
            SELECT COUNT_BIG(*) AS Found
            FROM dbo.Users AS users WITH (HOLDLOCK)
            WHERE users.isVerified = 0
              AND NOT EXISTS (
                  SELECT 1
                  FROM dbo.EmailVerificationOtps AS otp WITH (HOLDLOCK)
                  WHERE otp.UserId = users.id
              );
        `);

        await transaction.commit();
        const found = Number(result.recordset[0].Found);
        console.log(`Mode: dry-run\nFound: ${found}\nWould create: ${found}\nCreated: 0\nSkipped: 0`);
    } catch (error) {
        try {
            await transaction.rollback();
        } catch (rollbackError) {
            console.error(`Transaction rollback failed: ${rollbackError.message}`);
        }
        throw error;
    }
}

async function applySync(pool) {
    const transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    try {
        const result = await new sql.Request(transaction).query(`
            DECLARE @Candidates TABLE (
                UserId CHAR(36) NOT NULL PRIMARY KEY
            );
            DECLARE @Created TABLE (
                UserId CHAR(36) NOT NULL PRIMARY KEY
            );

            INSERT INTO @Candidates (UserId)
            SELECT users.id
            FROM dbo.Users AS users WITH (UPDLOCK, HOLDLOCK)
            WHERE users.isVerified = 0
              AND NOT EXISTS (
                  SELECT 1
                  FROM dbo.EmailVerificationOtps AS otp WITH (UPDLOCK, HOLDLOCK)
                  WHERE otp.UserId = users.id
              );

            INSERT INTO dbo.EmailVerificationOtps
                (UserId, OtpHash, ExpiresAt, FailedAttempts, LockedUntil, UsedAt, CreatedAt)
            OUTPUT INSERTED.UserId INTO @Created (UserId)
            SELECT candidates.UserId,
                   CRYPT_GEN_RANDOM(32),
                   DATEADD(SECOND, -1, SYSUTCDATETIME()),
                   0,
                   NULL,
                   NULL,
                   SYSUTCDATETIME()
            FROM @Candidates AS candidates
            WHERE NOT EXISTS (
                SELECT 1
                FROM dbo.EmailVerificationOtps AS otp WITH (UPDLOCK, HOLDLOCK)
                WHERE otp.UserId = candidates.UserId
            );

            SELECT
                (SELECT COUNT_BIG(*) FROM @Candidates) AS Found,
                (SELECT COUNT_BIG(*) FROM @Created) AS Created,
                (SELECT COUNT_BIG(*) FROM @Candidates) - (SELECT COUNT_BIG(*) FROM @Created) AS Skipped;
        `);

        await transaction.commit();
        const { Found: found, Created: created, Skipped: skipped } = result.recordset[0];
        console.log(`Mode: apply\nFound: ${found}\nCreated: ${created}\nSkipped: ${skipped}`);
    } catch (error) {
        try {
            await transaction.rollback();
        } catch (rollbackError) {
            console.error(`Transaction rollback failed: ${rollbackError.message}`);
        }
        throw error;
    }
}

async function main() {
    const mode = getMode(process.argv.slice(2));
    const pool = await connectDB();

    try {
        await assertSchema(pool);
        if (mode === "dry-run") {
            await runDryRun(pool);
        } else {
            await applySync(pool);
        }
    } finally {
        await pool.close();
    }
}

main().catch((error) => {
    console.error(`Email OTP sync failed: ${error.message}`);
    process.exitCode = 1;
});
