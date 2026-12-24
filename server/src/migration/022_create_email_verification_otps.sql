IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
BEGIN
    THROW 51000, 'Cannot create email verification OTPs: dbo.Users does not exist.', 1;
END;

IF OBJECT_ID(N'dbo.EmailVerificationOtps', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.EmailVerificationOtps (
        UserId CHAR(36) NOT NULL CONSTRAINT PK_EmailVerificationOtps PRIMARY KEY,
        OtpHash BINARY(32) NOT NULL,
        ExpiresAt DATETIME2 NOT NULL,
        FailedAttempts TINYINT NOT NULL CONSTRAINT DF_EmailVerificationOtps_FailedAttempts DEFAULT (0),
        LockedUntil DATETIME2 NULL,
        UsedAt DATETIME2 NULL,
        CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_EmailVerificationOtps_CreatedAt DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT CK_EmailVerificationOtps_FailedAttempts CHECK (FailedAttempts <= 5),
        CONSTRAINT FK_EmailVerificationOtps_Users FOREIGN KEY (UserId) REFERENCES dbo.Users(id) ON DELETE CASCADE
    );

    CREATE INDEX IX_EmailVerificationOtps_ExpiresAt
        ON dbo.EmailVerificationOtps(ExpiresAt)
        INCLUDE (UsedAt, LockedUntil);
END;
