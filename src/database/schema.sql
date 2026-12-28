-- ==========================================================
-- UniFlow Database Schema (MS SQL Server)
-- Updated with Summary table, Project reminder/auto-summary/cooldown fields,
-- Task rework-requested status, and removal of Reminder table & legacy summary/extraction fields
-- ==========================================================
IF DB_ID(N'UniFlowDB') IS NULL
    CREATE DATABASE UniFlowDB;
GO

USE UniFlowDB;
GO

SET QUOTED_IDENTIFIER ON;
GO

-- 1. User Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'User')
BEGIN
    CREATE TABLE [User] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        -- Username identity is case-sensitive: Alice and alice may coexist.
        -- UNIQUE must use the same collation as auth lookups, including concurrent inserts.
        -- Keep NVARCHAR(100) for existing data; the API enforces 5-24 ASCII characters.
        [user_name] NVARCHAR(100) COLLATE SQL_Latin1_General_CP1_CS_AS NOT NULL UNIQUE,
        -- Stores a password hash, not the raw password or its 72-byte bcrypt input limit.
        [password] NVARCHAR(255) NOT NULL,
        -- Keep Unicode capacity; NFC and the 8-50 code-point policy are enforced by the API.
        [fullname] NVARCHAR(100) NOT NULL
    );
END;
GO

-- 2. Role Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Role')
BEGIN
    CREATE TABLE [Role] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [name] NVARCHAR(50) NOT NULL UNIQUE
    );
END;
GO

-- 3. Project Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Project')
BEGIN
    CREATE TABLE [Project] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [name] NVARCHAR(100) NOT NULL,
        [server_id] NVARCHAR(100) NOT NULL UNIQUE,
        [platform] NVARCHAR(50) NOT NULL,
        [latest_summarization_time] DATETIME NULL,
        [latest_extraction_time] DATETIME NULL,
        [auto_summary_interval_minutes] INT NOT NULL DEFAULT 1440,
        [auto_extract_interval_minutes] INT NOT NULL DEFAULT 1440,
        [llm_cooldown_minutes] INT NOT NULL DEFAULT 30,
        [max_messages_per_llm_run] INT NOT NULL DEFAULT 200,
        [latest_reminder_time] DATETIME NOT NULL DEFAULT GETUTCDATE(),
        [reminder_interval_minutes] INT NOT NULL DEFAULT 1440,
        [auto_summary_enabled] BIT NOT NULL DEFAULT 0,
        [auto_extract_enabled] BIT NOT NULL DEFAULT 0,
        [summarization_status] NVARCHAR(20) NOT NULL DEFAULT 'idle',
        [extraction_status] NVARCHAR(20) NOT NULL DEFAULT 'idle',
        -- BYO-LLM: policy, run lease, cursors and retry times (project-byo-llm-database.md)
        [ai_limits_unlocked] BIT NOT NULL CONSTRAINT [DF_Project_AiLimitsUnlocked] DEFAULT 0,
        [ai_key_revision] BIGINT NOT NULL CONSTRAINT [DF_Project_AiKeyRevision] DEFAULT 0,
        [ai_run_token] VARCHAR(36) NULL,
        [ai_run_expires_at] DATETIME2(6) NULL,
        [ai_run_called_at] DATETIME2(6) NULL,
        [last_llm_run_at] DATETIME2(6) NULL,
        [summary_cursor_time] DATETIME2(6) NULL,
        [summary_cursor_id] BIGINT NULL,
        [extract_cursor_time] DATETIME2(6) NULL,
        [extract_cursor_id] BIGINT NULL,
        [summary_retry_at] DATETIME2(6) NULL,
        [extract_retry_at] DATETIME2(6) NULL,
        CONSTRAINT [CK_Project_Platform] CHECK ([platform] IN ('Discord', 'Telegram')),
        CONSTRAINT [CK_Project_ReminderInterval] CHECK ([reminder_interval_minutes] >= 30),
        CONSTRAINT [CK_Project_AutoSummaryInterval] CHECK ([auto_summary_interval_minutes] > 0),
        CONSTRAINT [CK_Project_AutoExtractInterval] CHECK ([auto_extract_interval_minutes] > 0),
        CONSTRAINT [CK_Project_LlmCooldownMinutes] CHECK ([llm_cooldown_minutes] >= 0),
        CONSTRAINT [CK_Project_LlmMaxMessages] CHECK ([max_messages_per_llm_run] > 0),
        CONSTRAINT [CK_Project_SummarizationStatus] CHECK ([summarization_status] IN ('idle', 'processing', 'failed', 'completed')),
        CONSTRAINT [CK_Project_ExtractionStatus] CHECK ([extraction_status] IN ('idle', 'processing', 'failed', 'completed'))
    );
END;
GO

-- 4. Project_Api_Key table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Project_Api_Key')
BEGIN
    CREATE TABLE [Project_Api_Key] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [project_id] INT NOT NULL,
        [key_ciphertext] VARBINARY(1024) NOT NULL,
        [key_fingerprint] BINARY(32) NOT NULL,
        [key_hint] NVARCHAR(9) NOT NULL,
        CONSTRAINT [FK_Project_Api_Key_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]) ON DELETE NO ACTION
    );
END;
GO

-- 4b. Project_Ai_Model_Retry table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Project_Ai_Model_Retry')
BEGIN
    CREATE TABLE [Project_Ai_Model_Retry] (
        [key_id] INT NOT NULL,
        [model] NVARCHAR(128) NOT NULL,
        [retry_at] DATETIME2(6) NOT NULL,
        CONSTRAINT [PK_Project_Ai_Model_Retry] PRIMARY KEY ([key_id], [model]),
        CONSTRAINT [FK_Project_Ai_Model_Retry_Key] FOREIGN KEY ([key_id])
            REFERENCES [Project_Api_Key]([id]) ON DELETE CASCADE
    );
END;
GO

-- Duplicate fingerprints are rejected per project (filtered while legacy rows have NULLs).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Project_Api_Key_Project_Fingerprint')
    CREATE UNIQUE NONCLUSTERED INDEX [UX_Project_Api_Key_Project_Fingerprint]
    ON [Project_Api_Key]([project_id], [key_fingerprint])
    WHERE [key_fingerprint] IS NOT NULL;
GO

-- 5. Summary Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Summary')
BEGIN
    CREATE TABLE [Summary] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [checkpoint] DATETIME NOT NULL DEFAULT GETUTCDATE(),
        [summary] NVARCHAR(MAX) NOT NULL,
        [project_id] INT NOT NULL,
        CONSTRAINT [FK_Summary_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]) ON DELETE NO ACTION
    );
END;
GO

-- 6. Project_Member Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Project_Member')
BEGIN
    CREATE TABLE [Project_Member] (
        [project_id] INT NOT NULL,
        [user_id] INT NOT NULL,
        [messaging_account_id] NVARCHAR(100) NOT NULL,
        [role_id] INT NOT NULL,
        [is_read_remind] BIT NOT NULL DEFAULT 1,
        [private_channel_id] NVARCHAR(100) NULL,
        CONSTRAINT [PK_Project_Member] PRIMARY KEY ([project_id], [user_id]),
        CONSTRAINT [FK_Project_Member_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Project_Member_User] FOREIGN KEY ([user_id]) REFERENCES [User]([id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Project_Member_Role] FOREIGN KEY ([role_id]) REFERENCES [Role]([id]) ON DELETE CASCADE
    );
END;
GO

CREATE UNIQUE NONCLUSTERED INDEX IX_User_Private_Channel ON Project_Member(private_channel_id)
WHERE private_channel_id IS NOT NULL;

-- 7. Sprint Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Sprint')
BEGIN
    CREATE TABLE [Sprint] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [name] NVARCHAR(100) NOT NULL,
        [description] NVARCHAR(MAX) NULL,
        [start_date] DATETIME NOT NULL,
        [end_date] DATETIME NOT NULL,
        [project_id] INT NOT NULL,
        [is_proposed] BIT NOT NULL DEFAULT 0,
        CONSTRAINT [CK_Sprint_Dates] CHECK ([end_date] >= [start_date]),
        CONSTRAINT [FK_Sprint_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]) ON DELETE NO ACTION
    );
END;
GO

-- 8. Purpose Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Purpose')
BEGIN
    CREATE TABLE [Purpose] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [description] NVARCHAR(MAX) NULL,
        [project_id] INT NOT NULL,
        [is_proposed] BIT NOT NULL DEFAULT 0,
        CONSTRAINT [FK_Purpose_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]) ON DELETE NO ACTION
    );
END;
GO

-- 9. Task Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Task')
BEGIN
    CREATE TABLE [Task] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [title] NVARCHAR(100) NOT NULL,
        [description] NVARCHAR(MAX) NULL,
        [assigned_time] DATETIME NOT NULL DEFAULT GETUTCDATE(),
        [due_date] DATETIME NOT NULL,
        [submission_date] DATETIME NULL,
        [complete_time] DATETIME NULL,
        [status] NVARCHAR(50) NOT NULL DEFAULT 'pending-accept',
        [personal] BIT NOT NULL DEFAULT 0,
        [parent_task_id] INT NULL,
        [user_id] INT NOT NULL,
        [project_id] INT NOT NULL,
        [sprint_id] INT NULL,
        [purpose_id] INT NULL,
        [review] NVARCHAR(MAX) NULL,
        CONSTRAINT [CK_Task_Status] CHECK ([status] IN ('pending-accept', 'to-do', 'on-going', 'in-review', 'rework-requested', 'done')),
        CONSTRAINT [CK_Task_DueDate] CHECK ([due_date] >= [assigned_time]),
        CONSTRAINT [CK_Task_SubmissionDate] CHECK ([submission_date] IS NULL OR [submission_date] >= [assigned_time]),
        CONSTRAINT [CK_Task_CompleteDate] CHECK ([complete_time] IS NULL OR [complete_time] >= [assigned_time]),
        CONSTRAINT [FK_Task_Parent] FOREIGN KEY ([parent_task_id]) REFERENCES [Task]([id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Task_User] FOREIGN KEY ([user_id]) REFERENCES [User]([id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Task_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Task_Sprint] FOREIGN KEY ([sprint_id]) REFERENCES [Sprint]([id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Task_Purpose] FOREIGN KEY ([purpose_id]) REFERENCES [Purpose]([id]) ON DELETE NO ACTION
    );
END;
GO

-- 10. Resource Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Resource')
BEGIN
    CREATE TABLE [Resource] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [url] NVARCHAR(MAX) NOT NULL,
        [task_id] INT NOT NULL,
        CONSTRAINT [FK_Resource_Task] FOREIGN KEY ([task_id]) REFERENCES [Task]([id]) ON DELETE CASCADE
    );
END;
GO

-- 11. Notification Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Notification')
BEGIN
    CREATE TABLE [Notification] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [content] NVARCHAR(MAX) NOT NULL,
        [date] DATETIME NOT NULL DEFAULT GETUTCDATE(),
        [project_id] INT NOT NULL,
        [task_id] INT NULL,
        [event] NVARCHAR(50) NOT NULL DEFAULT 'assigned',
        CONSTRAINT [CK_Notification_Event] CHECK ([event] IN (
            'assigned',
            'submitted_for_review',
            'task_updated',
            'rework-requested',
            'completed',
            'resent',
            'feedback_rejected',
            'feedback',
            'summary_created',
            'reply',
            'performance_review_reminder',
            'project_invitation'
        )),
        CONSTRAINT [FK_Notification_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Notification_Task] FOREIGN KEY ([task_id]) REFERENCES [Task]([id]) ON DELETE CASCADE
    );
END;
GO

-- 12. Notification_User Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Notification_User')
BEGIN
    CREATE TABLE [Notification_User] (
        [notification_id] INT NOT NULL,
        [user_id] INT NOT NULL,
        [status] NVARCHAR(20) NOT NULL DEFAULT 'unread',
        CONSTRAINT [PK_Notification_User] PRIMARY KEY ([notification_id], [user_id]),
        CONSTRAINT [CK_Notification_User_Status] CHECK ([status] IN ('unread', 'read')),
        CONSTRAINT [FK_Notification_User_Notification] FOREIGN KEY ([notification_id]) REFERENCES [Notification]([id]) ON DELETE CASCADE,
        CONSTRAINT [FK_Notification_User_User] FOREIGN KEY ([user_id]) REFERENCES [User]([id]) ON DELETE NO ACTION
    );
END;
GO

-- Project invitations migration (also run this block on existing databases).
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints
               WHERE name = 'CK_Notification_Event' AND definition LIKE '%project_invitation%')
BEGIN
    ALTER TABLE [Notification] DROP CONSTRAINT [CK_Notification_Event];
    ALTER TABLE [Notification] WITH CHECK ADD CONSTRAINT [CK_Notification_Event]
        CHECK ([event] IN ('assigned', 'submitted_for_review', 'task_updated', 'rework-requested',
            'completed', 'resent', 'feedback_rejected', 'feedback', 'summary_created', 'reply',
            'performance_review_reminder', 'project_invitation'));
END;

IF OBJECT_ID(N'dbo.Project_Invitation', N'U') IS NULL
BEGIN
    CREATE TABLE [Project_Invitation] (
        [notification_id] INT PRIMARY KEY REFERENCES [Notification]([id]) ON DELETE CASCADE,
        [project_id] INT NOT NULL REFERENCES [Project]([id]),
        [user_id] INT NOT NULL REFERENCES [User]([id]),
        [inviter_id] INT NOT NULL REFERENCES [User]([id]),
        [messaging_account_id] NVARCHAR(100) NOT NULL,
        [status] NVARCHAR(10) NOT NULL DEFAULT 'pending'
            CHECK ([status] IN ('pending', 'accepted', 'declined')),
        CHECK ([user_id] <> [inviter_id])
    );
    CREATE UNIQUE INDEX [UX_Invitation_PendingUser]
        ON [Project_Invitation] ([project_id], [user_id]) WHERE [status] = 'pending';
    CREATE UNIQUE INDEX [UX_Invitation_PendingAccount]
        ON [Project_Invitation] ([project_id], [messaging_account_id]) WHERE [status] = 'pending';
END;
COMMIT;
GO
-- End project invitations migration.

-- 13. Feedback Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Feedback')
BEGIN
    CREATE TABLE [Feedback] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [task_id] INT NOT NULL,
        [member_feedback] NVARCHAR(MAX) NULL,
        [manager_response] NVARCHAR(MAX) NULL,
        [reason] NVARCHAR(50) NOT NULL DEFAULT 'deadline',
        [requested_due_date] DATETIME NULL,
        [status] NVARCHAR(20) NOT NULL DEFAULT 'open',
        CHECK ([reason] IN ('deadline', 'scope', 'assignee', 'other')),
        CONSTRAINT [CK_Feedback_Status] CHECK ([status] IN ('open', 'resent', 'feedback_rejected', 'closed')),
        CONSTRAINT [FK_Feedback_Task] FOREIGN KEY ([task_id]) REFERENCES [Task]([id]) ON DELETE CASCADE
    );
END;
GO

-- 14. Telegram_Message Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Telegram_Message')
BEGIN
    CREATE TABLE [Telegram_Message] (
        [id] BIGINT IDENTITY(1,1) PRIMARY KEY,
        [message_id] BIGINT NOT NULL,
        [chat_id] BIGINT NOT NULL,
        [sender_id] BIGINT NOT NULL,
        [content] NVARCHAR(255) NOT NULL,
        [timestamp] NVARCHAR(30) NOT NULL
    );
END;
GO

-- 15. Temporary Telegram Group Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Temp_Telegram_Group')
BEGIN
    CREATE TABLE [Temp_Telegram_Group] (
        [id] BIGINT IDENTITY(1,1) PRIMARY KEY,
        [chat_id] BIGINT NOT NULL,
        [chat_name] NVARCHAR(50) NOT NULL,
        [user_id] BIGINT NOT NULL,
        [user_name] NVARCHAR(30) NOT NULL,
        [role] NVARCHAR(30) NOT NULL
    );
END;
GO

-- 16. Temporary Discord Server Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Temp_Discord_Server')
BEGIN
    CREATE TABLE [Temp_Discord_Server] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [user_id] INT,
        [server_id] NVARCHAR(30) NOT NULL,
        [server_name] NVARCHAR(30) NOT NULL,
        FOREIGN KEY ([user_id]) REFERENCES [User]([id]) ON DELETE NO ACTION
    );
END;
GO

-- 17. Temporary Telegram Resource Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Temp_Telegram_Resource')
BEGIN
    CREATE TABLE [Temp_Telegram_Resource] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [message_id] BIGINT NOT NULL,
        [url] NVARCHAR(255),
        FOREIGN KEY ([message_id]) REFERENCES [Telegram_Message]([id]) ON DELETE CASCADE
    );
END;
GO

-- 18. Temporary Extracted Task Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Temp_Extracted_Task')
BEGIN
    CREATE TABLE [Temp_Extracted_Task] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [title] NVARCHAR(100) NOT NULL,
        [project_id] INT NOT NULL,
        [description] NVARCHAR(MAX) NULL,
        [assigned_time] DATETIME NULL,
        [due_date] DATETIME NULL,
        [user_id] INT NULL,
        [sprint_id] INT NULL,
        [purpose_id] INT NULL,
        CONSTRAINT [CK_Temp_Extracted_Task_DueDate] CHECK ([assigned_time] IS NULL OR [due_date] >= [assigned_time]),
        FOREIGN KEY ([user_id]) REFERENCES [User]([id]) ON DELETE NO ACTION,
        FOREIGN KEY ([project_id]) REFERENCES [Project]([id]) ON DELETE NO ACTION,
        FOREIGN KEY ([sprint_id]) REFERENCES [Sprint]([id]) ON DELETE NO ACTION,
        FOREIGN KEY ([purpose_id]) REFERENCES [Purpose]([id]) ON DELETE NO ACTION
    );
END;
GO

-- 19. Temporary Extracted Task Resource Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Temp_Extracted_Task_Resource')
BEGIN
    CREATE TABLE [Temp_Extracted_Task_Resource] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [extracted_task_id] INT NOT NULL,
        [url] NVARCHAR(255) NOT NULL,
        FOREIGN KEY ([extracted_task_id]) REFERENCES [Temp_Extracted_Task]([id]) ON DELETE CASCADE
    );
END;
GO

-- 20. Temporary Sprint/Purpose Proposal Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Temp_Proposal')
BEGIN
    CREATE TABLE [Temp_Proposal] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [task_id] INT NOT NULL,
        [sprint_id] INT NULL,
        [purpose_id] INT NULL,

        FOREIGN KEY ([task_id]) REFERENCES [Task]([id]) ON DELETE CASCADE,
        FOREIGN KEY ([sprint_id]) REFERENCES [Sprint]([id]) ON DELETE NO ACTION,
        FOREIGN KEY ([purpose_id]) REFERENCES [Purpose]([id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (SELECT 1 FROM [Role] WHERE [name] = 'Manager')
    INSERT INTO [Role] ([name]) VALUES ('Manager');

IF NOT EXISTS (SELECT 1 FROM [Role] WHERE [name] = 'Member')
    INSERT INTO [Role] ([name]) VALUES ('Member');
GO

-- =============================================================================
-- Performance Review Module Tables
-- =============================================================================

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Performance_Cycle')
BEGIN
    CREATE TABLE [Performance_Cycle] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [project_id] INT NOT NULL,
        [name] NVARCHAR(255) NOT NULL,
        [preset] VARCHAR(20) NOT NULL DEFAULT 'custom',
        [start_date] DATE NOT NULL,
        [end_date] DATE NOT NULL,
        [deadline] DATETIME2(0) NOT NULL, -- UTC
        [status] VARCHAR(30) NOT NULL DEFAULT 'peer_reviewing',
        [metrics_json] NVARCHAR(MAX) NOT NULL DEFAULT '["completion_rate","on_time_rate","calibrated_points"]',
        [created_by] INT NULL,
        [created_at] DATETIME NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT [CK_Performance_Cycle_Status] CHECK ([status] IN ('peer_reviewing', 'manager_reviewing', 'completed')),
        FOREIGN KEY ([project_id]) REFERENCES [Project]([id]) ON DELETE NO ACTION,
        FOREIGN KEY ([created_by]) REFERENCES [User]([id]) ON DELETE NO ACTION
    );
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE name = 'CK_Performance_Cycle_Status'
      AND parent_object_id = OBJECT_ID('dbo.Performance_Cycle')
)
BEGIN
    ALTER TABLE [Performance_Cycle]
    ADD CONSTRAINT [CK_Performance_Cycle_Status]
        CHECK ([status] IN ('peer_reviewing', 'manager_reviewing', 'completed'));
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Performance_Reviewee')
BEGIN
    CREATE TABLE [Performance_Reviewee] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [cycle_id] INT NOT NULL,
        [user_id] INT NOT NULL,
        [excluded] BIT NOT NULL DEFAULT 0,
        [self_submitted] BIT NOT NULL DEFAULT 0,
        [self_submitted_at] DATETIME NULL DEFAULT GETUTCDATE(),
        [self_markdown] NVARCHAR(MAX) NOT NULL DEFAULT '',
        [self_skipped] BIT NOT NULL DEFAULT 0,
        [manager_markdown] NVARCHAR(MAX) NOT NULL DEFAULT '',
        [final_rating] INT NULL,
        [is_calibrated] BIT NOT NULL DEFAULT 0,
        [published_at] DATETIME NULL,
        CONSTRAINT [CK_Perf_Reviewee_Rating] CHECK ([final_rating] IS NULL OR ([final_rating] >= 1 AND [final_rating] <= 5)),
        CONSTRAINT [UQ_Perf_Reviewee_Cycle_User] UNIQUE ([cycle_id], [user_id]),
        FOREIGN KEY ([cycle_id]) REFERENCES [Performance_Cycle]([id]) ON DELETE CASCADE,
        FOREIGN KEY ([user_id]) REFERENCES [User]([id]) ON DELETE NO ACTION,
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Performance_Peer_Assignment')
BEGIN
    CREATE TABLE [Performance_Peer_Assignment] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [cycle_id] INT NOT NULL,
        [reviewee_id] INT NOT NULL,
        [reviewer_id] INT NOT NULL,
        [submitted] BIT NOT NULL DEFAULT 0,
        [submitted_at] DATETIME NULL DEFAULT GETUTCDATE(),
        [markdown] NVARCHAR(MAX) NOT NULL DEFAULT '',
        [skipped] BIT NOT NULL DEFAULT 0,
        CONSTRAINT [UQ_Perf_Peer_Cycle_Pair] UNIQUE ([cycle_id], [reviewee_id], [reviewer_id]),
        FOREIGN KEY ([cycle_id]) REFERENCES [Performance_Cycle]([id]) ON DELETE CASCADE,
        FOREIGN KEY ([reviewee_id]) REFERENCES [User]([id]) ON DELETE NO ACTION,
        FOREIGN KEY ([reviewer_id]) REFERENCES [User]([id]) ON DELETE NO ACTION
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Performance_Task_Weight')
BEGIN
    CREATE TABLE [Performance_Task_Weight] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [cycle_id] INT NOT NULL,
        [reviewee_id] INT NOT NULL,
        [task_id] INT NOT NULL,
        [self_weight] VARCHAR(16) NOT NULL DEFAULT 'normal',
        [manager_weight] VARCHAR(16) NOT NULL DEFAULT 'normal',
        CONSTRAINT [UQ_Perf_Task_Weight] UNIQUE ([cycle_id], [reviewee_id], [task_id]),
        FOREIGN KEY ([cycle_id]) REFERENCES [Performance_Cycle]([id]) ON DELETE CASCADE,
        FOREIGN KEY ([reviewee_id]) REFERENCES [User]([id]) ON DELETE NO ACTION,
        FOREIGN KEY ([task_id]) REFERENCES [Task]([id]) ON DELETE NO ACTION
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Performance_Cycle_Reminder')
BEGIN
    CREATE TABLE [Performance_Cycle_Reminder] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [cycle_id] INT NOT NULL,
        [project_id] INT NOT NULL,
        [reviewee_id] INT NOT NULL,
        [reviewer_id] INT NOT NULL,
        [review_type] VARCHAR(16) NOT NULL,
        [scope] VARCHAR(24) NOT NULL,
        [sent_by] INT NULL,
        [sent_at] DATETIME NOT NULL DEFAULT GETUTCDATE(),
        FOREIGN KEY ([cycle_id]) REFERENCES [Performance_Cycle]([id]) ON DELETE CASCADE
    );
END;
GO
