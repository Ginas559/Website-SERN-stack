IF OBJECT_ID(N'dbo.Messages', N'U') IS NULL
BEGIN
    ;THROW 51038, 'Cannot add chat message images: dbo.Messages is required.', 1;
END;
GO

IF COL_LENGTH(N'dbo.Messages', N'image_url') IS NULL
BEGIN
    ALTER TABLE dbo.Messages ADD image_url NVARCHAR(255) NULL;
END;
GO

IF EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_Messages_content_not_empty'
      AND parent_object_id = OBJECT_ID(N'dbo.Messages')
)
BEGIN
    ALTER TABLE dbo.Messages DROP CONSTRAINT CK_Messages_content_not_empty;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.default_constraints
    WHERE name = N'DF_Messages_content'
      AND parent_object_id = OBJECT_ID(N'dbo.Messages')
)
BEGIN
    ALTER TABLE dbo.Messages ADD CONSTRAINT DF_Messages_content DEFAULT N'' FOR content;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_Messages_content_or_image'
      AND parent_object_id = OBJECT_ID(N'dbo.Messages')
)
BEGIN
    ALTER TABLE dbo.Messages ADD CONSTRAINT CK_Messages_content_or_image
        CHECK (LEN(LTRIM(RTRIM(content))) > 0 OR LEN(LTRIM(RTRIM(ISNULL(image_url, N'')))) > 0);
END;
GO
