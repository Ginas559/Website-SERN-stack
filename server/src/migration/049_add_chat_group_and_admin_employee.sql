IF OBJECT_ID(N'dbo.Conversations', N'U') IS NULL OR OBJECT_ID(N'dbo.Users', N'U') IS NULL
BEGIN
    ;THROW 51047, 'Cannot alter chat tables: dbo.Conversations and dbo.Users are required.', 1;
END;

IF COL_LENGTH(N'dbo.Conversations', N'name') IS NULL
BEGIN
    ALTER TABLE dbo.Conversations
        ADD name NVARCHAR(120) NULL;
END;

IF COL_LENGTH(N'dbo.Conversations', N'created_by') IS NULL
BEGIN
    ALTER TABLE dbo.Conversations
        ADD created_by CHAR(36) NULL;
END;

IF NOT EXISTS (
    SELECT 1
    FROM sys.foreign_keys
    WHERE name = N'FK_Conversations_created_by'
      AND parent_object_id = OBJECT_ID(N'dbo.Conversations')
)
BEGIN
    EXEC(N'
        ALTER TABLE dbo.Conversations
            ADD CONSTRAINT FK_Conversations_created_by
                FOREIGN KEY (created_by) REFERENCES dbo.Users(id);
    ');
END;

IF EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE name = N'CK_Conversations_type_and_participants'
      AND parent_object_id = OBJECT_ID(N'dbo.Conversations')
)
BEGIN
    ALTER TABLE dbo.Conversations
        DROP CONSTRAINT CK_Conversations_type_and_participants;
END;

EXEC(N'
    ALTER TABLE dbo.Conversations
        ADD CONSTRAINT CK_Conversations_type_and_participants CHECK (
            (conversation_type = ''CUSTOMER_BRANCH''
                AND branch_id IS NOT NULL
                AND customer_id IS NOT NULL
                AND direct_user_one_id IS NULL
                AND direct_user_two_id IS NULL)
            OR
            (conversation_type IN (''EMPLOYEE_MANAGER'', ''ADMIN_MANAGER'', ''ADMIN_EMPLOYEE'')
                AND customer_id IS NULL
                AND direct_user_one_id IS NOT NULL
                AND direct_user_two_id IS NOT NULL
                AND direct_user_one_id < direct_user_two_id
                AND (
                    (conversation_type = ''EMPLOYEE_MANAGER'' AND branch_id IS NOT NULL)
                    OR (conversation_type IN (''ADMIN_MANAGER'', ''ADMIN_EMPLOYEE'') AND branch_id IS NULL)
                ))
            OR
            (conversation_type = ''GROUP''
                AND branch_id IS NULL
                AND customer_id IS NULL
                AND direct_user_one_id IS NULL
                AND direct_user_two_id IS NULL
                AND name IS NOT NULL
                AND LEN(LTRIM(RTRIM(name))) > 0)
        );
');
