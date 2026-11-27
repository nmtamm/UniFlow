-- BR: Status của task chỉ được tiến lên không được lùi lại (không có vòng lặp trạng thái).
-- Thứ tự tiến triển: pending-accept (1) -> to-do (2) -> on-going (3) -> in-review (4) -> rework_requested (5) -> done (6).
USE UniFlowDB;
GO

CREATE TRIGGER trg_Task_EnforceStatusProgression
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
                    WHEN 'rework_requested' THEN 5
                    WHEN 'done' THEN 6
                    ELSE 0 END)
                >
                (CASE i.status
                    WHEN 'pending-accept' THEN 1
                    WHEN 'to-do' THEN 2
                    WHEN 'on-going' THEN 3
                    WHEN 'in-review' THEN 4
                    WHEN 'rework_requested' THEN 5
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
-- Sau đó các parent task cao hơn (bao gồm cả task đang ở trạng thái rework_requested) sẽ tự động cập nhật thành 'done'.
CREATE TRIGGER trg_Task_ChainCascadeDone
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
            SELECT id, parent_task_id
            FROM inserted
            WHERE status = 'done'

            UNION ALL

            SELECT p.id, p.parent_task_id
            FROM [Task] p
            INNER JOIN AncestorChain ac ON ac.parent_task_id = p.id
            WHERE p.status <> 'done'
              AND NOT EXISTS (
                  SELECT 1
                  FROM [Task] sib
                  WHERE sib.parent_task_id = p.id
                    AND sib.status <> 'done'
              )
        )
        UPDATE t
        SET t.status = 'done',
            t.complete_time = ISNULL(t.complete_time, GETDATE())
        FROM [Task] t
        INNER JOIN AncestorChain ac ON t.id = ac.id;
    END;
END;
GO


-- BR: Xử lý các sự kiện thay đổi trên Task (Sprint, Purpose, Status, Assignment)
-- Bỏ qua personal task (personal = 1)
CREATE TRIGGER trg_UniFlow_Notifications_And_Workflows
ON [Task]
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF NOT EXISTS (SELECT 1 FROM inserted WHERE [personal] = 0)
       AND NOT EXISTS (SELECT 1 FROM deleted WHERE [personal] = 0)
        RETURN;

    ------------------------------------------------------------------
    -- 1. Task được chia vào Sprint hoặc gắn vào Purpose -> Thông báo Assignee
    ------------------------------------------------------------------
    IF UPDATE(sprint_id) OR UPDATE(purpose_id)
    BEGIN
        INSERT INTO [Notification] ([content], [date], [project_id], [task_id])
        SELECT
            N'Task #' + CAST(i.id AS NVARCHAR) + N' has been assigned to a new Sprint or Purpose.',
            GETDATE(),
            i.project_id,
            i.id
        FROM inserted i
        JOIN deleted d ON i.id = d.id
        WHERE i.[personal] = 0
          AND d.[personal] = 0
          AND (
              (ISNULL(i.sprint_id, 0) <> ISNULL(d.sprint_id, 0))
              OR (ISNULL(i.purpose_id, 0) <> ISNULL(d.purpose_id, 0))
          );

        INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
        SELECT n.id, i.user_id, 'unread'
        FROM [Notification] n
        JOIN inserted i ON n.task_id = i.id
        WHERE i.[personal] = 0
          AND n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
          AND NOT EXISTS (
              SELECT 1
              FROM [Notification_User] nu
              WHERE nu.notification_id = n.id AND nu.user_id = i.user_id
          );
    END;

    ------------------------------------------------------------------
    -- 2. Task chuyển thành 'in-review' -> Thông báo cho Manager
    ------------------------------------------------------------------
    IF UPDATE(status)
    BEGIN
        INSERT INTO [Notification] ([content], [date], [project_id], [task_id])
        SELECT
            N'Task #' + CAST(i.id AS NVARCHAR) + N' has been submitted for review.',
            GETDATE(),
            i.project_id,
            i.id
        FROM inserted i
        JOIN deleted d ON i.id = d.id
        WHERE i.[personal] = 0
          AND d.[personal] = 0
          AND d.status <> 'in-review'
          AND i.status = 'in-review';

        INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
        SELECT n.id, pm.user_id, 'unread'
        FROM [Notification] n
        JOIN inserted i ON n.task_id = i.id
        JOIN [Project_Member] pm ON i.project_id = pm.project_id
        JOIN [Role] r ON pm.role_id = r.id
        WHERE i.[personal] = 0
          AND r.name = 'manager'
          AND n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
          AND NOT EXISTS (
              SELECT 1
              FROM [Notification_User] nu
              WHERE nu.notification_id = n.id AND nu.user_id = pm.user_id
          );
    END;

    ------------------------------------------------------------------
    -- 3. Task chuyển thành 'done' -> Thông báo cho Assignee
    ------------------------------------------------------------------
    IF UPDATE(status)
    BEGIN
        INSERT INTO [Notification] ([content], [date], [project_id], [task_id])
        SELECT
            N'Task #' + CAST(i.id AS NVARCHAR) + N' has been marked as done.',
            GETDATE(),
            i.project_id,
            i.id
        FROM inserted i
        JOIN deleted d ON i.id = d.id
        WHERE i.[personal] = 0
          AND d.[personal] = 0
          AND d.status <> 'done'
          AND i.status = 'done';

        INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
        SELECT n.id, i.user_id, 'unread'
        FROM [Notification] n
        JOIN inserted i ON n.task_id = i.id
        WHERE i.[personal] = 0
          AND n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
          AND NOT EXISTS (
              SELECT 1
              FROM [Notification_User] nu
              WHERE nu.notification_id = n.id AND nu.user_id = i.user_id
          );
    END;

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

    ------------------------------------------------------------------
    -- 5. Manager tạo task mới (Trạng thái mặc định pending-accept) -> Gửi Assignee
    ------------------------------------------------------------------
    INSERT INTO [Notification] ([content], [date], [project_id], [task_id])
    SELECT
        N'You have new task to confirm: #' + CAST(i.id AS NVARCHAR),
        GETDATE(),
        i.project_id,
        i.id
    FROM inserted i
    LEFT JOIN deleted d ON i.id = d.id
    WHERE d.id IS NULL
      AND i.[personal] = 0
      AND i.status = 'pending-accept';

    INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
    SELECT n.id, i.user_id, 'unread'
    FROM [Notification] n
    JOIN inserted i ON n.task_id = i.id
    WHERE i.[personal] = 0
      AND i.status = 'pending-accept'
      AND n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
      AND NOT EXISTS (
          SELECT 1
          FROM [Notification_User] nu
          WHERE nu.notification_id = n.id AND nu.user_id = i.user_id
      );

    ------------------------------------------------------------------
    -- 6. Manager đổi Assignee hoặc Assignee Accept Task -> Xóa Feedback cũ
    ------------------------------------------------------------------
    IF UPDATE(user_id) OR UPDATE(status)
    BEGIN
        DELETE FROM [Feedback]
        WHERE task_id IN (
            SELECT i.id
            FROM inserted i
            JOIN deleted d ON i.id = d.id
            WHERE i.[personal] = 0
              AND d.[personal] = 0
              AND (
                  (i.user_id <> d.user_id)
                  OR (d.status = 'pending-accept' AND i.status = 'to-do')
              )
        );
    END;
END;
GO


-- BR: Khi có bản ghi Summary mới được tạo cho Project -> Thông báo tới tất cả member
CREATE TRIGGER trg_Project_Summarize_Notification
ON [Summary]
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;

    INSERT INTO [Notification] ([content], [date], [project_id], [task_id])
    SELECT
        N'Project ''' + p.name + N''' has a new summary (checkpoint: ' + CONVERT(NVARCHAR(30), i.[checkpoint], 120) + N').',
        GETDATE(),
        i.project_id,
        NULL
    FROM inserted i
    JOIN [Project] p ON i.project_id = p.id;

    INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
    SELECT n.id, pm.user_id, 'unread'
    FROM [Notification] n
    JOIN [Project_Member] pm ON n.project_id = pm.project_id
    WHERE n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
      AND n.task_id IS NULL
      AND NOT EXISTS (
          SELECT 1
          FROM [Notification_User] nu
          WHERE nu.notification_id = n.id AND nu.user_id = pm.user_id
      );
END;
GO


-- BR: Khi Feedback được thêm hoặc cập nhật phản hồi -> Gửi thông báo tương ứng
CREATE TRIGGER trg_Feedback_Notification
ON [Feedback]
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF UPDATE(manager_response)
    BEGIN
        INSERT INTO [Notification] ([content], [date], [project_id], [task_id])
        SELECT
            N'Manager has recently responded to your feedback #' + CAST(t.id AS NVARCHAR),
            GETDATE(),
            t.project_id,
            t.id
        FROM inserted i
        JOIN [Task] t ON i.task_id = t.id
        WHERE i.manager_response IS NOT NULL;

        INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
        SELECT n.id, t.user_id, 'unread'
        FROM [Notification] n
        JOIN [Task] t ON n.task_id = t.id
        WHERE n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
          AND NOT EXISTS (
              SELECT 1
              FROM [Notification_User] nu
              WHERE nu.notification_id = n.id AND nu.user_id = t.user_id
          );
    END;

    IF UPDATE(member_feedback)
    BEGIN
        INSERT INTO [Notification] ([content], [date], [project_id], [task_id])
        SELECT
            N'New feedback from member for #' + CAST(t.id AS NVARCHAR),
            GETDATE(),
            t.project_id,
            t.id
        FROM inserted i
        JOIN [Task] t ON i.task_id = t.id
        WHERE i.member_feedback IS NOT NULL;

        INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
        SELECT n.id, pm.user_id, 'unread'
        FROM [Notification] n
        JOIN [Task] t ON n.task_id = t.id
        JOIN [Project_Member] pm ON t.project_id = pm.project_id
        JOIN [Role] r ON pm.role_id = r.id
        WHERE r.name = 'manager'
          AND n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
          AND NOT EXISTS (
              SELECT 1
              FROM [Notification_User] nu
              WHERE nu.notification_id = n.id AND nu.user_id = pm.user_id
          );
    END;
END;
GO