IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
BEGIN
    THROW 51042, 'Cannot remove dbo.Users.username: dbo.Users does not exist.', 1;
END;
GO

IF EXISTS (
    SELECT 1
    FROM sys.key_constraints
    WHERE name = N'UQ_users_username'
      AND parent_object_id = OBJECT_ID(N'dbo.Users')
)
BEGIN
    ALTER TABLE dbo.Users DROP CONSTRAINT UQ_users_username;
END;
GO

IF COL_LENGTH(N'dbo.Users', N'username') IS NOT NULL
BEGIN
    ALTER TABLE dbo.Users DROP COLUMN username;
END;
GO
