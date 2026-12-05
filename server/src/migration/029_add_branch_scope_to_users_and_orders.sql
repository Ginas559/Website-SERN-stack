IF OBJECT_ID(N'dbo.branches', N'U') IS NULL
    OR OBJECT_ID(N'dbo.Users', N'U') IS NULL
    OR OBJECT_ID(N'dbo.orders', N'U') IS NULL
BEGIN
    THROW 51000, 'Cannot add branch scope: required tables (branches, Users, orders) do not exist.', 1;
END;

IF COL_LENGTH(N'dbo.Users', N'branch_id') IS NULL
BEGIN
    ALTER TABLE dbo.Users
        ADD branch_id INT NULL;
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.foreign_keys
    WHERE name = N'FK_users_branches'
      AND parent_object_id = OBJECT_ID(N'dbo.Users')
)
BEGIN
    ALTER TABLE dbo.Users
        ADD CONSTRAINT FK_users_branches
        FOREIGN KEY (branch_id) REFERENCES dbo.branches(id);
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_users_branch_id'
      AND object_id = OBJECT_ID(N'dbo.Users')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_users_branch_id
        ON dbo.Users(branch_id);
END;

IF COL_LENGTH(N'dbo.orders', N'branch_id') IS NULL
BEGIN
    ALTER TABLE dbo.orders
        ADD branch_id INT NULL;
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.foreign_keys
    WHERE name = N'FK_orders_branches'
      AND parent_object_id = OBJECT_ID(N'dbo.orders')
)
BEGIN
    ALTER TABLE dbo.orders
        ADD CONSTRAINT FK_orders_branches
        FOREIGN KEY (branch_id) REFERENCES dbo.branches(id);
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_orders_branch_id'
      AND object_id = OBJECT_ID(N'dbo.orders')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_orders_branch_id
        ON dbo.orders(branch_id);
END;

EXEC sys.sp_executesql N'
    DECLARE @defaultBranchId INT;
    SELECT TOP 1 @defaultBranchId = id
    FROM dbo.branches
    WHERE is_default = 1 AND isDelete = 0
    ORDER BY id ASC;

    IF @defaultBranchId IS NOT NULL
    BEGIN
        UPDATE dbo.Users
        SET branch_id = @defaultBranchId
        WHERE role = ''Shipper'' AND branch_id IS NULL;

        UPDATE dbo.orders
        SET branch_id = @defaultBranchId
        WHERE branch_id IS NULL;
    END;
';
