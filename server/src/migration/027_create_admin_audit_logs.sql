IF OBJECT_ID(N'dbo.admin_audit_logs', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.admin_audit_logs (
        id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_admin_audit_logs PRIMARY KEY,
        actor_user_id CHAR(36) NULL,
        action VARCHAR(80) NOT NULL,
        entity_type VARCHAR(80) NOT NULL,
        entity_id VARCHAR(100) NULL,
        before_data NVARCHAR(MAX) NULL,
        after_data NVARCHAR(MAX) NULL,
        ip_address VARCHAR(45) NULL,
        user_agent NVARCHAR(512) NULL,
        createdAt DATETIME2 NOT NULL CONSTRAINT DF_admin_audit_logs_createdAt DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT FK_admin_audit_logs_actor FOREIGN KEY (actor_user_id) REFERENCES dbo.Users(id) ON DELETE SET NULL,
        CONSTRAINT CK_admin_audit_logs_before_json CHECK (before_data IS NULL OR ISJSON(before_data) = 1),
        CONSTRAINT CK_admin_audit_logs_after_json CHECK (after_data IS NULL OR ISJSON(after_data) = 1)
    );

    CREATE INDEX IX_admin_audit_logs_createdAt ON dbo.admin_audit_logs(createdAt DESC);
    CREATE INDEX IX_admin_audit_logs_actor ON dbo.admin_audit_logs(actor_user_id, createdAt DESC);
    CREATE INDEX IX_admin_audit_logs_entity ON dbo.admin_audit_logs(entity_type, entity_id, createdAt DESC);
END;
GO
