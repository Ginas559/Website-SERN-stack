IF OBJECT_ID(N'dbo.categories', N'U') IS NULL OR OBJECT_ID(N'dbo.branches', N'U') IS NULL
BEGIN
    ;THROW 51041, 'Cannot add newest-sort indexes: dbo.categories and dbo.branches are required.', 1;
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_categories_newest'
      AND object_id = OBJECT_ID(N'dbo.categories')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_categories_newest
        ON dbo.categories(isDelete, createdAt DESC, id DESC);
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_branches_newest'
      AND object_id = OBJECT_ID(N'dbo.branches')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_branches_newest
        ON dbo.branches(isDelete, createdAt DESC, id DESC);
END;
GO
