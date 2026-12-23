IF OBJECT_ID(N'dbo.store_policies', N'U') IS NOT NULL
   AND NOT EXISTS (
       SELECT 1
       FROM dbo.store_policies
       WHERE policy_key = N'shipping_per_km_fee'
   )
BEGIN
    INSERT INTO dbo.store_policies (policy_key, policy_value, value_type, description, createdAt, updatedAt)
    VALUES (
        N'shipping_per_km_fee',
        N'5000',
        'INT',
        N'Phí giao nội thành trên mỗi km quãng đường (VNĐ/km)',
        SYSUTCDATETIME(),
        SYSUTCDATETIME()
    );
END;
