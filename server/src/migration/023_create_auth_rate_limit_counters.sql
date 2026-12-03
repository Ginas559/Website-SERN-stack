IF OBJECT_ID(N'dbo.AuthRateLimitCounters', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.AuthRateLimitCounters (
        Scope NVARCHAR(64) NOT NULL,
        Identifier NVARCHAR(255) NOT NULL,
        FailedCount INT NOT NULL CONSTRAINT DF_AuthRateLimitCounters_FailedCount DEFAULT (0),
        WindowStartedAt DATETIME2 NOT NULL CONSTRAINT DF_AuthRateLimitCounters_WindowStartedAt DEFAULT (SYSUTCDATETIME()),
        ExpiresAt DATETIME2 NOT NULL,
        CONSTRAINT PK_AuthRateLimitCounters PRIMARY KEY (Scope, Identifier),
        CONSTRAINT CK_AuthRateLimitCounters_FailedCount CHECK (FailedCount >= 0)
    );

    CREATE INDEX IX_AuthRateLimitCounters_ExpiresAt
        ON dbo.AuthRateLimitCounters(ExpiresAt);
END;
