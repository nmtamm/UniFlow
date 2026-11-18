-- BR: Status của task chỉ được tiến lên không được lùi lại. Cụ thể: đối với member chỉ đi từ pending -> to-do -> in-review.
use UniFlowDB
go

CREATE TRIGGER trg_Task_EnforceStatusProgression
ON [Task]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    
    -- Chỉ kiểm tra khi cột status được cập nhật
    IF UPDATE(status)
    BEGIN
        -- Quy đổi trạng thái thành cấp độ số để so sánh
        -- pending-accept = 1, to-do = 2, on-going = 3, in-review = 4, done = 5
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
                    WHEN 'done' THEN 5 
                    ELSE 0 END) 
                > 
                (CASE i.status 
                    WHEN 'pending-accept' THEN 1 
                    WHEN 'to-do' THEN 2 
                    WHEN 'on-going' THEN 3 
                    WHEN 'in-review' THEN 4 
                    WHEN 'done' THEN 5 
                    ELSE 0 END)
        )
        BEGIN
            RAISERROR ('Business Rule Violation: Task status cannot regress. You can only progress the status forward.', 16, 1);
            ROLLBACK TRANSACTION;
        END
    END
END;
GO


-- BR: Maneger chỉ có thể cập nhật trực tiếp status của children task sâu nhất từ in-review -> done. Sau đó các parent task cao hơn sẽ tự động cập nhật status từ in-review -> done.
CREATE TRIGGER trg_Task_ChainCascadeDone
ON [Task]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    -- Chỉ xử lý khi có cập nhật cột status
    IF UPDATE(status)
    BEGIN
        ------------------------------------------------------------------
        -- 1. KIỂM TRA RÀNG BUỘC: Không cho phép Manager đánh dấu 'done' 
        --    cho task cấp trên nếu task con (child) chưa hoàn thành ('done').
        --    Điều này ép buộc chỉ được cập nhật từ deepest child lên.
        ------------------------------------------------------------------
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

        ------------------------------------------------------------------
        -- 2. TỰ ĐỘNG CẬP NHẬT (CASCADING UPWARD): Khi một task chuyển thành 'done'
        --    (đặc biệt là deepest child), tự động đẩy trạng thái 'done' lên 
        --    tất cả các parent task cấp trên trong chuỗi phân cấp.
        ------------------------------------------------------------------
        ;WITH AncestorChain AS (
            -- Anchor member: Các task vừa được cập nhật thành 'done'
            SELECT id, parent_task_id
            FROM inserted
            WHERE status = 'done'
            
            UNION ALL
            
            -- Recursive member: Lấy ngược lên các task cha (parent) phía trên
            SELECT p.id, p.parent_task_id
            FROM [Task] p
            INNER JOIN AncestorChain ac ON ac.parent_task_id = p.id
            WHERE p.status <> 'done'
        )
        UPDATE t
        SET t.status = 'done',
            t.complete_time = ISNULL(t.complete_time, GETDATE())
        FROM [Task] t
        INNER JOIN AncestorChain ac ON t.id = ac.id;
    END;
END;
GO


-- BR: Xoá project
CREATE TRIGGER trg_Project_CascadeDelete
ON [Project]
INSTEAD OF DELETE
AS
BEGIN
    SET NOCOUNT ON;

    -- 1. Xóa Notification_User liên quan đến các Notification của project bị xóa
    DELETE nu
    FROM [Notification_User] nu
    JOIN [Notification] n ON nu.notification_id = n.id
    JOIN deleted d ON n.project_id = d.id;

    -- 2. Xóa các Notification của project
    DELETE FROM [Notification] 
    WHERE project_id IN (SELECT id FROM deleted);

    -- 3. Xóa Resource liên quan đến Task của project
    DELETE r
    FROM [Resource] r
    JOIN [Task] t ON r.task_id = t.id
    JOIN deleted d ON t.project_id = d.id;

    -- 4. Xóa Assignment_Feedback liên quan đến Task của project
    DELETE af
    FROM [Assignment_Feedback] af
    JOIN [Task] t ON af.task_id = t.id
    JOIN deleted d ON t.project_id = d.id;

    -- 5. Xóa Reminder liên quan đến Task của project
    DELETE rem
    FROM [Reminder] rem
    JOIN [Task] t ON rem.task_id = t.id
    JOIN deleted d ON t.project_id = d.id;

    -- 6. Xóa Task, Purpose, Sprint, Project_Member
    DELETE FROM [Task] WHERE project_id IN (SELECT id FROM deleted);
    DELETE FROM [Purpose] WHERE project_id IN (SELECT id FROM deleted);
    DELETE FROM [Sprint] WHERE project_id IN (SELECT id FROM deleted);
    DELETE FROM [Project_Member] WHERE project_id IN (SELECT id FROM deleted);

    -- 7. Cuối cùng xóa Project
    DELETE FROM [Project] WHERE id IN (SELECT id FROM deleted);
END;
GO


-- BR: Xử lý các sự kiện thay đổi trên Project & Task (Summarize, Sprint, Purpose, Status, Assignment)
CREATE TRIGGER trg_UniFlow_Notifications_And_Workflows
ON [Task]
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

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
        WHERE (ISNULL(i.sprint_id, 0) <> ISNULL(d.sprint_id, 0)) 
           OR (ISNULL(i.purpose_id, 0) <> ISNULL(d.purpose_id, 0));

        -- Gửi tới Assignee (user_id của task)
        INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
        SELECT n.id, i.user_id, 'unread'
        FROM [Notification] n
        JOIN inserted i ON n.task_id = i.id
        WHERE n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
          AND NOT EXISTS (SELECT 1 FROM [Notification_User] nu WHERE nu.notification_id = n.id AND nu.user_id = i.user_id);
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
        WHERE d.status <> 'in-review' AND i.status = 'in-review';

        -- Gửi tới tất cả Manager trong project đó (Role có name = 'manager')
        INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
        SELECT n.id, pm.user_id, 'unread'
        FROM [Notification] n
        JOIN inserted i ON n.task_id = i.id
        JOIN [Project_Member] pm ON i.project_id = pm.project_id
        JOIN [Role] r ON pm.role_id = r.id
        WHERE r.name = 'manager'
          AND n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
          AND NOT EXISTS (SELECT 1 FROM [Notification_User] nu WHERE nu.notification_id = n.id AND nu.user_id = pm.user_id);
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
        WHERE d.status <> 'done' AND i.status = 'done';

        INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
        SELECT n.id, i.user_id, 'unread'
        FROM [Notification] n
        JOIN inserted i ON n.task_id = i.id
        WHERE n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
          AND NOT EXISTS (SELECT 1 FROM [Notification_User] nu WHERE nu.notification_id = n.id AND nu.user_id = i.user_id);
    END;

    ------------------------------------------------------------------
    -- 4. Manager tạo task mới (Trạng thái mặc định pending-accept) -> Gửi Assignee
    ------------------------------------------------------------------
    INSERT INTO [Notification] ([content], [date], [project_id], [task_id])
    SELECT 
        N'You have new task to confirm: #' + CAST(i.id AS NVARCHAR),
        GETDATE(),
        i.project_id,
        i.id
    FROM inserted i
    LEFT JOIN deleted d ON i.id = d.id
    WHERE d.id IS NULL AND i.status = 'pending-accept';

    INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
    SELECT n.id, i.user_id, 'unread'
    FROM [Notification] n
    JOIN inserted i ON n.task_id = i.id
    WHERE n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
      AND i.status = 'pending-accept'
      AND NOT EXISTS (SELECT 1 FROM [Notification_User] nu WHERE nu.notification_id = n.id AND nu.user_id = i.user_id);

    ------------------------------------------------------------------
    -- 5. Manager đổi Assignee hoặc Assignee Accept Task -> Xóa Assignment_Feedback cũ
    ------------------------------------------------------------------
    -- Nếu user_id thay đổi (Đổi assignee) hoặc status chuyển từ pending-accept sang to-do (Accept task)
    IF UPDATE(user_id) OR UPDATE(status)
    BEGIN
        DELETE FROM [Assignment_Feedback]
        WHERE task_id IN (
            SELECT i.id 
            FROM inserted i
            JOIN deleted d ON i.id = d.id
            WHERE (i.user_id <> d.user_id) -- Đổi assignee
               OR (d.status = 'pending-accept' AND i.status = 'to-do') -- Accept task
        );
    END;
END;
GO


-- BR: Khi Project được summarize (cập nhật latest_summary) -> Thông báo tới tất cả member
CREATE TRIGGER trg_Project_Summarize_Notification
ON [Project]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    IF UPDATE(latest_summary) OR UPDATE(latest_summarization_time)
    BEGIN
        -- Tạo thông báo cho project
        INSERT INTO [Notification] ([content], [date], [project_id], [task_id])
        SELECT 
            N'Project ''' + i.name + N''' has been summarized. Check the latest summary for details.',
            GETDATE(),
            i.id,
            NULL
        FROM inserted i;

        -- Gửi thông báo tới TẤT CẢ thành viên trong project
        INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
        SELECT n.id, pm.user_id, 'unread'
        FROM [Notification] n
        JOIN [Project_Member] pm ON n.project_id = pm.project_id
        WHERE n.id > (SELECT ISNULL(MAX(notification_id), 0) FROM [Notification_User])
          AND n.task_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM [Notification_User] nu WHERE nu.notification_id = n.id AND nu.user_id = pm.user_id);
    END;
END;
GO


-- BR: Khi Assignment_Feedback được thêm hoặc cập nhật phản hồi -> Gửi thông báo tương ứng
CREATE TRIGGER trg_Assignment_Feedback_Notification
ON [Assignment_Feedback]
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;

    -- Nếu có phản hồi từ Manager (manager_response) -> Gửi thông báo tới Assignee của task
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
          AND NOT EXISTS (SELECT 1 FROM [Notification_User] nu WHERE nu.notification_id = n.id AND nu.user_id = t.user_id);
    END;

    -- Nếu có feedback từ Member (member_feedback) -> Gửi thông báo tới Manager của project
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
          AND NOT EXISTS (SELECT 1 FROM [Notification_User] nu WHERE nu.notification_id = n.id AND nu.user_id = pm.user_id);
    END;
END;
GO