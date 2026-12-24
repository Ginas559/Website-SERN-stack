IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
BEGIN
    ;THROW 51000, 'Cannot extend internal staff roles: dbo.Users does not exist.', 1;
END;

IF COL_LENGTH(N'dbo.Users', N'role') IS NULL
BEGIN
    ;THROW 51001, 'Cannot extend internal staff roles: dbo.Users.role does not exist.', 1;
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.columns AS c
    INNER JOIN sys.types AS t ON t.user_type_id = c.user_type_id
    WHERE c.object_id = OBJECT_ID(N'dbo.Users')
      AND c.name = N'role'
      AND t.name = N'varchar'
      AND t.is_user_defined = 0
      AND c.max_length = 20
      AND c.is_nullable = 0
)
BEGIN
    ;THROW 51008, 'Cannot extend internal staff roles: dbo.Users.role must be VARCHAR(20) NOT NULL.', 1;
END;

IF EXISTS (
    SELECT 1
    FROM dbo.Users
    WHERE role IS NULL
       OR role NOT IN ('Customer', 'Admin', 'Shipper', 'Manager', 'Employee')
)
BEGIN
    ;THROW 51002, 'Cannot extend internal staff roles: unsupported role values exist.', 1;
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.Users')
      AND name = N'CK_users_role'
      AND is_disabled = 0
      AND is_not_trusted = 0
      AND definition COLLATE Latin1_General_100_BIN2 IN (
          N'role IN (''Customer'', ''Admin'', ''Shipper'')',
          N'(role IN (''Customer'', ''Admin'', ''Shipper''))',
          N'([role] IN (''Customer'', ''Admin'', ''Shipper''))',
          N'([role]=''Customer'' OR [role]=''Admin'' OR [role]=''Shipper'')',
          N'([role]=''Customer'' OR [role]=''Shipper'' OR [role]=''Admin'')',
          N'([role]=''Admin'' OR [role]=''Customer'' OR [role]=''Shipper'')',
          N'([role]=''Admin'' OR [role]=''Shipper'' OR [role]=''Customer'')',
          N'([role]=''Shipper'' OR [role]=''Customer'' OR [role]=''Admin'')',
          N'([role]=''Shipper'' OR [role]=''Admin'' OR [role]=''Customer'')'
      )
)
BEGIN
    ;THROW 51003, 'Cannot extend internal staff roles: CK_users_role does not match the trusted Customer/Admin/Shipper constraint.', 1;
END;

IF EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.Users')
      AND name <> N'CK_users_role'
      AND definition LIKE N'%role%'
)
BEGIN
    ;THROW 51004, 'Cannot extend internal staff roles: an unexpected role check constraint exists.', 1;
END;

IF COL_LENGTH(N'dbo.Users', N'cccd') IS NOT NULL
BEGIN
    ;THROW 51005, 'Cannot add dbo.Users.cccd: the column already exists and requires inspection.', 1;
END;

IF EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID(N'dbo.Users')
      AND name = N'CK_users_cccd_format'
)
BEGIN
    ;THROW 51006, 'Cannot add CCCD validation: CK_users_cccd_format already exists.', 1;
END;

IF EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.Users')
      AND name = N'UX_users_cccd_not_null'
)
BEGIN
    ;THROW 51007, 'Cannot add CCCD uniqueness: UX_users_cccd_not_null already exists.', 1;
END;

ALTER TABLE dbo.Users DROP CONSTRAINT CK_users_role;

ALTER TABLE dbo.Users WITH CHECK
    ADD CONSTRAINT CK_users_role
    CHECK (role IN ('Customer', 'Admin', 'Shipper', 'Manager', 'Employee'));

ALTER TABLE dbo.Users CHECK CONSTRAINT CK_users_role;

-- CCCD is a 12-digit string to preserve leading zeroes; NULL remains valid for existing accounts.
ALTER TABLE dbo.Users
    ADD cccd NVARCHAR(12) NULL;

-- Reject empty and non-digit values rather than normalizing them.
EXEC sys.sp_executesql N'
    ALTER TABLE dbo.Users WITH CHECK
        ADD CONSTRAINT CK_users_cccd_format
        CHECK (
            cccd IS NULL
            OR (
                DATALENGTH(cccd) = 24
                AND cccd COLLATE Latin1_General_100_BIN2 NOT LIKE N''%[^0-9]%''
            )
        );
';

EXEC sys.sp_executesql N'
    CREATE UNIQUE INDEX UX_users_cccd_not_null
        ON dbo.Users(cccd)
        WHERE cccd IS NOT NULL;
';
