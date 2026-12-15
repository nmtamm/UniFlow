-- BR: Status của task chỉ được tiến lên không được lùi lại (không có vòng lặp trạng thái).
-- Thứ tự tiến triển: pending-accept (1) -> to-do (2) -> on-going (3) -> in-review (4) -> rework-requested (5) -> done (6).
USE UniFlowDB;
GO

CREATE OR ALTER TRIGGER trg_Task_EnforceStatusProgression
ON [Task]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF UPDATE(status)
    BEGIN
        -- Cho phép cập nhật tự động lên 'done' từ trg_Task_ChainCascadeDone khi mọi task con đã 'done'
        IF EXISTS (
            SELECT 1
            FROM inserted i
            JOIN deleted d ON i.id = d.id
            WHERE i.status = 'done'
              AND d.status <> 'done'
              AND NOT EXISTS (
                  SELECT 1
                  FROM [Task] child
                  WHERE child.parent_task_id = i.id
                    AND child.status <> 'done'
              )
        )
            RETURN;

        IF EXISTS (
            SELECT 1
            FROM inserted i
            JOIN deleted d ON i.id = d.id
            WHERE
                (CASE d.status
                    WHEN 'pending-accept' THEN 1
                    WHEN 'to-do' THEN 2
                    WHEN 'on-going' THEN 3
                    WHEN 'in-review' THEN 4
                    WHEN 'rework-requested' THEN 5
                    WHEN 'done' THEN 6
                    ELSE 0 END)
                >
                (CASE i.status
                    WHEN 'pending-accept' THEN 1
                    WHEN 'to-do' THEN 2
                    WHEN 'on-going' THEN 3
                    WHEN 'in-review' THEN 4
                    WHEN 'rework-requested' THEN 5
                    WHEN 'done' THEN 6
                    ELSE 0 END)
        )
        BEGIN
            RAISERROR ('Business Rule Violation: Task status cannot regress or loop. You can only progress the status forward.', 16, 1);
            ROLLBACK TRANSACTION;
        END
    END
END;
GO


-- BR: Manager chỉ có thể cập nhật trực tiếp status của children task sâu nhất từ in-review -> done.
-- Sau đó các parent task cao hơn (bao gồm cả task đang ở trạng thái rework-requested) sẽ tự động cập nhật thành 'done'.
CREATE OR ALTER TRIGGER trg_Task_ChainCascadeDone
ON [Task]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF UPDATE(status)
    BEGIN
        IF EXISTS (
            SELECT 1
            FROM inserted i
            JOIN [Task] child ON child.parent_task_id = i.id
            WHERE i.status = 'done' AND child.status <> 'done'
        )
        BEGIN
            RAISERROR ('Business Rule Violation: Cannot mark a parent task as done while it has child tasks that are not done. Please complete all child tasks first.', 16, 1);
            ROLLBACK TRANSACTION;
            RETURN;
        END;

        ;WITH AncestorChain AS (
            -- Start with tasks just marked 'done'
            SELECT
                i.id,
                i.parent_task_id,
                COALESCE(i.complete_time, GETUTCDATE()) AS propagated_complete_time
            FROM inserted i
            WHERE i.status = 'done'

            UNION ALL

            -- Walk up to parent, grandparent, and higher ancestors
            SELECT
                p.id,
                p.parent_task_id,
                ac.propagated_complete_time
            FROM [Task] p
            INNER JOIN AncestorChain ac ON ac.parent_task_id = p.id
            WHERE p.status <> 'done'
        )
        UPDATE t
        SET t.status = 'done',
            t.complete_time = ac.propagated_complete_time
        FROM [Task] t
        INNER JOIN AncestorChain ac ON t.id = ac.id;
    END;
END;
GO


-- BR: Tự động cập nhật submission_date (UTC) khi Task chuyển sang 'in-review'
-- và complete_time (UTC) khi Task chuyển sang 'done'
CREATE OR ALTER TRIGGER trg_Task_UpdateStatusTimestamps
ON [Task]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT UPDATE([status])
        RETURN;

    DECLARE @UtcNow DATETIME = GETUTCDATE();

    UPDATE t
    SET
        t.[submission_date] = CASE
            WHEN d.[status] <> N'in-review' AND i.[status] = N'in-review'
                THEN CASE WHEN @UtcNow < t.[assigned_time] THEN t.[assigned_time] ELSE @UtcNow END
            ELSE t.[submission_date]
        END,
        t.[complete_time] = CASE
            WHEN d.[status] <> N'done' AND i.[status] = N'done'
                THEN CASE WHEN @UtcNow < t.[assigned_time] THEN t.[assigned_time] ELSE @UtcNow END
            ELSE t.[complete_time]
        END
    FROM [Task] AS t
    INNER JOIN inserted AS i ON i.[id] = t.[id]
    INNER JOIN deleted AS d ON d.[id] = t.[id]
    WHERE (d.[status] <> N'in-review' AND i.[status] = N'in-review')
       OR (d.[status] <> N'done' AND i.[status] = N'done');
END;
GO


-- BR: Xử lý các sự kiện thay đổi trên Task (Sprint, Purpose, Status, Assignment)
-- Bỏ qua personal task (personal = 1)
CREATE OR ALTER TRIGGER trg_UniFlow_Notifications_And_Workflows
ON [Task]
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted WHERE [personal] = 0)
       AND NOT EXISTS (SELECT 1 FROM deleted WHERE [personal] = 0)
        RETURN;

    DECLARE @TaskEvents TABLE (
        [task_id] INT NOT NULL,
        [event] NVARCHAR(50) NOT NULL,
        [content] NVARCHAR(250) NOT NULL,
        PRIMARY KEY ([task_id], [event])
    );

    INSERT INTO @TaskEvents ([task_id], [event], [content])
    SELECT
        i.[id],
        N'task_updated',
        N'Task #' + CAST(i.[id] AS NVARCHAR(20)) + N' details have been updated.'
    FROM inserted i
    INNER JOIN deleted d ON d.[id] = i.[id]
    WHERE i.[personal] = 0
      AND d.[personal] = 0
      AND i.[status] = d.[status]
      AND (
          ISNULL(i.[sprint_id], 0) <> ISNULL(d.[sprint_id], 0)
          OR ISNULL(i.[purpose_id], 0) <> ISNULL(d.[purpose_id], 0)
      )

    UNION ALL

    SELECT
        i.[id],
        N'submitted_for_review',
        N'Task #' + CAST(i.[id] AS NVARCHAR(20)) + N' has been submitted for review.'
    FROM inserted i
    INNER JOIN deleted d ON d.[id] = i.[id]
    WHERE i.[personal] = 0
      AND d.[personal] = 0
      AND d.[status] <> N'in-review'
      AND i.[status] = N'in-review'

    UNION ALL

    SELECT
        i.[id],
        N'rework-requested',
        N'Rework was requested for task #' + CAST(i.[id] AS NVARCHAR(20)) + N'.'
    FROM inserted i
    INNER JOIN deleted d ON d.[id] = i.[id]
    WHERE i.[personal] = 0
      AND d.[personal] = 0
      AND d.[status] <> N'rework-requested'
      AND i.[status] = N'rework-requested'

    UNION ALL

    SELECT
        i.[id],
        N'completed',
        N'Task #' + CAST(i.[id] AS NVARCHAR(20)) + N' has been marked as done.'
    FROM inserted i
    INNER JOIN deleted d ON d.[id] = i.[id]
    WHERE i.[personal] = 0
      AND d.[personal] = 0
      AND d.[status] <> N'done'
      AND i.[status] = N'done'

    UNION ALL

    SELECT
        i.[id],
        N'assigned',
        N'You have new task to confirm: #' + CAST(i.[id] AS NVARCHAR(20))
    FROM inserted i
    LEFT JOIN deleted d ON d.[id] = i.[id]
    WHERE d.[id] IS NULL
      AND i.[personal] = 0
      AND i.[status] = N'pending-accept';

    DECLARE @CreatedTaskNotifications TABLE (
        [notification_id] INT NOT NULL,
        [task_id] INT NOT NULL,
        [event] NVARCHAR(50) NOT NULL
    );

    INSERT INTO [Notification] ([content], [date], [project_id], [task_id], [event])
    OUTPUT
        inserted.[id],
        inserted.[task_id],
        inserted.[event]
    INTO @CreatedTaskNotifications ([notification_id], [task_id], [event])
    SELECT e.[content], GETDATE(), t.[project_id], t.[id], e.[event]
    FROM @TaskEvents e
    INNER JOIN [Task] t ON t.[id] = e.[task_id];

    INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
    SELECT DISTINCT cn.[notification_id], t.[user_id], N'unread'
    FROM @CreatedTaskNotifications cn
    INNER JOIN [Task] t ON t.[id] = cn.[task_id]
    WHERE cn.[event] <> N'submitted_for_review'
      AND t.[user_id] IS NOT NULL

    UNION ALL

    SELECT DISTINCT cn.[notification_id], pm.[user_id], N'unread'
    FROM @CreatedTaskNotifications cn
    INNER JOIN [Task] t ON t.[id] = cn.[task_id]
    INNER JOIN [Project_Member] pm ON pm.[project_id] = t.[project_id]
    INNER JOIN [Role] r ON r.[id] = pm.[role_id]
    WHERE cn.[event] = N'submitted_for_review'
      AND r.[name] = N'manager';

    ------------------------------------------------------------------
    -- 4. Task chuyển thành 'done' -> Xoá tất cả feedback record của task
    ------------------------------------------------------------------
    IF UPDATE(status)
    BEGIN
        DELETE f
        FROM [Feedback] f
        INNER JOIN inserted i ON f.[task_id] = i.[id]
        INNER JOIN deleted d ON i.[id] = d.[id]
        WHERE i.[personal] = 0
          AND d.[personal] = 0
          AND i.[status] = 'done'
          AND d.[status] <> 'done';
    END;
END;
GO


-- BR: Khi có bản ghi Summary mới được tạo cho Project -> Thông báo tới tất cả member
CREATE OR ALTER TRIGGER trg_Project_Summarize_Notification
ON [Summary]
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @CreatedSummaryNotifications TABLE (
        [notification_id] INT NOT NULL,
        [project_id] INT NOT NULL
    );

    INSERT INTO [Notification] ([content], [date], [project_id], [task_id], [event])
    OUTPUT inserted.[id], inserted.[project_id]
    INTO @CreatedSummaryNotifications ([notification_id], [project_id])
    SELECT
        N'Project ''' + p.name + N''' has a new summary (checkpoint: ' + CONVERT(NVARCHAR(30), i.[checkpoint], 120) + N').',
        GETDATE(),
        i.project_id,
        NULL,
        N'summary_created'
    FROM inserted i
    JOIN [Project] p ON i.project_id = p.id;

    INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
    SELECT DISTINCT created.[notification_id], pm.[user_id], N'unread'
    FROM @CreatedSummaryNotifications created
    INNER JOIN [Project_Member] pm ON pm.[project_id] = created.[project_id];
END;
GO


-- Attachment changes are stored in Resource rather than Task.
CREATE OR ALTER TRIGGER trg_Resource_Task_Updated_Notification
ON [Resource]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @ChangedTasks TABLE ([task_id] INT NOT NULL PRIMARY KEY);

    INSERT INTO @ChangedTasks ([task_id])
    SELECT changed.[task_id]
    FROM (
        SELECT i.[task_id]
        FROM inserted i
        LEFT JOIN deleted d ON d.[id] = i.[id]
        WHERE d.[id] IS NULL
           OR i.[task_id] <> d.[task_id]
           OR ISNULL(i.[url], N'') <> ISNULL(d.[url], N'')

        UNION

        SELECT d.[task_id]
        FROM deleted d
        LEFT JOIN inserted i ON i.[id] = d.[id]
        WHERE i.[id] IS NULL
           OR i.[task_id] <> d.[task_id]
           OR ISNULL(i.[url], N'') <> ISNULL(d.[url], N'')
    ) changed;

    DECLARE @CreatedResourceNotifications TABLE (
        [notification_id] INT NOT NULL,
        [task_id] INT NOT NULL
    );

    INSERT INTO [Notification] ([content], [date], [project_id], [task_id], [event])
    OUTPUT inserted.[id], inserted.[task_id]
    INTO @CreatedResourceNotifications ([notification_id], [task_id])
    SELECT
        N'Task #' + CAST(t.[id] AS NVARCHAR(20)) + N' attachments have been updated.',
        GETDATE(),
        t.[project_id],
        t.[id],
        N'task_updated'
    FROM @ChangedTasks changed
    INNER JOIN [Task] t ON t.[id] = changed.[task_id]
    WHERE t.[personal] = 0
      AND t.[user_id] IS NOT NULL;

    INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
    SELECT created.[notification_id], t.[user_id], N'unread'
    FROM @CreatedResourceNotifications created
    INNER JOIN [Task] t ON t.[id] = created.[task_id];
END;
GO


-- BR: Khi Feedback được thêm hoặc cập nhật phản hồi -> Gửi thông báo tương ứng
CREATE OR ALTER TRIGGER trg_Feedback_Notification
ON [Feedback]
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @FeedbackEvents TABLE (
        [task_id] INT NOT NULL,
        [event] NVARCHAR(50) NOT NULL,
        PRIMARY KEY ([task_id], [event])
    );

    -- 1. New feedback created (status = 'open') -> Notify manager
    INSERT INTO @FeedbackEvents ([task_id], [event])
    SELECT DISTINCT i.[task_id], N'feedback'
    FROM inserted i
    LEFT JOIN deleted d ON d.[id] = i.[id]
    WHERE d.[id] IS NULL
      AND i.[status] = N'open';

    -- 2. Feedback status changed to 'resent' or 'feedback_rejected' -> Notify member
    INSERT INTO @FeedbackEvents ([task_id], [event])
    SELECT DISTINCT
        i.[task_id],
        i.[status]
    FROM inserted i
    INNER JOIN deleted d ON d.[id] = i.[id]
    WHERE i.[status] <> d.[status]
      AND i.[status] IN (N'resent', N'feedback_rejected');

    -- 3. Manager replied to feedback while its status remains open
    INSERT INTO @FeedbackEvents ([task_id], [event])
    SELECT DISTINCT i.[task_id], N'reply'
    FROM inserted i
    INNER JOIN deleted d ON d.[id] = i.[id]
    WHERE i.[status] = N'closed'

    DECLARE @CreatedNotifications TABLE (
        [notification_id] INT NOT NULL,
        [task_id] INT NOT NULL,
        [event] NVARCHAR(50) NOT NULL
    );

    INSERT INTO [Notification] ([content], [date], [project_id], [task_id], [event])
    OUTPUT
        inserted.[id],
        inserted.[task_id],
        inserted.[event]
    INTO @CreatedNotifications ([notification_id], [task_id], [event])
    SELECT
        CASE e.[event]
            WHEN N'feedback' THEN N'New feedback from member for task #' + CAST(t.[id] AS NVARCHAR(20))
            WHEN N'resent' THEN N'Manager has responded to feedback for task #' + CAST(t.[id] AS NVARCHAR(20))
            WHEN N'feedback_rejected' THEN N'Manager rejected feedback for task #' + CAST(t.[id] AS NVARCHAR(20))
            WHEN N'reply' THEN N'Manager replied to feedback for task #' + CAST(t.[id] AS NVARCHAR(20))
            ELSE N'Feedback update for task #' + CAST(t.[id] AS NVARCHAR(20))
        END,
        GETDATE(),
        t.[project_id],
        t.[id],
        e.[event]
    FROM @FeedbackEvents e
    INNER JOIN [Task] t ON t.[id] = e.[task_id];

    INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
    SELECT DISTINCT cn.[notification_id], pm.[user_id], N'unread'
    FROM @CreatedNotifications cn
    INNER JOIN [Task] t ON t.[id] = cn.[task_id]
    INNER JOIN [Project_Member] pm ON pm.[project_id] = t.[project_id]
    INNER JOIN [Role] r ON r.[id] = pm.[role_id]
    WHERE cn.[event] = N'feedback'
      AND r.[name] = N'manager'

    UNION ALL

    SELECT cn.[notification_id], t.[user_id], N'unread'
    FROM @CreatedNotifications cn
    INNER JOIN [Task] t ON t.[id] = cn.[task_id]
    WHERE cn.[event] IN (N'resent', N'feedback_rejected', N'reply');
END;
GO


-- BR: Khi latest_reminder_time của Project được cập nhật -> Set is_read_remind của Project_Member thành 0
CREATE OR ALTER TRIGGER trg_Project_ResetReminderRead
ON [Project]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF UPDATE([latest_reminder_time])
    BEGIN
        UPDATE pm
        SET pm.[is_read_remind] = 0
        FROM [Project_Member] AS pm
        INNER JOIN inserted AS i ON i.[id] = pm.[project_id]
        INNER JOIN deleted AS d ON d.[id] = i.[id]
        WHERE i.[latest_reminder_time] <> d.[latest_reminder_time];
    END;
END;
GO


-- BR: Khi gửi reminder cho Performance Cycle -> Tạo 1 notification chung và gán unread cho từng reviewer
CREATE OR ALTER TRIGGER trg_Performance_Cycle_Reminder_Notification
ON [Performance_Cycle_Reminder]
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted)
        RETURN;

    DECLARE @UtcNow DATETIME = GETUTCDATE();
    DECLARE @CycleId VARCHAR(64);
    DECLARE @ProjectId INT;

    SELECT TOP (1)
        @CycleId = i.[cycle_id],
        @ProjectId = i.[project_id]
    FROM inserted AS i;

    DECLARE @CreatedReminderNotifications TABLE (
        [notification_id] INT NOT NULL
    );

    -- Tạo một notification dùng chung cho batch hiện tại (một cycle/project)
    INSERT INTO [Notification] ([content], [date], [project_id], [task_id], [event])
    OUTPUT
        inserted.[id]
    INTO @CreatedReminderNotifications ([notification_id])
    SELECT TOP (1)
        N'You have pending performance reviews for ' + COALESCE(pc.[name], @CycleId) + N'.',
        @UtcNow,
        COALESCE(pc.[project_id], @ProjectId),
        NULL,
        N'performance_review_reminder'
    FROM [Performance_Cycle] AS pc
    WHERE pc.[id] = @CycleId
    UNION ALL
    SELECT TOP (1)
        N'You have pending performance reviews for ' + @CycleId + N'.',
        @UtcNow,
        @ProjectId,
        NULL,
        N'performance_review_reminder'
    WHERE NOT EXISTS (
        SELECT 1
        FROM [Performance_Cycle]
        WHERE [id] = @CycleId
    );

    -- Tạo một bản ghi unread cho mỗi reviewer phân biệt trong inserted
    INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
    SELECT DISTINCT
        crn.[notification_id],
        i.[reviewer_id],
        N'unread'
    FROM @CreatedReminderNotifications AS crn
    CROSS JOIN inserted AS i
    WHERE i.[cycle_id] = @CycleId
      AND i.[reviewer_id] IS NOT NULL;
END;
GO


-- BR: Khi Performance Cycle chuyển trạng thái sang 'manager_reviewing' -> Tạo notification cho Manager của project
CREATE OR ALTER TRIGGER trg_Performance_Cycle_ManagerReview_Notification
ON [Performance_Cycle]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT UPDATE([status])
        RETURN;

    IF NOT EXISTS (
        SELECT 1
        FROM inserted AS i
        INNER JOIN deleted AS d ON d.[id] = i.[id]
        WHERE d.[status] <> 'manager_reviewing'
          AND i.[status] = 'manager_reviewing'
    )
        RETURN;

    DECLARE @UtcNow DATETIME = GETUTCDATE();

    DECLARE @CreatedNotifications TABLE (
        [notification_id] INT NOT NULL,
        [project_id] INT NOT NULL
    );

    INSERT INTO [Notification] ([content], [date], [project_id], [task_id], [event])
    OUTPUT
        inserted.[id],
        inserted.[project_id]
    INTO @CreatedNotifications ([notification_id], [project_id])
    SELECT
        N'Performance cycle "' + COALESCE(i.[name], i.[id]) + N'" is ready for manager review.',
        @UtcNow,
        i.[project_id],
        NULL,
        N'performance_review_reminder'
    FROM inserted AS i
    INNER JOIN deleted AS d ON d.[id] = i.[id]
    WHERE d.[status] <> 'manager_reviewing'
      AND i.[status] = 'manager_reviewing';

    INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
    SELECT DISTINCT
        cn.[notification_id],
        pm.[user_id],
        N'unread'
    FROM @CreatedNotifications AS cn
    INNER JOIN [Project_Member] AS pm ON pm.[project_id] = cn.[project_id]
    INNER JOIN [Role] AS r ON r.[id] = pm.[role_id]
    WHERE r.[name] = N'Manager';
END;
GO


-- BR: Đặt lại giá trị cho các trường bị vi phạm trong Project khi không có API key
-- Khi chỉnh sửa bảng Project
CREATE OR ALTER TRIGGER trg_Project_EnforceNoApiKeyDefaults
ON [Project]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF TRIGGER_NESTLEVEL() > 1
        RETURN;

    UPDATE p
    SET
        p.[auto_summary_interval_minutes] = CASE
            WHEN p.[auto_summary_interval_minutes] < 30 THEN 1440
            ELSE p.[auto_summary_interval_minutes]
        END,
        p.[auto_extract_interval_minutes] = CASE
            WHEN p.[auto_extract_interval_minutes] < 30 THEN 1440
            ELSE p.[auto_extract_interval_minutes]
        END,
        p.[llm_cooldown_minutes] = CASE
            WHEN p.[llm_cooldown_minutes] < 30 THEN 30
            ELSE p.[llm_cooldown_minutes]
        END,
        p.[max_messages_per_llm_run] = CASE
            WHEN p.[max_messages_per_llm_run] > 200 THEN 200
            ELSE p.[max_messages_per_llm_run]
        END
    FROM [Project] AS p
    INNER JOIN inserted AS i
        ON p.[id] = i.[id]
    WHERE NOT EXISTS (
        SELECT 1
        FROM [Project_Api_Key] AS pak
        WHERE pak.[project_id] = p.[id]
    )
    AND (
        p.[auto_summary_interval_minutes] < 30
        OR p.[auto_extract_interval_minutes] < 30
        OR p.[llm_cooldown_minutes] < 30
        OR p.[max_messages_per_llm_run] > 200
    );
END;
GO
-- Khi chỉnh sửa bảng Project_Api_Key
CREATE OR ALTER TRIGGER trg_Project_Api_Key_AfterDeleteResetDefaults
ON [Project_Api_Key]
AFTER DELETE
AS
BEGIN
    SET NOCOUNT ON;

    IF TRIGGER_NESTLEVEL() > 1
        RETURN;

    UPDATE p
    SET
        p.[auto_summary_interval_minutes] = CASE
            WHEN p.[auto_summary_interval_minutes] < 30 THEN 1440
            ELSE p.[auto_summary_interval_minutes]
        END,
        p.[auto_extract_interval_minutes] = CASE
            WHEN p.[auto_extract_interval_minutes] < 30 THEN 1440
            ELSE p.[auto_extract_interval_minutes]
        END,
        p.[llm_cooldown_minutes] = CASE
            WHEN p.[llm_cooldown_minutes] < 30 THEN 30
            ELSE p.[llm_cooldown_minutes]
        END,
        p.[max_messages_per_llm_run] = CASE
            WHEN p.[max_messages_per_llm_run] > 200 THEN 200
            ELSE p.[max_messages_per_llm_run]
        END
    FROM [Project] AS p
    WHERE p.[id] IN (SELECT DISTINCT [project_id] FROM deleted)
      AND NOT EXISTS (
          SELECT 1
          FROM [Project_Api_Key] AS pak
          WHERE pak.[project_id] = p.[id]
      )
      AND (
          p.[auto_summary_interval_minutes] < 30
          OR p.[auto_extract_interval_minutes] < 30
          OR p.[llm_cooldown_minutes] < 30
          OR p.[max_messages_per_llm_run] > 200
      );
END;
GO

-- BR: Xoá các task thuộc project và user khi Project_Member bị xoá.
-- Giữ task của thành viên khác và bỏ liên kết cha của chúng trước khi xoá.
CREATE OR ALTER TRIGGER trg_Project_Member_DeleteTasks
ON [Project_Member]
AFTER DELETE
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @TaskIds TABLE ([id] INT PRIMARY KEY);

    INSERT INTO @TaskIds ([id])
    SELECT t.[id]
    FROM [Task] AS t
    INNER JOIN deleted AS d
        ON d.[project_id] = t.[project_id]
       AND d.[user_id] = t.[user_id];

    UPDATE child
    SET child.[parent_task_id] = NULL
    FROM [Task] AS child
    INNER JOIN @TaskIds AS removed_parent
        ON removed_parent.[id] = child.[parent_task_id]
    WHERE NOT EXISTS (
        SELECT 1
        FROM @TaskIds AS removed_child
        WHERE removed_child.[id] = child.[id]
    );

    DELETE FROM [Performance_Task_Weight]
    WHERE [task_id] IN (SELECT [id] FROM @TaskIds);

    DELETE FROM [Task]
    WHERE [id] IN (SELECT [id] FROM @TaskIds);
END;
GO


-- BR: Xoá record Project -> xoá tất cả record của các bảng reference đến Project
CREATE OR ALTER TRIGGER trg_Project_DeleteDependents
ON [Project]
INSTEAD OF DELETE
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @ProjectIds TABLE ([id] INT PRIMARY KEY);
    INSERT INTO @ProjectIds ([id])
    SELECT [id] FROM deleted;

    IF NOT EXISTS (SELECT 1 FROM @ProjectIds)
        RETURN;

    DECLARE @TaskIds TABLE ([id] INT PRIMARY KEY);

    ;WITH TaskTree ([id], [path]) AS (
        SELECT
            t.[id],
            CAST('/' + CONVERT(VARCHAR(20), t.[id]) + '/' AS VARCHAR(MAX))
        FROM [Task] AS t
        WHERE t.[project_id] IN (SELECT [id] FROM @ProjectIds)
           OR t.[sprint_id] IN (
                SELECT [id] FROM [Sprint] WHERE [project_id] IN (SELECT [id] FROM @ProjectIds)
           )
           OR t.[purpose_id] IN (
                SELECT [id] FROM [Purpose] WHERE [project_id] IN (SELECT [id] FROM @ProjectIds)
           )

        UNION ALL

        SELECT
            child.[id],
            CAST(parent.[path] + CONVERT(VARCHAR(20), child.[id]) + '/' AS VARCHAR(MAX))
        FROM [Task] AS child
        INNER JOIN TaskTree AS parent
            ON child.[parent_task_id] = parent.[id]
        WHERE CHARINDEX(
            '/' + CONVERT(VARCHAR(20), child.[id]) + '/',
            parent.[path]
        ) = 0
    )
    INSERT INTO @TaskIds ([id])
    SELECT DISTINCT [id]
    FROM TaskTree
    OPTION (MAXRECURSION 32767);

    DELETE FROM [Performance_Task_Weight]
    WHERE [task_id] IN (SELECT [id] FROM @TaskIds);

    DELETE FROM [Notification]
    WHERE [project_id] IN (SELECT [id] FROM @ProjectIds);

    DELETE FROM [Temp_Telegram_Group]
    WHERE [chat_id] IN (
        SELECT TRY_CONVERT(BIGINT, [server_id])
        FROM [Project]
        WHERE [id] IN (SELECT [id] FROM @ProjectIds)
          AND [platform] = N'Telegram'
    );

    DELETE tm
    FROM [Telegram_Message] AS tm
    WHERE tm.[chat_id] IN (
        SELECT TRY_CONVERT(BIGINT, [server_id])
        FROM [Project]
        WHERE [id] IN (SELECT [id] FROM @ProjectIds)
          AND [platform] = N'Telegram'
    );

    DELETE FROM [Temp_Extracted_Task]
    WHERE [project_id] IN (SELECT [id] FROM @ProjectIds)
       OR [sprint_id] IN (
            SELECT [id] FROM [Sprint] WHERE [project_id] IN (SELECT [id] FROM @ProjectIds)
       )
       OR [purpose_id] IN (
            SELECT [id] FROM [Purpose] WHERE [project_id] IN (SELECT [id] FROM @ProjectIds)
       );

    DELETE FROM [Project_Api_Key]
    WHERE [project_id] IN (SELECT [id] FROM @ProjectIds);

    DELETE FROM [Summary]
    WHERE [project_id] IN (SELECT [id] FROM @ProjectIds);

    DELETE FROM [Project_Member]
    WHERE [project_id] IN (SELECT [id] FROM @ProjectIds);

    DELETE FROM [Performance_Cycle]
    WHERE [project_id] IN (SELECT [id] FROM @ProjectIds);

    DELETE FROM [Task]
    WHERE [id] IN (SELECT [id] FROM @TaskIds);

    DELETE FROM [Sprint]
    WHERE [project_id] IN (SELECT [id] FROM @ProjectIds);

    DELETE FROM [Purpose]
    WHERE [project_id] IN (SELECT [id] FROM @ProjectIds);

    DELETE FROM [Project]
    WHERE [id] IN (SELECT [id] FROM @ProjectIds);
END;
GO


-- BR: Xoá record User -> xoá tất cả record của các bảng reference đến User
CREATE OR ALTER TRIGGER trg_User_DeleteDependents
ON [User]
INSTEAD OF DELETE
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @UserIds TABLE ([id] INT PRIMARY KEY);
    INSERT INTO @UserIds ([id])
    SELECT [id] FROM deleted;

    IF NOT EXISTS (SELECT 1 FROM @UserIds)
        RETURN;

    DECLARE @TaskIds TABLE ([id] INT PRIMARY KEY);

    ;WITH TaskTree ([id], [path]) AS (
        SELECT
            t.[id],
            CAST('/' + CONVERT(VARCHAR(20), t.[id]) + '/' AS VARCHAR(MAX))
        FROM [Task] AS t
        WHERE t.[user_id] IN (SELECT [id] FROM @UserIds)

        UNION ALL

        SELECT
            child.[id],
            CAST(parent.[path] + CONVERT(VARCHAR(20), child.[id]) + '/' AS VARCHAR(MAX))
        FROM [Task] AS child
        INNER JOIN TaskTree AS parent
            ON child.[parent_task_id] = parent.[id]
        WHERE CHARINDEX(
            '/' + CONVERT(VARCHAR(20), child.[id]) + '/',
            parent.[path]
        ) = 0
    )
    INSERT INTO @TaskIds ([id])
    SELECT DISTINCT [id]
    FROM TaskTree
    OPTION (MAXRECURSION 32767);

    DELETE FROM [Notification_User]
    WHERE [user_id] IN (SELECT [id] FROM @UserIds);

    UPDATE [Performance_Cycle]
    SET [created_by] = NULL
    WHERE [created_by] IN (SELECT [id] FROM @UserIds);

    DELETE FROM [Performance_Peer_Assignment]
    WHERE [reviewee_id] IN (SELECT [id] FROM @UserIds)
       OR [reviewer_id] IN (SELECT [id] FROM @UserIds);

    DELETE FROM [Performance_Reviewee]
    WHERE [user_id] IN (SELECT [id] FROM @UserIds);

    DELETE FROM [Performance_Task_Weight]
    WHERE [reviewee_id] IN (SELECT [id] FROM @UserIds)
       OR [task_id] IN (SELECT [id] FROM @TaskIds);

    DELETE FROM [Temp_Extracted_Task]
    WHERE [user_id] IN (SELECT [id] FROM @UserIds);

    DELETE FROM [Temp_Discord_Server]
    WHERE [user_id] IN (SELECT [id] FROM @UserIds);

    DELETE FROM [Project_Member]
    WHERE [user_id] IN (SELECT [id] FROM @UserIds);

    DELETE FROM [Task]
    WHERE [id] IN (SELECT [id] FROM @TaskIds);

    DELETE FROM [User]
    WHERE [id] IN (SELECT [id] FROM @UserIds);
END;
GO
