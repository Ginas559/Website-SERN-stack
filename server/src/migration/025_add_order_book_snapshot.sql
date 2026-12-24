IF OBJECT_ID(N'dbo.order_details', N'U') IS NULL
BEGIN
    THROW 51000, 'Cannot add order book snapshot: dbo.order_details does not exist.', 1;
END;

IF COL_LENGTH(N'dbo.order_details', N'book_title') IS NULL
BEGIN
    ALTER TABLE dbo.order_details ADD book_title NVARCHAR(255) NULL;
END;

IF COL_LENGTH(N'dbo.order_details', N'book_author') IS NULL
BEGIN
    ALTER TABLE dbo.order_details ADD book_author NVARCHAR(255) NULL;
END;

IF COL_LENGTH(N'dbo.order_details', N'book_isbn') IS NULL
BEGIN
    ALTER TABLE dbo.order_details ADD book_isbn VARCHAR(13) NULL;
END;

IF COL_LENGTH(N'dbo.order_details', N'book_publisher') IS NULL
BEGIN
    ALTER TABLE dbo.order_details ADD book_publisher NVARCHAR(255) NULL;
END;

IF COL_LENGTH(N'dbo.order_details', N'book_publication_year') IS NULL
BEGIN
    ALTER TABLE dbo.order_details ADD book_publication_year SMALLINT NULL;
END;

IF COL_LENGTH(N'dbo.order_details', N'book_edition') IS NULL
BEGIN
    ALTER TABLE dbo.order_details ADD book_edition NVARCHAR(100) NULL;
END;

IF COL_LENGTH(N'dbo.order_details', N'book_image') IS NULL
BEGIN
    ALTER TABLE dbo.order_details ADD book_image VARCHAR(255) NULL;
END;

IF COL_LENGTH(N'dbo.order_details', N'book_unit_price') IS NULL
BEGIN
    ALTER TABLE dbo.order_details ADD book_unit_price INT NULL;
END;

GO

UPDATE od
SET od.book_title = b.title,
    od.book_author = b.author,
    od.book_isbn = b.isbn,
    od.book_publisher = b.publisher,
    od.book_publication_year = b.publication_year,
    od.book_edition = b.edition,
    od.book_image = b.image,
    od.book_unit_price = CASE WHEN od.quantity > 0 THEN od.total / od.quantity ELSE 0 END
FROM dbo.order_details od
LEFT JOIN dbo.books b ON b.id = od.book_id
WHERE od.book_title IS NULL
   OR od.book_author IS NULL
   OR od.book_isbn IS NULL
   OR od.book_publisher IS NULL
   OR od.book_publication_year IS NULL
   OR od.book_edition IS NULL
   OR od.book_image IS NULL
   OR od.book_unit_price IS NULL;
