IF OBJECT_ID(N'dbo.books', N'U') IS NULL
BEGIN
    THROW 51040, N'Table dbo.books does not exist.', 1;
END
GO

IF COL_LENGTH(N'dbo.books', N'purchase_price') IS NOT NULL
BEGIN
    DECLARE @dropConstraintsSql NVARCHAR(MAX) = N'';

    SELECT @dropConstraintsSql += N'ALTER TABLE dbo.books DROP CONSTRAINT ' + QUOTENAME(dc.name) + N';'
    FROM sys.default_constraints dc
    INNER JOIN sys.columns c
        ON c.object_id = dc.parent_object_id
       AND c.column_id = dc.parent_column_id
    WHERE dc.parent_object_id = OBJECT_ID(N'dbo.books')
      AND c.name = N'purchase_price';

    SELECT @dropConstraintsSql += N'ALTER TABLE dbo.books DROP CONSTRAINT ' + QUOTENAME(cc.name) + N';'
    FROM sys.check_constraints cc
    INNER JOIN sys.columns c
        ON c.object_id = cc.parent_object_id
       AND c.column_id = cc.parent_column_id
    WHERE cc.parent_object_id = OBJECT_ID(N'dbo.books')
      AND c.name = N'purchase_price';

    IF LEN(@dropConstraintsSql) > 0
    BEGIN
        EXEC sp_executesql @dropConstraintsSql;
    END

    ALTER TABLE dbo.books DROP COLUMN purchase_price;
END
GO
