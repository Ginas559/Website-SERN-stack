IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
BEGIN
    ;THROW 51037, 'Cannot create notifications table: dbo.Users is required.', 1;
END;
GO

IF OBJECT_ID(N'dbo.Notifications', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Notifications (
        id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Notifications PRIMARY KEY,
        user_id CHAR(36) NOT NULL,
        type VARCHAR(40) NOT NULL,
        category VARCHAR(20) NOT NULL,
        title NVARCHAR(200) NOT NULL,
        body NVARCHAR(500) NOT NULL,
        metadata NVARCHAR(MAX) NULL,
        dedupe_key VARCHAR(120) NULL,
        is_read BIT NOT NULL CONSTRAINT DF_Notifications_is_read DEFAULT (0),
        read_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL CONSTRAINT DF_Notifications_created_at DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT FK_Notifications_user FOREIGN KEY (user_id) REFERENCES dbo.Users(id),
        CONSTRAINT CK_Notifications_type CHECK (type IN ('ORDER_STATUS_UPDATED', 'CHAT_MESSAGE')),
        CONSTRAINT CK_Notifications_category CHECK (category IN ('ORDER', 'CHAT')),
        CONSTRAINT CK_Notifications_title_not_empty CHECK (LEN(LTRIM(RTRIM(title))) > 0),
        CONSTRAINT CK_Notifications_body_not_empty CHECK (LEN(LTRIM(RTRIM(body))) > 0),
        CONSTRAINT CK_Notifications_read_consistency CHECK (
            (is_read = 0 AND read_at IS NULL)
            OR (is_read = 1 AND read_at IS NOT NULL)
        )
    );

    CREATE NONCLUSTERED INDEX IX_Notifications_user_created
        ON dbo.Notifications(user_id, created_at DESC, id DESC);

    CREATE NONCLUSTERED INDEX IX_Notifications_user_unread
        ON dbo.Notifications(user_id, is_read)
        WHERE is_read = 0;

    CREATE UNIQUE NONCLUSTERED INDEX UX_Notifications_user_dedupe
        ON dbo.Notifications(user_id, dedupe_key)
        WHERE dedupe_key IS NOT NULL;
END;
