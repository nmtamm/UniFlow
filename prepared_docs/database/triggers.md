# Database Design Recommendations: Triggers & Business Rules

## 1. Executive Summary

UniFlow is a collaborative project management and AI-assisted workflow platform that bridges informal chat platforms (Discord, Telegram) and structured task tracking. 

Based on the 10 core tables in [`UniFlowDB`](file:///home/tunako/Projects/GitProject/CS300_Project/src/backend/app/database/schema.sql) and the requirements outlined in [`Vision_Document.pdf`](file:///home/tunako/Projects/GitProject/CS300_Project/docs/requirements/Vision_Document.pdf), [`SDP.pdf`](file:///home/tunako/Projects/GitProject/CS300_Project/docs/management/SDP.pdf), and [`Design-V4.md`](file:///home/tunako/Projects/GitProject/CS300_Project/docs/analysis%20and%20design/Design-V4.md), this document details recommended **database triggers**, the specific **business rules** justifying them, and their technical design for Microsoft SQL Server (MSSQL).

---

## 2. Business Rules from Project Documentation

The project specification establishes several functional rules and workflows that benefit from automated, database-level enforcement:

| Doc Source | Section / Feature | Business Rule Statement | Trigger Application |
| :--- | :--- | :--- | :--- |
| **`Vision_Document.pdf`** | Feature 6: *Notifications & Deadline Monitoring* | *"Identify approaching deadlines and overdue tasks and notify users... Besides the application can track user’s gesture after they are assigned a task. If there is no further action, there will be a prompt to ask whether they have started their task and their response will be recorded."* | **BR-1**: When a task is assigned, initialize activity monitoring window. Trigger automated reminder/prompt if task remains in `'to-do'` without activity. |
| **`Vision_Document.pdf`** | Feature 4: *Project Progress Tracking* | *"Provide an overview of assigned, ongoing, completed, and overdue tasks. Update task status based on available information... helping teams monitor their progress."* | **BR-2**: Task completion timestamping (`complete_time = GETDATE()`) must be recorded immediately upon reaching `'done'` to provide accurate progress metrics. |
| **`Vision_Document.pdf`** | Feature 3: *Task Assignment & Review* | *"For automatic assignments, the manager reviews and approves the proposed distribution before team members review and agree on their assigned tasks."* | **BR-3**: When a task is assigned or marked `'in-review'`, the assignee or manager must receive an automated notification entry in `[Notification]` and `[Notification_User]`. |
| **`SDP.pdf`** | Section 1.2: *Scope & Deliverables* | *"Interactive Task Board & Sprint Planning: Backlog, In Progress, Review, and Finish states with parent-child task tracking for rework cycles, plus automatic sprint assignment."* | **BR-4**: Parent-child task hierarchy must be strictly validated. Subtasks must inherit the parent task's `project_id` and circular references must be rejected. |
| **`Design-V4.md`** | Section 2.1: *Extraction Pipeline* | *"Move `last_fetched_at` to the request time only when manager submits review... `last_fetched_at < timestamp ≤ request time`."* | **BR-5**: Updating extraction cursors on `[Project]` should enforce monotonic progress so message windows are never skipped or backtracked. |

---

## 3. Recommended Triggers Architecture

```mermaid
flowchart TD
    subgraph TaskEvents["Task Events"]
        T1["Task INSERT / UPDATE"]
        T2["Task Status -> 'done'"]
        T3["Task Status -> 'in-review'"]
    end

    subgraph TriggerActions["Automated Trigger Side-Effects"]
        A1["trg_Task_SetCompleteTime<br/>Auto stamp complete_time (BR-2)"]
        A2["trg_Task_NotifyAssignee<br/>Create Notification & Notification_User (BR-3)"]
        A3["trg_Task_GestureTracking<br/>Notify whoever the task waits on, on the project cadence (BR-1)"]
        A4["trg_Task_PreventCycle<br/>Validate Hierarchy (BR-4)"]
    end

    T2 --> A1
    T1 --> A2
    T1 --> A3
    T1 --> A4
```

> [!NOTE]
> All SQL Server trigger implementations must be set-based (handling multi-row operations via the `inserted` and `deleted` pseudo-tables) rather than assuming single-row execution.

---

## 4. Trigger Catalog & Technical Specifications

### Trigger 1: Automatic Task Completion & Lifecycle Timestamping (BR-2)
* **Target Table**: `[Task]`
* **Type**: `AFTER UPDATE`
* **Supported Rule**: Feature 4 (*Progress Tracking*) — automatic recording of completion.
* **Objective**:
  - When a task's `status` changes to `'done'`, automatically set `complete_time = GETDATE()`.
  - If a task is transitioned *out* of `'done'` (e.g., reopened to `'on-going'`), clear `complete_time` back to `NULL`.
* **Rationale**: Eliminates client-side clock drift and guarantees reliable reporting metrics (e.g., lead time, sprint burndown).
* **Suggested Design**:
  ```sql
  CREATE TRIGGER trg_Task_UpdateCompletionTime
  ON [Task]
  AFTER UPDATE
  AS
  BEGIN
      SET NOCOUNT ON;
      IF UPDATE([status])
      BEGIN
          UPDATE t
          SET complete_time = CASE 
              WHEN i.[status] = 'done' AND ISNULL(d.[status], '') <> 'done' THEN GETDATE()
              WHEN i.[status] <> 'done' AND d.[status] = 'done' THEN NULL
              ELSE t.complete_time
          END
          FROM [Task] t
          INNER JOIN inserted i ON t.id = i.id
          INNER JOIN deleted d ON t.id = d.id;
      END
  END;
  ```

---

### Trigger 2: Automated Notification on Task Assignment & Review Status (BR-3)
* **Target Table**: `[Task]`
* **Type**: `AFTER INSERT, UPDATE`
* **Supported Rule**: Feature 3 & 6 (*Task Assignment & Notification*) — notifying assignees and managers.
* **Objective**:
  - When a new task is assigned to a user (`user_id`), or when a task's `status` changes to `'in-review'`, automatically create a record in `[Notification]` and insert unread recipients into `[Notification_User]`.
  - Notifies project managers when tasks are submitted for review.
* **Rationale**: Avoids dual-write inconsistencies where an API updates the task but fails before creating notification records.
* **Suggested Design Pattern**:
  ```sql
  CREATE TRIGGER trg_Task_NotifyAssignee
  ON [Task]
  AFTER INSERT, UPDATE
  AS
  BEGIN
      SET NOCOUNT ON;
      
      -- Declare table variable to capture generated notification IDs
      DECLARE @NewNotifications TABLE (NotificationId INT, UserId INT);

      -- Insert into Notification for reassigned or newly assigned tasks
      INSERT INTO [Notification] ([content], [date], [project_id], [task_id])
      OUTPUT inserted.id, i.user_id INTO @NewNotifications(NotificationId, UserId)
      SELECT 
          CONCAT('You have been assigned to task: ', i.description),
          GETDATE(),
          i.project_id,
          i.id
      FROM inserted i
      LEFT JOIN deleted d ON i.id = d.id
      WHERE d.id IS NULL OR (i.user_id <> d.user_id);

      -- Fan-out to Notification_User with status 'unread'
      INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
      SELECT NotificationId, UserId, 'unread'
      FROM @NewNotifications;
  END;
  ```

---

### Trigger 3: Gesture Monitoring & Inactivity Check-In Prompt Trigger (BR-1)
* **Target Table**: `[Task]`
* **Type**: `AFTER INSERT, UPDATE`
* **Supported Rule**: Feature 6 (*Gesture Tracking & Inactivity Nudges*) — prompts when assigned tasks show no progress.
* **Objective**:
  - A reminder is **derived, not stored**: the `[Reminder]` table is dropped, and the cadence lives on `[Project].reminder_interval_minutes` (default `1440`, floor `30`) plus `[Project].latest_reminder_time`. See [Proactive Notification API Contract](../api-contract/proactive-notification-api-contract.md).
  - Two windows, neither of which looks at the due date: the **assignee** is reminded while the task is `'to-do'`, `'on-going'` or `'rework_requested'`; a **manager** of the project is reminded while it is `'in-review'`.
  - Each sweep writes `[Notification]` + `[Notification_User]` rows (`event` `'reminder'` / `'reminder_resent'`) and moves `latest_reminder_time` forward, so the notification tables carry the history the dropped table used to.
  - An assignee's `'Yes'` promotes `'to-do' -> 'on-going'`; a `'No'` is recorded as member feedback on the task and leaves the status alone.

---

### Trigger 4: Recursive Hierarchy & Circular Subtask Guard (BR-4)
* **Target Table**: `[Task]`
* **Type**: `AFTER INSERT, UPDATE`
* **Supported Rule**: SDP Section 1.2 (*Parent-Child Task Tracking for Rework Cycles*).
* **Objective**:
  - Prevent cyclic references where `Task A -> Task B -> Task A` via `parent_task_id`.
  - Ensure a subtask belongs to the same `project_id` as its parent task.
* **Rationale**: A self-referencing foreign key constraint (`FK_Task_Parent`) only guarantees that `parent_task_id` exists; it does **not** prevent infinite loops or cross-project parent linking.
* **Suggested Logic**:
  ```sql
  CREATE TRIGGER trg_Task_PreventCycle
  ON [Task]
  AFTER INSERT, UPDATE
  AS
  BEGIN
      SET NOCOUNT ON;

      -- 1. Ensure project_id matches parent task's project_id
      IF EXISTS (
          SELECT 1 
          FROM inserted i
          JOIN [Task] parent ON i.parent_task_id = parent.id
          WHERE i.project_id <> parent.project_id
      )
      BEGIN
          RAISERROR('Subtask project_id must match parent task project_id.', 16, 1);
          ROLLBACK TRANSACTION;
          RETURN;
      END;

      -- 2. Detect direct or indirect circular loops via CTE
      ;WITH TaskHierarchy AS (
          SELECT id, parent_task_id, id AS root_task_id, 1 AS depth
          FROM inserted
          WHERE parent_task_id IS NOT NULL

          UNION ALL

          SELECT t.id, t.parent_task_id, th.root_task_id, th.depth + 1
          FROM [Task] t
          INNER JOIN TaskHierarchy th ON t.id = th.parent_task_id
          WHERE th.depth < 10
      )
      IF EXISTS (
          SELECT 1 FROM TaskHierarchy WHERE id = root_task_id
      )
      BEGIN
          RAISERROR('Circular subtask reference detected.', 16, 1);
          ROLLBACK TRANSACTION;
          RETURN;
      END;
  END;
  ```

---

### Trigger 5: Broadcast Notification Dispatcher to Project Members
* **Target Table**: `[Notification]`
* **Type**: `AFTER INSERT`
* **Supported Rule**: Vision Doc Feature 6 (*Project-wide notifications*).
* **Objective**:
  - For project-wide announcements (`task_id IS NULL`), automatically broadcast the notification by inserting rows into `[Notification_User]` for all members registered in `[Project_Member]` for that `project_id`.

---

## 5. Summary Matrix & Priorities

| Trigger Name | Target Table | Type | Supported Business Rule | Priority |
| :--- | :--- | :--- | :--- | :---: |
| `trg_Task_UpdateCompletionTime` | `[Task]` | `AFTER UPDATE` | `Vision_Document.pdf` (Feature 4) | **High** |
| `trg_Task_PreventCycle` | `[Task]` | `AFTER INSERT, UPDATE` | `SDP.pdf` (Section 1.2) | **High** |
| `trg_Task_NotifyAssignee` | `[Task]` | `AFTER INSERT, UPDATE` | `Vision_Document.pdf` (Feature 3 & 6) | **Medium** |
| `trg_Task_GestureTracking` | `[Task]` | `AFTER INSERT, UPDATE` | `Vision_Document.pdf` (Feature 6) | **Medium** |
| `trg_Notification_Broadcast` | `[Notification]` | `AFTER INSERT` | `Vision_Document.pdf` (Feature 6) | **Low** |
