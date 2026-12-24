IF OBJECT_ID(N'dbo.store_policies', N'U') IS NOT NULL
BEGIN
    DELETE FROM dbo.store_policies
    WHERE policy_key = N'shipping_standard_fee';
END;
GO
