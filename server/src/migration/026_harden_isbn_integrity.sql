IF OBJECT_ID(N'dbo.order_details', N'U') IS NULL
BEGIN
    THROW 51000, 'Cannot harden ISBN integrity: dbo.order_details does not exist.', 1;
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.order_details')
      AND name = N'CK_order_details_book_isbn_13'
)
BEGIN
    EXEC sys.sp_executesql N'
        ALTER TABLE dbo.order_details
        ADD CONSTRAINT CK_order_details_book_isbn_13 CHECK (
            book_isbn IS NULL
            OR (
                LEN(book_isbn) = 13
                AND book_isbn NOT LIKE ''%[^0-9]%''
                AND (book_isbn LIKE ''978%'' OR book_isbn LIKE ''979%'')
                AND TRY_CONVERT(INT, SUBSTRING(book_isbn, 13, 1)) =
                    (10 - (
                        TRY_CONVERT(INT, SUBSTRING(book_isbn, 1, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(book_isbn, 2, 1))
                        + TRY_CONVERT(INT, SUBSTRING(book_isbn, 3, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(book_isbn, 4, 1))
                        + TRY_CONVERT(INT, SUBSTRING(book_isbn, 5, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(book_isbn, 6, 1))
                        + TRY_CONVERT(INT, SUBSTRING(book_isbn, 7, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(book_isbn, 8, 1))
                        + TRY_CONVERT(INT, SUBSTRING(book_isbn, 9, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(book_isbn, 10, 1))
                        + TRY_CONVERT(INT, SUBSTRING(book_isbn, 11, 1))
                        + 3 * TRY_CONVERT(INT, SUBSTRING(book_isbn, 12, 1))
                    ) % 10) % 10
            )
        );';
END;
