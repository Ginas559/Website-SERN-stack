IF COL_LENGTH(N'dbo.discounts', N'promotion_scope') IS NULL
BEGIN
    ALTER TABLE dbo.discounts
        ADD promotion_scope VARCHAR(20) NOT NULL
            CONSTRAINT DF_discounts_promotion_scope DEFAULT ('ORDER');
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_discounts_promotion_scope'
      AND parent_object_id = OBJECT_ID(N'dbo.discounts')
)
BEGIN
    ALTER TABLE dbo.discounts
        ADD CONSTRAINT CK_discounts_promotion_scope
        CHECK (promotion_scope IN ('ORDER', 'SHIPPING'));
END;

-- Keep the existing behavior of legacy FREESHIP codes while making scope explicit.
UPDATE dbo.discounts
SET promotion_scope = 'SHIPPING'
WHERE UPPER(LTRIM(RTRIM(code))) LIKE 'FREESHIP%'
  AND promotion_scope = 'ORDER';

IF COL_LENGTH(N'dbo.orders', N'shipping_discount') IS NULL
BEGIN
    ALTER TABLE dbo.orders ADD shipping_discount INT NULL;
END;

IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys
    WHERE name = N'FK_orders_shipping_discounts'
      AND parent_object_id = OBJECT_ID(N'dbo.orders')
)
BEGIN
    ALTER TABLE dbo.orders
        ADD CONSTRAINT FK_orders_shipping_discounts
        FOREIGN KEY (shipping_discount) REFERENCES dbo.discounts(id) ON DELETE SET NULL;
END;
