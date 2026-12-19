IF OBJECT_ID(N'dbo.Users', N'U') IS NULL OR OBJECT_ID(N'dbo.books', N'U') IS NULL
BEGIN
    ;THROW 51039, 'Cannot create community tables: dbo.Users and dbo.books are required.', 1;
END;
GO

IF OBJECT_ID(N'dbo.CommunityPosts', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.CommunityPosts (
        id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_CommunityPosts PRIMARY KEY,
        user_id CHAR(36) NOT NULL,
        topic VARCHAR(32) NOT NULL,
        content NVARCHAR(3000) NOT NULL,
        image_url NVARCHAR(255) NULL,
        book_id INT NULL,
        is_deleted BIT NOT NULL CONSTRAINT DF_CommunityPosts_is_deleted DEFAULT (0),
        created_at DATETIME2 NOT NULL CONSTRAINT DF_CommunityPosts_created_at DEFAULT (SYSUTCDATETIME()),
        updated_at DATETIME2 NOT NULL CONSTRAINT DF_CommunityPosts_updated_at DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT FK_CommunityPosts_user FOREIGN KEY (user_id) REFERENCES dbo.Users(id),
        CONSTRAINT FK_CommunityPosts_book FOREIGN KEY (book_id) REFERENCES dbo.books(id),
        CONSTRAINT CK_CommunityPosts_topic CHECK (topic IN ('BOOK_REVIEW', 'BOOK_RECOMMENDATION', 'FAVORITE_QUOTE', 'READING_CORNER', 'QA', 'GENERAL')),
        CONSTRAINT CK_CommunityPosts_content_not_empty CHECK (LEN(LTRIM(RTRIM(content))) > 0)
    );

    CREATE NONCLUSTERED INDEX IX_CommunityPosts_active_created
        ON dbo.CommunityPosts(is_deleted, created_at DESC, id DESC);

    CREATE NONCLUSTERED INDEX IX_CommunityPosts_topic_created
        ON dbo.CommunityPosts(topic, is_deleted, created_at DESC, id DESC);

    CREATE NONCLUSTERED INDEX IX_CommunityPosts_user_created
        ON dbo.CommunityPosts(user_id, is_deleted, created_at DESC, id DESC);
END;
GO

IF OBJECT_ID(N'dbo.CommunityPostLikes', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.CommunityPostLikes (
        post_id INT NOT NULL,
        user_id CHAR(36) NOT NULL,
        created_at DATETIME2 NOT NULL CONSTRAINT DF_CommunityPostLikes_created_at DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT PK_CommunityPostLikes PRIMARY KEY (post_id, user_id),
        CONSTRAINT FK_CommunityPostLikes_post FOREIGN KEY (post_id) REFERENCES dbo.CommunityPosts(id),
        CONSTRAINT FK_CommunityPostLikes_user FOREIGN KEY (user_id) REFERENCES dbo.Users(id)
    );

    CREATE NONCLUSTERED INDEX IX_CommunityPostLikes_user
        ON dbo.CommunityPostLikes(user_id, post_id);
END;
GO

IF OBJECT_ID(N'dbo.CommunityPostComments', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.CommunityPostComments (
        id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_CommunityPostComments PRIMARY KEY,
        post_id INT NOT NULL,
        user_id CHAR(36) NOT NULL,
        content NVARCHAR(1000) NOT NULL,
        is_deleted BIT NOT NULL CONSTRAINT DF_CommunityPostComments_is_deleted DEFAULT (0),
        created_at DATETIME2 NOT NULL CONSTRAINT DF_CommunityPostComments_created_at DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT FK_CommunityPostComments_post FOREIGN KEY (post_id) REFERENCES dbo.CommunityPosts(id),
        CONSTRAINT FK_CommunityPostComments_user FOREIGN KEY (user_id) REFERENCES dbo.Users(id),
        CONSTRAINT CK_CommunityPostComments_content_not_empty CHECK (LEN(LTRIM(RTRIM(content))) > 0)
    );

    CREATE NONCLUSTERED INDEX IX_CommunityPostComments_post_created
        ON dbo.CommunityPostComments(post_id, is_deleted, created_at ASC, id ASC);
END;
