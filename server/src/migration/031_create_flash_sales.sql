CREATE TABLE dbo.flash_sales (
    id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    name NVARCHAR(120) NOT NULL,
    discount_percent TINYINT NOT NULL,
    starts_at DATETIME2(0) NOT NULL,
    ends_at DATETIME2(0) NOT NULL,
    is_deleted BIT NOT NULL CONSTRAINT DF_flash_sales_is_deleted DEFAULT (0),
    created_at DATETIME2(0) NOT NULL CONSTRAINT DF_flash_sales_created_at DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_flash_sales_discount_percent CHECK (discount_percent BETWEEN 1 AND 100),
    CONSTRAINT CK_flash_sales_window CHECK (ends_at > starts_at)
);
GO

CREATE TABLE dbo.flash_sale_books (
    flash_sale_id INT NOT NULL,
    book_id INT NOT NULL,
    CONSTRAINT PK_flash_sale_books PRIMARY KEY (flash_sale_id, book_id),
    CONSTRAINT FK_flash_sale_books_sales FOREIGN KEY (flash_sale_id) REFERENCES dbo.flash_sales(id),
    CONSTRAINT FK_flash_sale_books_books FOREIGN KEY (book_id) REFERENCES dbo.books(id)
);
GO

CREATE INDEX IX_flash_sales_window ON dbo.flash_sales(is_deleted, starts_at, ends_at);
CREATE INDEX IX_flash_sale_books_book_id ON dbo.flash_sale_books(book_id, flash_sale_id);
