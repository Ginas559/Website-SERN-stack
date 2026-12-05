IF OBJECT_ID(N'dbo.books', N'U') IS NULL
BEGIN
    THROW 51000, 'Cannot create branches and inventory: dbo.books does not exist.', 1;
END;

IF OBJECT_ID(N'dbo.branches', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.branches (
        id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_branches PRIMARY KEY,
        code VARCHAR(20) NOT NULL,
        name NVARCHAR(255) NOT NULL,
        address NVARCHAR(500) NOT NULL,
        phone VARCHAR(20) NULL,
        province_id INT NOT NULL CONSTRAINT DF_branches_province_id DEFAULT (202),
        province_name NVARCHAR(100) NOT NULL CONSTRAINT DF_branches_province_name DEFAULT (N'TP. Hồ Chí Minh'),
        district_id INT NOT NULL,
        district_name NVARCHAR(100) NULL,
        ward_code VARCHAR(50) NULL,
        ward_name NVARCHAR(100) NULL,
        ghn_shop_id VARCHAR(50) NULL,
        is_default BIT NOT NULL CONSTRAINT DF_branches_is_default DEFAULT (0),
        is_active BIT NOT NULL CONSTRAINT DF_branches_is_active DEFAULT (1),
        isDelete TINYINT NOT NULL CONSTRAINT DF_branches_isDelete DEFAULT (0),
        createdAt DATETIME2 NOT NULL CONSTRAINT DF_branches_createdAt DEFAULT (SYSUTCDATETIME()),
        updatedAt DATETIME2 NOT NULL CONSTRAINT DF_branches_updatedAt DEFAULT (SYSUTCDATETIME())
    );
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'UX_branches_code'
      AND object_id = OBJECT_ID(N'dbo.branches')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX UX_branches_code
        ON dbo.branches(code)
        WHERE isDelete = 0;
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'UX_branches_default'
      AND object_id = OBJECT_ID(N'dbo.branches')
)
BEGIN
    CREATE UNIQUE NONCLUSTERED INDEX UX_branches_default
        ON dbo.branches(is_default)
        WHERE is_default = 1 AND isDelete = 0;
END;

IF NOT EXISTS (
    SELECT 1
    FROM dbo.branches
    WHERE code = 'CN01' AND isDelete = 0
)
BEGIN
    INSERT INTO dbo.branches (
        code,
        name,
        address,
        province_id,
        province_name,
        district_id,
        district_name,
        is_default,
        is_active,
        isDelete
    )
    VALUES (
        'CN01',
        N'Chi nhánh Chính (TP.HCM)',
        N'TP. Thủ Đức, TP. Hồ Chí Minh',
        202,
        N'TP. Hồ Chí Minh',
        3695,
        N'Thành phố Thủ Đức',
        1,
        1,
        0
    );
END;

IF OBJECT_ID(N'dbo.branch_inventory', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.branch_inventory (
        branch_id INT NOT NULL,
        book_id INT NOT NULL,
        quantity INT NOT NULL CONSTRAINT DF_branch_inventory_quantity DEFAULT (0) CONSTRAINT CK_branch_inventory_quantity CHECK (quantity >= 0),
        updatedAt DATETIME2 NOT NULL CONSTRAINT DF_branch_inventory_updatedAt DEFAULT (SYSUTCDATETIME()),
        CONSTRAINT PK_branch_inventory PRIMARY KEY (branch_id, book_id),
        CONSTRAINT FK_branch_inventory_branches FOREIGN KEY (branch_id) REFERENCES dbo.branches(id),
        CONSTRAINT FK_branch_inventory_books FOREIGN KEY (book_id) REFERENCES dbo.books(id) ON DELETE CASCADE
    );
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = N'IX_branch_inventory_book_id'
      AND object_id = OBJECT_ID(N'dbo.branch_inventory')
)
BEGIN
    CREATE NONCLUSTERED INDEX IX_branch_inventory_book_id
        ON dbo.branch_inventory(book_id);
END;

DECLARE @defaultBranchId INT;
SELECT TOP 1 @defaultBranchId = id
FROM dbo.branches
WHERE is_default = 1 AND isDelete = 0
ORDER BY id ASC;

IF @defaultBranchId IS NOT NULL
BEGIN
    INSERT INTO dbo.branch_inventory (branch_id, book_id, quantity)
    SELECT @defaultBranchId, b.id, CASE WHEN b.quantity >= 0 THEN b.quantity ELSE 0 END
    FROM dbo.books b
    WHERE NOT EXISTS (
        SELECT 1
        FROM dbo.branch_inventory bi
        WHERE bi.branch_id = @defaultBranchId
          AND bi.book_id = b.id
    );
END;
