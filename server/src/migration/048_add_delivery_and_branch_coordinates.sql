IF OBJECT_ID(N'dbo.branches', N'U') IS NULL
BEGIN
    THROW 51048, 'Cannot add coordinates: dbo.branches is required.', 1;
END;
GO

IF OBJECT_ID(N'dbo.orders', N'U') IS NULL
BEGIN
    THROW 51048, 'Cannot add coordinates: dbo.orders is required.', 1;
END;
GO

IF COL_LENGTH(N'dbo.branches', N'lat') IS NULL
BEGIN
    ALTER TABLE dbo.branches ADD lat FLOAT NULL;
END;
GO

IF COL_LENGTH(N'dbo.branches', N'lng') IS NULL
BEGIN
    ALTER TABLE dbo.branches ADD lng FLOAT NULL;
END;
GO

IF COL_LENGTH(N'dbo.orders', N'delivery_lat') IS NULL
BEGIN
    ALTER TABLE dbo.orders ADD delivery_lat FLOAT NULL;
END;
GO

IF COL_LENGTH(N'dbo.orders', N'delivery_lng') IS NULL
BEGIN
    ALTER TABLE dbo.orders ADD delivery_lng FLOAT NULL;
END;
GO

IF COL_LENGTH(N'dbo.orders', N'distance_km') IS NULL
BEGIN
    ALTER TABLE dbo.orders ADD distance_km DECIMAL(6, 2) NULL;
END;
GO
