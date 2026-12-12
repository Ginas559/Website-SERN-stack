IF COL_LENGTH(N'dbo.orders', N'completedAt') IS NULL
BEGIN
    ALTER TABLE dbo.orders ADD completedAt DATETIME NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_orders_completedAt' AND object_id = OBJECT_ID(N'dbo.orders')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_orders_completedAt ON dbo.orders(completedAt DESC);
END;
GO

UPDATE o
SET o.completedAt = COALESCE(
    (
        SELECT TOP 1 DATEADD(MINUTE, DATEDIFF(MINUTE, SYSUTCDATETIME(), SYSDATETIME()), oa.completedAt)
        FROM dbo.order_assignments oa
        WHERE oa.order_id = o.id AND oa.status = 'COMPLETED' AND oa.completedAt IS NOT NULL
        ORDER BY oa.completedAt ASC
    ),
    CASE
        WHEN JSON_VALUE(o.ghn_info, '$.deliveredAt') IS NOT NULL
        THEN DATEADD(MINUTE, DATEDIFF(MINUTE, SYSUTCDATETIME(), SYSDATETIME()),
             TRY_CONVERT(DATETIME, JSON_VALUE(o.ghn_info, '$.deliveredAt'), 127))
        ELSE NULL
    END,
    o.updatedAt
)
FROM dbo.orders o
WHERE o.status = 3 AND o.completedAt IS NULL;
GO
