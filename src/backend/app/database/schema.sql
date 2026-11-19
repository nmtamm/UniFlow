-- ==========================================================
-- UniFlow Database Schema (MS SQL Server)
-- Generated based on the Latest ERD & Relational Schema
-- ==========================================================
create database UniFlowDB
GO

USE UniFlowDB
GO
-- 1. User Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'User')
BEGIN
    CREATE TABLE [User] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [user_name] NVARCHAR(100) NOT NULL UNIQUE,
        [password] NVARCHAR(255) NOT NULL,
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
        [latest_summary] NVARCHAR(MAX) NULL,
        [latest_extraction_time] DATETIME NULL,
        CONSTRAINT [CK_Project_Platform] CHECK ([platform] IN ('Discord', 'Telegram'))
    );
END;
GO

-- 4. Project_Member Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Project_Member')
BEGIN
    CREATE TABLE [Project_Member] (
        [project_id] INT NOT NULL,
        [user_id] INT NOT NULL,
        [messaging_account_id] NVARCHAR(100) NOT NULL,
        [role_id] INT NOT NULL,
        CONSTRAINT [PK_Project_Member] PRIMARY KEY ([project_id], [user_id]),
        CONSTRAINT [FK_Project_Member_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]),
        CONSTRAINT [FK_Project_Member_User] FOREIGN KEY ([user_id]) REFERENCES [User]([id]),
        CONSTRAINT [FK_Project_Member_Role] FOREIGN KEY ([role_id]) REFERENCES [Role]([id])
    );
END;
GO

-- 5. Sprint Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Sprint')
BEGIN
    CREATE TABLE [Sprint] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [name] NVARCHAR(100) NOT NULL,
        [description] NVARCHAR(MAX) NULL,
        [start_date] DATETIME NOT NULL,
        [end_date] DATETIME NOT NULL,
        [project_id] INT NOT NULL,
        CONSTRAINT [CK_Sprint_Dates] CHECK ([end_date] >= [start_date]),
        CONSTRAINT [FK_Sprint_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id])
    );
END;
GO

-- 6. Purpose Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Purpose')
BEGIN
    CREATE TABLE [Purpose] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [description] NVARCHAR(MAX) NULL,
        [project_id] INT NOT NULL,
        CONSTRAINT [FK_Purpose_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id])
    );
END;
GO

-- 7. Task Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Task')
BEGIN
    CREATE TABLE [Task] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [title] NVARCHAR(100) NOT NULL,
        [description] NVARCHAR(MAX) NULL,
        [assigned_time] DATETIME NOT NULL,
        [due_date] DATETIME NOT NULL,
        [complete_time] DATETIME NULL,
        [status] NVARCHAR(50) NOT NULL DEFAULT 'pending-accept',
        [personal] BIT NOT NULL DEFAULT 0,
        [parent_task_id] INT NULL,
        [user_id] INT NOT NULL,
        [project_id] INT NOT NULL,
        [sprint_id] INT NULL,
        [purpose_id] INT NULL,
        CONSTRAINT [CK_Task_Status] CHECK ([status] IN ('pending-accept', 'to-do', 'on-going', 'in-review', 'done')),
        CONSTRAINT [CK_Task_DueDate] CHECK ([due_date] >= [assigned_time]),
        CONSTRAINT [CK_Task_CompleteDate] CHECK ([complete_time] IS NULL OR [complete_time] >= [assigned_time]),
        CONSTRAINT [FK_Task_Parent] FOREIGN KEY ([parent_task_id]) REFERENCES [Task]([id]),
        CONSTRAINT [FK_Task_User] FOREIGN KEY ([user_id]) REFERENCES [User]([id]),
        CONSTRAINT [FK_Task_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]),
        CONSTRAINT [FK_Task_Sprint] FOREIGN KEY ([sprint_id]) REFERENCES [Sprint]([id]),
        CONSTRAINT [FK_Task_Purpose] FOREIGN KEY ([purpose_id]) REFERENCES [Purpose]([id])
    );
END;
GO

-- 8. Resource Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Resource')
BEGIN
    CREATE TABLE [Resource] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [url] NVARCHAR(MAX) NOT NULL,
        [task_id] INT NOT NULL,
        CONSTRAINT [FK_Resource_Task] FOREIGN KEY ([task_id]) REFERENCES [Task]([id])
    );
END;
GO

-- 9. Notification Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Notification')
BEGIN
    CREATE TABLE [Notification] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [content] NVARCHAR(MAX) NOT NULL,
        [date] DATETIME NOT NULL,
        [project_id] INT NOT NULL,
        [task_id] INT NULL,
        [event] NVARCHAR(50) NOT NULL,
        CONSTRAINT [CK_Notification_Event] CHECK ([event] IN ('assigned', 'resent','feedback_rejected')),
        CONSTRAINT [FK_Notification_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]),
        CONSTRAINT [FK_Notification_Task] FOREIGN KEY ([task_id]) REFERENCES [Task]([id])
    );
END;
GO

-- 10. Notification_User Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Notification_User')
BEGIN
    CREATE TABLE [Notification_User] (
        [notification_id] INT NOT NULL,
        [user_id] INT NOT NULL,
        [status] NVARCHAR(20) NOT NULL DEFAULT 'unread',
        CONSTRAINT [PK_Notification_User] PRIMARY KEY ([notification_id], [user_id]),
        CONSTRAINT [CK_Notification_User_Status] CHECK ([status] IN ('unread', 'read')),
        CONSTRAINT [FK_Notification_User_Notification] FOREIGN KEY ([notification_id]) REFERENCES [Notification]([id]),
        CONSTRAINT [FK_Notification_User_User] FOREIGN KEY ([user_id]) REFERENCES [User]([id])
    );
END;
GO

-- 11. Reminder Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Reminder')
BEGIN
    CREATE TABLE [Reminder] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [content] NVARCHAR(MAX) NOT NULL,
        [date] DATETIME NOT NULL,
        [reason] NVARCHAR(MAX) NULL,
        [response] NVARCHAR(20) NULL,
        [user_id] INT NOT NULL,
        [task_id] INT NOT NULL,
        CONSTRAINT [CK_Reminder_Response] CHECK ([response] IS NULL OR [response] IN ('Yes', 'No')),
        CONSTRAINT [FK_Reminder_User] FOREIGN KEY ([user_id]) REFERENCES [User]([id]),
        CONSTRAINT [FK_Reminder_Task] FOREIGN KEY ([task_id]) REFERENCES [Task]([id])
    );
END;
GO

-- 12. Assignment_Feedback Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Assignment_Feedback')
BEGIN
    CREATE TABLE [Assignment_Feedback] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [task_id] INT NOT NULL,
        [member_feedback] NVARCHAR(MAX) NULL,
        [manager_response] NVARCHAR(MAX) NULL,
        [reason] NVARCHAR (50) NOT NULL DEFAULT 'deadline',
        [requested_due_date] DATETIME NULL,
        [status] NVARCHAR(20) NOT NULL DEFAULT 'open',

        CHECK ([reason] IN ('deadline', 'scope','assignee', 'other')),
        CHECK ([status] IN ('open', 'resent','rejected')),
        CONSTRAINT [FK_AssignmentFeedback_Task] FOREIGN KEY ([task_id]) REFERENCES [Task]([id])
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Telegram_Message')
BEGIN
    CREATE TABLE [Telegram_Message](
        [id] BIGINT IDENTITY(1,1) PRIMARY KEY,
        [message_id] BIGINT NOT NULL,
        [chat_id] BIGINT NOT NULL,
        [sender_id] BIGINT NOT NULL,
        [content] NVARCHAR(255) NOT NULL,
        [timestamp] NVARCHAR(30) NOT NULL,
    );
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Temp_Telegram_Group')
BEGIN
    CREATE TABLE [Temp_Telegram_Group](
        [id] BIGINT IDENTITY(1,1) PRIMARY KEY,
        [chat_id] BIGINT NOT NULL,
        [chat_name] NVARCHAR(50) NOT NULL,
        [user_id] BIGINT NOT NULL,
        [user_name] NVARCHAR(30) NOT NULL,
        [role] NVARCHAR(30) NOT NULL, 
    );
END;

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Temp_Discord_Server')
BEGIN
    CREATE TABLE [Temp_Discord_Server](
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [user_id] INT,
        [server_id] NVARCHAR(30) NOT NULL,
        [server_name] NVARCHAR(30) NOT NULL,

        FOREIGN KEY ([user_id]) REFERENCES [User]([id])        
    );
END;

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Temp_Telegram_Resource')
BEGIN
    CREATE TABLE [Temp_Telegram_Resource](
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [message_id] BIGINT NOT NULL,
        [url] NVARCHAR(255),
        FOREIGN KEY ([message_id]) REFERENCES [Telegram_Message]([id])
    );
END;

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Temp_Extracted_Task')
BEGIN
    CREATE TABLE [Temp_Extracted_Task](
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [title] NVARCHAR(100) NOT NULL,
        [project_id] INT NOT NULL,
        [title] NVARCHAR(100) NOT NULL,
        [description] NVARCHAR(MAX) NULL,
        [assigned_time] DATETIME NOT NULL,
        [due_date] DATETIME NOT NULL,
        [user_id] INT NULL,
        [sprint_id] INT NULL,
        [purpose_id] INT NULL,

        CONSTRAINT [CK_Temp_Extracted_Task_DueDate] CHECK ([due_date] >= [assigned_time]),

        FOREIGN KEY ([user_id]) REFERENCES [User]([id]),
        FOREIGN KEY ([project_id]) REFERENCES [Project]([id]),
        FOREIGN KEY ([sprint_id]) REFERENCES [Sprint]([id]),
        FOREIGN KEY ([purpose_id]) REFERENCES [Purpose]([id])
    );
END;

IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Temp_Extracted_Task_Resource')
BEGIN
    CREATE TABLE [Temp_Extracted_Task_Resource](
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [extracted_task_id] INT NOT NULL,
        [url] NVARCHAR(255) NOT NULL,

        FOREIGN KEY ([extracted_task_id]) REFERENCES [Temp_Extracted_Task]([id])
    );
END;

INSERT INTO Role
VALUES
('Manager'),('Member');