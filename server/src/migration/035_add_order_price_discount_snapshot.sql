IF COL_LENGTH(N'dbo.order_details', N'book_original_unit_price') IS NULL
BEGIN
    ALTER TABLE dbo.order_details ADD book_original_unit_price INT NULL;
END;
GO

IF COL_LENGTH(N'dbo.order_details', N'book_applied_discount_percent') IS NULL
BEGIN
    ALTER TABLE dbo.order_details ADD book_applied_discount_percent TINYINT NULL;
END;
GO

IF COL_LENGTH(N'dbo.order_details', N'book_promotion_type') IS NULL
BEGIN
    ALTER TABLE dbo.order_details ADD book_promotion_type VARCHAR(20) NULL;
END;
GO

UPDATE dbo.order_details
SET book_original_unit_price = COALESCE(book_original_unit_price, book_unit_price),
    book_applied_discount_percent = COALESCE(book_applied_discount_percent, 0),
    book_promotion_type = COALESCE(book_promotion_type, 'UNKNOWN')
WHERE book_original_unit_price IS NULL
   OR book_applied_discount_percent IS NULL
   OR book_promotion_type IS NULL;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_order_details_book_applied_discount_percent'
      AND parent_object_id = OBJECT_ID(N'dbo.order_details')
)
BEGIN
    ALTER TABLE dbo.order_details
        ADD CONSTRAINT CK_order_details_book_applied_discount_percent
        CHECK (book_applied_discount_percent BETWEEN 0 AND 100);
END;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_order_details_book_promotion_type'
      AND parent_object_id = OBJECT_ID(N'dbo.order_details')
)
BEGIN
    ALTER TABLE dbo.order_details
        ADD CONSTRAINT CK_order_details_book_promotion_type
        CHECK (book_promotion_type IN ('FLASH_SALE', 'REGULAR', 'NONE', 'UNKNOWN'));
END;
