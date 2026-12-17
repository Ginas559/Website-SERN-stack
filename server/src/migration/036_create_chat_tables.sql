IF OBJECT_ID(N'dbo.Users', N'U') IS NULL OR OBJECT_ID(N'dbo.branches', N'U') IS NULL
BEGIN
    ;THROW 51036, 'Cannot create chat tables: dbo.Users and dbo.branches are required.', 1;
END;

CREATE TABLE dbo.Conversations (
    id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Conversations PRIMARY KEY,
    conversation_type VARCHAR(24) NOT NULL,
    branch_id INT NULL,
    customer_id CHAR(36) NULL,
    direct_user_one_id CHAR(36) NULL,
    direct_user_two_id CHAR(36) NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_Conversations_created_at DEFAULT (SYSUTCDATETIME()),
    updated_at DATETIME2 NOT NULL CONSTRAINT DF_Conversations_updated_at DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT FK_Conversations_branches FOREIGN KEY (branch_id) REFERENCES dbo.branches(id),
    CONSTRAINT FK_Conversations_customer FOREIGN KEY (customer_id) REFERENCES dbo.Users(id),
    CONSTRAINT FK_Conversations_direct_user_one FOREIGN KEY (direct_user_one_id) REFERENCES dbo.Users(id),
    CONSTRAINT FK_Conversations_direct_user_two FOREIGN KEY (direct_user_two_id) REFERENCES dbo.Users(id),
    CONSTRAINT CK_Conversations_type_and_participants CHECK (
        (conversation_type = 'CUSTOMER_BRANCH'
            AND branch_id IS NOT NULL
            AND customer_id IS NOT NULL
            AND direct_user_one_id IS NULL
            AND direct_user_two_id IS NULL)
        OR
        (conversation_type IN ('EMPLOYEE_MANAGER', 'ADMIN_MANAGER')
            AND customer_id IS NULL
            AND direct_user_one_id IS NOT NULL
            AND direct_user_two_id IS NOT NULL
            AND direct_user_one_id < direct_user_two_id
            AND (
                (conversation_type = 'EMPLOYEE_MANAGER' AND branch_id IS NOT NULL)
                OR (conversation_type = 'ADMIN_MANAGER' AND branch_id IS NULL)
            ))
    )
);

CREATE UNIQUE NONCLUSTERED INDEX UX_Conversations_customer_branch
    ON dbo.Conversations(customer_id, branch_id)
    WHERE conversation_type = 'CUSTOMER_BRANCH';

CREATE UNIQUE NONCLUSTERED INDEX UX_Conversations_direct_pair
    ON dbo.Conversations(conversation_type, direct_user_one_id, direct_user_two_id)
    WHERE direct_user_one_id IS NOT NULL;

CREATE NONCLUSTERED INDEX IX_Conversations_branch_updated
    ON dbo.Conversations(branch_id, updated_at DESC, id DESC)
    WHERE conversation_type = 'CUSTOMER_BRANCH';

CREATE NONCLUSTERED INDEX IX_Conversations_customer_updated
    ON dbo.Conversations(customer_id, updated_at DESC, id DESC)
    WHERE conversation_type = 'CUSTOMER_BRANCH';

CREATE TABLE dbo.ConversationMembers (
    conversation_id INT NOT NULL,
    user_id CHAR(36) NOT NULL,
    last_read_at DATETIME2 NULL,
    CONSTRAINT PK_ConversationMembers PRIMARY KEY (conversation_id, user_id),
    CONSTRAINT FK_ConversationMembers_conversation FOREIGN KEY (conversation_id) REFERENCES dbo.Conversations(id),
    CONSTRAINT FK_ConversationMembers_user FOREIGN KEY (user_id) REFERENCES dbo.Users(id)
);

CREATE NONCLUSTERED INDEX IX_ConversationMembers_user_conversation
    ON dbo.ConversationMembers(user_id, conversation_id);

CREATE TABLE dbo.Messages (
    id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_Messages PRIMARY KEY,
    conversation_id INT NOT NULL,
    sender_id CHAR(36) NOT NULL,
    content NVARCHAR(2000) NOT NULL,
    client_message_id UNIQUEIDENTIFIER NOT NULL,
    created_at DATETIME2 NOT NULL CONSTRAINT DF_Messages_created_at DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT FK_Messages_conversation FOREIGN KEY (conversation_id) REFERENCES dbo.Conversations(id),
    CONSTRAINT FK_Messages_sender FOREIGN KEY (sender_id) REFERENCES dbo.Users(id),
    CONSTRAINT CK_Messages_content_not_empty CHECK (LEN(LTRIM(RTRIM(content))) > 0),
    CONSTRAINT UQ_Messages_idempotency UNIQUE (conversation_id, sender_id, client_message_id)
);

CREATE NONCLUSTERED INDEX IX_Messages_conversation_id
    ON dbo.Messages(conversation_id, id DESC);
