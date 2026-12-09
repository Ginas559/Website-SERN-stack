IF OBJECT_ID(N'dbo.orders', N'U') IS NULL OR OBJECT_ID(N'dbo.branches', N'U') IS NULL
BEGIN
    THROW 51034, 'Cannot add order inventory branch: dbo.orders and dbo.branches are required.', 1;
END;

IF COL_LENGTH(N'dbo.orders', N'inventory_branch_id') IS NULL
BEGIN
    ALTER TABLE dbo.orders
        ADD inventory_branch_id INT NULL;
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.foreign_keys
    WHERE name = N'FK_orders_inventory_branches'
      AND parent_object_id = OBJECT_ID(N'dbo.orders')
)
BEGIN
    ALTER TABLE dbo.orders
        ADD CONSTRAINT FK_orders_inventory_branches
        FOREIGN KEY (inventory_branch_id) REFERENCES dbo.branches(id);
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_orders_inventory_branch_id'
      AND object_id = OBJECT_ID(N'dbo.orders')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_orders_inventory_branch_id
        ON dbo.orders(inventory_branch_id);
END;
