IF OBJECT_ID(N'dbo.books', N'U') IS NULL
BEGIN
    THROW 51000, 'Cannot add book ISBN metadata: dbo.books does not exist.', 1;
END;

IF COL_LENGTH(N'dbo.books', N'isbn') IS NULL
BEGIN
    ALTER TABLE dbo.books ADD isbn VARCHAR(13) NULL;
END;

IF COL_LENGTH(N'dbo.books', N'publisher') IS NULL
BEGIN
    ALTER TABLE dbo.books ADD publisher NVARCHAR(255) NULL;
END;

IF COL_LENGTH(N'dbo.books', N'publication_year') IS NULL
BEGIN
    ALTER TABLE dbo.books ADD publication_year SMALLINT NULL;
END;

IF COL_LENGTH(N'dbo.books', N'edition') IS NULL
BEGIN
    ALTER TABLE dbo.books ADD edition NVARCHAR(100) NULL;
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.books')
      AND name = N'CK_books_isbn_13'
)
BEGIN
    EXEC sys.sp_executesql N'
        ALTER TABLE dbo.books
        ADD CONSTRAINT CK_books_isbn_13 CHECK (
            isbn IS NULL
            OR (
                LEN(isbn) = 13
                AND isbn NOT LIKE ''%[^0-9]%''
                AND (isbn LIKE ''978%'' OR isbn LIKE ''979%'')
                AND TRY_CONVERT(INT, SUBSTRING(isbn, 13, 1)) =
                    (10 - (
                        TRY_CONVERT(INT, SUBSTRING(isbn, 1, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(isbn, 2, 1))
                        + TRY_CONVERT(INT, SUBSTRING(isbn, 3, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(isbn, 4, 1))
                        + TRY_CONVERT(INT, SUBSTRING(isbn, 5, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(isbn, 6, 1))
                        + TRY_CONVERT(INT, SUBSTRING(isbn, 7, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(isbn, 8, 1))
                        + TRY_CONVERT(INT, SUBSTRING(isbn, 9, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(isbn, 10, 1))
                        + TRY_CONVERT(INT, SUBSTRING(isbn, 11, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(isbn, 12, 1))
                    ) % 10) % 10
            )
        );';
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.books')
      AND name = N'CK_books_publication_year'
)
BEGIN
    EXEC sys.sp_executesql N'
        ALTER TABLE dbo.books
        ADD CONSTRAINT CK_books_publication_year CHECK (
            publication_year IS NULL OR publication_year BETWEEN 1000 AND 2100
        );';
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.books')
      AND name = N'UX_books_isbn_active'
)
BEGIN
    EXEC sys.sp_executesql N'
        CREATE UNIQUE INDEX UX_books_isbn_active
        ON dbo.books (isbn)
        WHERE isDelete = 0 AND isbn IS NOT NULL;';
END;
