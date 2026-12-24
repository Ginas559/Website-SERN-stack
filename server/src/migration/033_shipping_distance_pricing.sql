-- Phí giao nội thành tính theo quãng đường (km) + bộ nhớ đệm quãng đường đã tính.
IF NOT EXISTS (SELECT 1 FROM dbo.store_policies WHERE policy_key = 'shipping_per_km_fee')
BEGIN
    INSERT INTO dbo.store_policies (policy_key, policy_value, value_type, description, createdAt, updatedAt)
    VALUES ('shipping_per_km_fee', N'5000', 'INT', N'Phí giao nội thành trên mỗi km quãng đường (VNĐ/km)', SYSUTCDATETIME(), SYSUTCDATETIME());
END;

IF NOT EXISTS (SELECT 1 FROM dbo.store_policies WHERE policy_key = 'shipping_min_fee')
BEGIN
    INSERT INTO dbo.store_policies (policy_key, policy_value, value_type, description, createdAt, updatedAt)
    VALUES ('shipping_min_fee', N'15000', 'INT', N'Phí giao nội thành tối thiểu cho một đơn (VNĐ)', SYSUTCDATETIME(), SYSUTCDATETIME());
END;

IF NOT EXISTS (SELECT 1 FROM dbo.store_policies WHERE policy_key = 'shipping_max_fee')
BEGIN
    INSERT INTO dbo.store_policies (policy_key, policy_value, value_type, description, createdAt, updatedAt)
    VALUES ('shipping_max_fee', N'40000', 'INT', N'Phí giao nội thành tối đa cho một đơn (VNĐ)', SYSUTCDATETIME(), SYSUTCDATETIME());
END;
GO

IF OBJECT_ID(N'dbo.shipping_distance_cache', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.shipping_distance_cache (
        address_key CHAR(64) NOT NULL CONSTRAINT PK_shipping_distance_cache PRIMARY KEY,
        address NVARCHAR(500) NOT NULL,
        lat FLOAT NULL,
        lng FLOAT NULL,
        distance_km DECIMAL(6, 2) NULL,
        duration_min INT NULL,
        source VARCHAR(20) NOT NULL CONSTRAINT DF_shipping_distance_cache_source DEFAULT ('UNKNOWN'),
        is_approximate BIT NOT NULL CONSTRAINT DF_shipping_distance_cache_approx DEFAULT (0),
        createdAt DATETIME2 NOT NULL CONSTRAINT DF_shipping_distance_cache_createdAt DEFAULT (SYSUTCDATETIME()),
        updatedAt DATETIME2 NOT NULL CONSTRAINT DF_shipping_distance_cache_updatedAt DEFAULT (SYSUTCDATETIME())
    );
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE name = N'IX_shipping_distance_cache_updatedAt'
      AND object_id = OBJECT_ID(N'dbo.shipping_distance_cache')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_shipping_distance_cache_updatedAt
        ON dbo.shipping_distance_cache(updatedAt);
END;
GO