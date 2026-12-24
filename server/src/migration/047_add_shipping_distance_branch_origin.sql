IF OBJECT_ID(N'dbo.shipping_distance_cache', N'U') IS NULL
BEGIN
    THROW 51047, 'Cannot add branch origin cache metadata: dbo.shipping_distance_cache is required.', 1;
END;
GO

IF COL_LENGTH(N'dbo.shipping_distance_cache', N'branch_id') IS NULL
BEGIN
    ALTER TABLE dbo.shipping_distance_cache
    ADD branch_id INT NULL;
END;
GO

IF COL_LENGTH(N'dbo.shipping_distance_cache', N'origin_address') IS NULL
BEGIN
    ALTER TABLE dbo.shipping_distance_cache
    ADD origin_address NVARCHAR(500) NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_shipping_distance_cache_branch_id'
      AND object_id = OBJECT_ID(N'dbo.shipping_distance_cache', N'U')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_shipping_distance_cache_branch_id
        ON dbo.shipping_distance_cache(branch_id);
END;
GO
