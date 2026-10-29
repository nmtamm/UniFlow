-- UniFlow Database Schema (MS SQL Server)
-- Generated based on System Architecture & Crow's Foot ERD

-- 1. User Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'User')
BEGIN
    CREATE TABLE [User] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [name] NVARCHAR(100) NOT NULL,
        [password] NVARCHAR(255) NOT NULL
    );
END;

-- 2. Project Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Project')
BEGIN
    CREATE TABLE [Project] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [name] NVARCHAR(100) NOT NULL,
        [server_id] NVARCHAR(100) NOT NULL,
        [platform] NVARCHAR(50) NOT NULL,
        [latest_summarization_time] DATETIME NULL,
        [latest_summary] NVARCHAR(MAX) NULL,
        [manager_id] INT NOT NULL,
        CONSTRAINT [FK_Project_Manager] FOREIGN KEY ([manager_id]) REFERENCES [User]([id])
    );
END;

-- 3. project_member Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Project_Member')
BEGIN
    CREATE TABLE [Project_Member] (
        [project_id] INT NOT NULL,
        [user_id] INT NOT NULL,
        [messaging_account_id] NVARCHAR(100) NOT NULL,
        CONSTRAINT [PK_Project_Member] PRIMARY KEY ([project_id], [user_id]),
        CONSTRAINT [FK_Project_Member_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]),
        CONSTRAINT [FK_Project_Member_User] FOREIGN KEY ([user_id]) REFERENCES [User]([id])
    );
END;

-- 4. Sprint Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Sprint')
BEGIN
    CREATE TABLE [Sprint] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [name] NVARCHAR(100) NOT NULL,
        [description] NVARCHAR(MAX) NULL,
        [start_date] DATETIME NULL,
        [end_date] DATETIME NULL,
        [project_id] INT NOT NULL,
        CONSTRAINT [FK_Sprint_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id])
    );
END;

-- 5. Purpose Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Purpose')
BEGIN
    CREATE TABLE [Purpose] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [description] NVARCHAR(MAX) NULL,
        [project_id] INT NOT NULL,
        CONSTRAINT [FK_Purpose_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id])
    );
END;

-- 6. Task Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Task')
BEGIN
    CREATE TABLE [Task] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [description] NVARCHAR(MAX) NULL,
        [assigned_time] DATETIME NULL,
        [due_date] DATETIME NULL,
        [complete_time] DATETIME NULL,
        [status] NVARCHAR(50) NULL,
        [personal] BIT DEFAULT 0,
        [parent_task_id] INT NULL,
        [user_id] INT NOT NULL,
        [project_id] INT NOT NULL,
        [sprint_id] INT NULL,
        [purpose_id] INT NULL,
        CONSTRAINT [CK_Task_Status] CHECK ([status] IN ('to-do', 'on-going', 'in-review', 'done')),
        CONSTRAINT [FK_Task_Parent] FOREIGN KEY ([parent_task_id]) REFERENCES [Task]([id]),
        CONSTRAINT [FK_Task_User] FOREIGN KEY ([user_id]) REFERENCES [User]([id]),
        CONSTRAINT [FK_Task_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]),
        CONSTRAINT [FK_Task_Sprint] FOREIGN KEY ([sprint_id]) REFERENCES [Sprint]([id]),
        CONSTRAINT [FK_Task_Purpose] FOREIGN KEY ([purpose_id]) REFERENCES [Purpose]([id])
    );
END;

-- 7. Resource Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Resource')
BEGIN
    CREATE TABLE [Resource] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [link] NVARCHAR(MAX) NOT NULL,
        [task_id] INT NOT NULL,
        CONSTRAINT [FK_Resource_Task] FOREIGN KEY ([task_id]) REFERENCES [Task]([id])
    );
END;

-- 8. Notification Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Notification')
BEGIN
    CREATE TABLE [Notification] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [content] NVARCHAR(MAX) NULL,
        [date] DATETIME NULL,
        [project_id] INT NOT NULL,
        [task_id] INT NULL,
        CONSTRAINT [FK_Notification_Project] FOREIGN KEY ([project_id]) REFERENCES [Project]([id]),
        CONSTRAINT [FK_Notification_Task] FOREIGN KEY ([task_id]) REFERENCES [Task]([id])
    );
END;

-- 9. Notification_User Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Notification_User')
BEGIN
    CREATE TABLE [Notification_User] (
        [notification_id] INT NOT NULL,
        [user_id] INT NOT NULL,
        [status] NVARCHAR(20) NULL,
        CONSTRAINT [PK_Notification_User] PRIMARY KEY ([notification_id], [user_id]),
        CONSTRAINT [CK_Notification_User_Status] CHECK ([status] IN ('unread', 'read')),
        CONSTRAINT [FK_Notification_User_Notification] FOREIGN KEY ([notification_id]) REFERENCES [Notification]([id]),
        CONSTRAINT [FK_Notification_User_User] FOREIGN KEY ([user_id]) REFERENCES [User]([id])
    );
END;

-- 10. Reminder Table
IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'Reminder')
BEGIN
    CREATE TABLE [Reminder] (
        [id] INT IDENTITY(1,1) PRIMARY KEY,
        [content] NVARCHAR(MAX) NULL,
        [date] DATETIME NULL,
        [reason] NVARCHAR(MAX) NULL,
        [response] NVARCHAR(20) NULL,
        [user_id] INT NOT NULL,
        [task_id] INT NOT NULL,
        CONSTRAINT [CK_Reminder_Response] CHECK ([response] IS NULL OR [response] IN ('Yes', 'No')),
        CONSTRAINT [FK_Reminder_User] FOREIGN KEY ([user_id]) REFERENCES [User]([id]),
        CONSTRAINT [FK_Reminder_Task] FOREIGN KEY ([task_id]) REFERENCES [Task]([id])
    );
END;


