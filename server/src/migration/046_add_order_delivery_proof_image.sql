IF OBJECT_ID(N'dbo.orders', N'U') IS NULL
BEGIN
    ;THROW 51046, 'Cannot add delivery proof image: dbo.orders is required.', 1;
END;
GO

IF COL_LENGTH(N'dbo.orders', N'delivery_proof_image') IS NULL
BEGIN
    ALTER TABLE dbo.orders ADD delivery_proof_image NVARCHAR(255) NULL;
END;
GO
