USE UniFlowDB;
GO

-- Create a master key for the database if it doesn't already exist
IF NOT EXISTS (SELECT * FROM sys.symmetric_keys WHERE name = '##MS_DatabaseMasterKey##')
BEGIN
CREATE MASTER KEY ENCRYPTION BY PASSWORD = N'your-master-key-password';
END
GO

-------------------------------------------
--Service Broker for Notifications
-------------------------------------------

-- 1. Define the message type
CREATE MESSAGE TYPE [//UniFlow/Notification]
VALIDATION = NONE;
GO

-- 2. Define the contract
CREATE CONTRACT [//UniFlow/NotificationContract]
(
    [//UniFlow/Notification]
    SENT BY INITIATOR
);
GO

-- 3. Create the queue that receives notifications
CREATE QUEUE dbo.UniFlowNotificationQueue;
GO

-- 4. Create the receiving service
CREATE SERVICE [//UniFlow/NotificationService]
ON QUEUE dbo.UniFlowNotificationQueue
(
    [//UniFlow/NotificationContract]
);
GO

-- 5. Create the sender queue
CREATE QUEUE dbo.UniFlowNotificationSenderQueue;
GO

-- 6. Create the sender service
CREATE SERVICE [//UniFlow/NotificationSenderService]
ON QUEUE dbo.UniFlowNotificationSenderQueue;
GO

CREATE OR ALTER TRIGGER trg_Notification_ServiceBroker
ON [Notification]
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;

    -- No inserted records
    IF NOT EXISTS (SELECT 1 FROM inserted)
        RETURN;

    DECLARE @dialog_handle UNIQUEIDENTIFIER;
    DECLARE @payload NVARCHAR(MAX);

    -- Generate JSON containing all inserted notifications
    SELECT @payload = (
        SELECT
            i.id AS notification_id,
            i.project_id,
            i.task_id,
            i.event,
            i.content
        FROM inserted i
        FOR JSON PATH
    );

    -- Create conversation
    BEGIN DIALOG @dialog_handle
        FROM SERVICE [//UniFlow/NotificationSenderService]
        TO SERVICE N'//UniFlow/NotificationService'
        ON CONTRACT [//UniFlow/NotificationContract];

    -- Send notification event
    SEND ON CONVERSATION (@dialog_handle)
        MESSAGE TYPE [//UniFlow/Notification]
        (CONVERT(VARBINARY(MAX), @payload));

    -- Close conversation
    END CONVERSATION @dialog_handle;
END;
GO

------------------------------------------
--Service Broker for Project Scheduler
------------------------------------------

-- 1. Define scheduler message type
CREATE MESSAGE TYPE [//UniFlow/ProjectScheduler]
VALIDATION = NONE;
GO

-- 2. Define scheduler contract
CREATE CONTRACT [//UniFlow/ProjectSchedulerContract]
(
    [//UniFlow/ProjectScheduler]
    SENT BY INITIATOR
);
GO

-- 3. Create scheduler queue
CREATE QUEUE dbo.UniFlowProjectSchedulerQueue;
GO

-- 4. Create receiving service
CREATE SERVICE [//UniFlow/ProjectSchedulerService]
ON QUEUE dbo.UniFlowProjectSchedulerQueue
(
    [//UniFlow/ProjectSchedulerContract]
);
GO

-- 5. Create sender queue
CREATE QUEUE dbo.UniFlowProjectSchedulerSenderQueue;
GO

-- 6. Create sender service
CREATE SERVICE [//UniFlow/ProjectSchedulerSenderService]
ON QUEUE dbo.UniFlowProjectSchedulerSenderQueue;
GO

CREATE OR ALTER TRIGGER trg_Project_Scheduler_ServiceBroker
ON [Project]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @payload NVARCHAR(MAX);
    DECLARE @dialog_handle UNIQUEIDENTIFIER;

    -- Identify affected projects
    SELECT @payload = (
        SELECT
            COALESCE(i.id, d.id) AS project_id,

            CASE
                WHEN d.id IS NULL THEN 'INSERT'
                WHEN i.id IS NULL THEN 'DELETE'
                ELSE 'UPDATE'
            END AS operation

        FROM inserted i

        FULL OUTER JOIN deleted d
            ON i.id = d.id

        WHERE
            -- New project
            d.id IS NULL

            -- Deleted project
            OR i.id IS NULL

            -- Relevant scheduling changes only. Lease heartbeats, message
            -- cursors and unrelated writes must not enqueue reschedule events.
            OR EXISTS (
                SELECT
                    i.auto_summary_interval_minutes,
                    i.auto_extract_interval_minutes,
                    i.reminder_interval_minutes,
                    i.auto_summary_enabled,
                    i.auto_extract_enabled,
                    i.llm_cooldown_minutes,
                    i.max_messages_per_llm_run,
                    i.latest_reminder_time,
                    i.latest_summarization_time,
                    i.latest_extraction_time,
                    i.last_llm_run_at,
                    i.summary_retry_at,
                    i.extract_retry_at
                EXCEPT
                SELECT
                    d.auto_summary_interval_minutes,
                    d.auto_extract_interval_minutes,
                    d.reminder_interval_minutes,
                    d.auto_summary_enabled,
                    d.auto_extract_enabled,
                    d.llm_cooldown_minutes,
                    d.max_messages_per_llm_run,
                    d.latest_reminder_time,
                    d.latest_summarization_time,
                    d.latest_extraction_time,
                    d.last_llm_run_at,
                    d.summary_retry_at,
                    d.extract_retry_at
            )

        FOR JSON PATH
    );

    IF @payload IS NULL OR @payload = '[]'
        RETURN;

    BEGIN DIALOG @dialog_handle
        FROM SERVICE [//UniFlow/ProjectSchedulerSenderService]
        TO SERVICE N'//UniFlow/ProjectSchedulerService'
        ON CONTRACT [//UniFlow/ProjectSchedulerContract];

    SEND ON CONVERSATION (@dialog_handle)
        MESSAGE TYPE [//UniFlow/ProjectScheduler]
        (CONVERT(VARBINARY(MAX), @payload));

    END CONVERSATION @dialog_handle;
END;
GO

-------------------------------------------
--Service Broker for SummaryStatus
-------------------------------------------

-- 1. Define the message type
CREATE MESSAGE TYPE [//UniFlow/SummaryStatus]
VALIDATION = NONE;
GO

-- 2. Define the contract
CREATE CONTRACT [//UniFlow/SummaryStatusContract]
(
    [//UniFlow/SummaryStatus]
    SENT BY INITIATOR
);
GO

-- 3. Create the queue that receives notifications
CREATE QUEUE dbo.UniFlowSummaryStatusQueue;
GO

-- 4. Create the receiving service
CREATE SERVICE [//UniFlow/SummaryStatusService]
ON QUEUE dbo.UniFlowSummaryStatusQueue
(
    [//UniFlow/SummaryStatusContract]
);
GO

-- 5. Create the sender queue
CREATE QUEUE dbo.UniFlowSummaryStatusSenderQueue;
GO

-- 6. Create the sender service
CREATE SERVICE [//UniFlow/SummaryStatusSenderService]
ON QUEUE dbo.UniFlowSummaryStatusSenderQueue;
GO

CREATE OR ALTER TRIGGER trg_SummaryStatus_ServiceBroker
ON [PROJECT]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    -- Check if update affects summarization_status column
    IF NOT EXISTS (SELECT 1 FROM inserted i
                   JOIN deleted d ON i.id = d.id
                   WHERE i.summarization_status <> d.summarization_status)
        RETURN;


    DECLARE @dialog_handle UNIQUEIDENTIFIER;
    DECLARE @payload NVARCHAR(MAX);

    -- Generate JSON containing all inserted notifications
    SELECT @payload = (
        SELECT
            i.id AS project_id,
            i.summarization_status
        FROM inserted i
        JOIN deleted d ON i.id = d.id
        WHERE i.summarization_status <> d.summarization_status
        FOR JSON PATH
    );
    
    -- Create conversation
    BEGIN DIALOG @dialog_handle
        FROM SERVICE [//UniFlow/SummaryStatusSenderService]
        TO SERVICE N'//UniFlow/SummaryStatusService'
        ON CONTRACT [//UniFlow/SummaryStatusContract];

    -- Send notification event
    SEND ON CONVERSATION (@dialog_handle)
        MESSAGE TYPE [//UniFlow/SummaryStatus]
        (CONVERT(VARBINARY(MAX), @payload));

    -- Close conversation
    END CONVERSATION @dialog_handle;
END;
GO

-------------------------------------------
--Service Broker for ExtractionStatus
-------------------------------------------

-- 1. Define the message type
CREATE MESSAGE TYPE [//UniFlow/ExtractionStatus]
VALIDATION = NONE;
GO

-- 2. Define the contract
CREATE CONTRACT [//UniFlow/ExtractionStatusContract]
(
    [//UniFlow/ExtractionStatus]
    SENT BY INITIATOR
);
GO

-- 3. Create the queue that receives notifications
CREATE QUEUE dbo.UniFlowExtractionStatusQueue;
GO

-- 4. Create the receiving service
CREATE SERVICE [//UniFlow/ExtractionStatusService]
ON QUEUE dbo.UniFlowExtractionStatusQueue
(
    [//UniFlow/ExtractionStatusContract]
);
GO

-- 5. Create the sender queue
CREATE QUEUE dbo.UniFlowExtractionStatusSenderQueue;
GO

-- 6. Create the sender service
CREATE SERVICE [//UniFlow/ExtractionStatusSenderService]
ON QUEUE dbo.UniFlowExtractionStatusSenderQueue;
GO

CREATE OR ALTER TRIGGER trg_ExtractionStatus_ServiceBroker
ON [PROJECT]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    -- Check if update affects extraction_status column
    IF NOT EXISTS (SELECT 1 FROM inserted i
                   JOIN deleted d ON i.id = d.id
                   WHERE i.extraction_status <> d.extraction_status)
        RETURN;


    DECLARE @dialog_handle UNIQUEIDENTIFIER;
    DECLARE @payload NVARCHAR(MAX);

    -- Generate JSON containing all inserted notifications
    SELECT @payload = (
        SELECT
            i.id AS project_id,
            i.extraction_status
        FROM inserted i
        JOIN deleted d ON i.id = d.id
        WHERE i.extraction_status <> d.extraction_status
        FOR JSON PATH
    );
    
    -- Create conversation
    BEGIN DIALOG @dialog_handle
        FROM SERVICE [//UniFlow/ExtractionStatusSenderService]
        TO SERVICE N'//UniFlow/ExtractionStatusService'
        ON CONTRACT [//UniFlow/ExtractionStatusContract];

    -- Send notification event
    SEND ON CONVERSATION (@dialog_handle)
        MESSAGE TYPE [//UniFlow/ExtractionStatus]
        (CONVERT(VARBINARY(MAX), @payload));

    -- Close conversation
    END CONVERSATION @dialog_handle;
END;
GO

------------------------------------------
--Service Broker for Performance Review Scheduler
------------------------------------------

-- 1. Define scheduler message type
CREATE MESSAGE TYPE [//UniFlow/PerformanceReviewScheduler]
VALIDATION = NONE;
GO

-- 2. Define scheduler contract
CREATE CONTRACT [//UniFlow/PerformanceReviewSchedulerContract]
(
    [//UniFlow/PerformanceReviewScheduler]
    SENT BY INITIATOR
);
GO

-- 3. Create scheduler queue
CREATE QUEUE dbo.UniFlowPerformanceReviewSchedulerQueue;
GO

-- 4. Create receiving service
CREATE SERVICE [//UniFlow/PerformanceReviewSchedulerService]
ON QUEUE dbo.UniFlowPerformanceReviewSchedulerQueue
(
    [//UniFlow/PerformanceReviewSchedulerContract]
);
GO

-- 5. Create sender queue
CREATE QUEUE dbo.UniFlowPerformanceReviewSchedulerSenderQueue;
GO

-- 6. Create sender service
CREATE SERVICE [//UniFlow/PerformanceReviewSchedulerSenderService]
ON QUEUE dbo.UniFlowPerformanceReviewSchedulerSenderQueue;
GO

CREATE OR ALTER TRIGGER trg_Performance_Cycle_Scheduler_ServiceBroker
ON [Performance_Cycle]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @payload NVARCHAR(MAX);
    DECLARE @dialog_handle UNIQUEIDENTIFIER;

    SELECT @payload = (
        SELECT
            COALESCE(i.id, d.id) AS cycle_id,
            CASE
                WHEN d.id IS NULL THEN 'INSERT'
                WHEN i.id IS NULL THEN 'DELETE'
                ELSE 'UPDATE'
            END AS operation,
            i.status AS status,
            i.deadline AS deadline
        FROM inserted i
        FULL OUTER JOIN deleted d
            ON i.id = d.id
        WHERE
            d.id IS NULL
            OR i.id IS NULL
            OR i.deadline <> d.deadline
            OR i.status <> d.status
        FOR JSON PATH
    );

    IF @payload IS NULL OR @payload = '[]'
        RETURN;

    BEGIN DIALOG @dialog_handle
        FROM SERVICE [//UniFlow/PerformanceReviewSchedulerSenderService]
        TO SERVICE N'//UniFlow/PerformanceReviewSchedulerService'
        ON CONTRACT [//UniFlow/PerformanceReviewSchedulerContract];

    SEND ON CONVERSATION (@dialog_handle)
        MESSAGE TYPE [//UniFlow/PerformanceReviewScheduler]
        (CONVERT(VARBINARY(MAX), @payload));

    END CONVERSATION @dialog_handle;
END;
GO

-------------------------------------------
--Service Broker for Tasks
-------------------------------------------

-- 1. Define the message type
CREATE MESSAGE TYPE [//UniFlow/Task]
VALIDATION = NONE;
GO

-- 2. Define the contract
CREATE CONTRACT [//UniFlow/TaskContract]
(
    [//UniFlow/Task]
    SENT BY INITIATOR
);
GO

-- 3. Create the queue that receives notifications
CREATE QUEUE dbo.UniFlowTaskQueue;
GO

-- 4. Create the receiving service
CREATE SERVICE [//UniFlow/TaskService]
ON QUEUE dbo.UniFlowTaskQueue
(
    [//UniFlow/TaskContract]
);
GO

-- 5. Create the sender queue
CREATE QUEUE dbo.UniFlowTaskSenderQueue;
GO

-- 6. Create the sender service
CREATE SERVICE [//UniFlow/TaskSenderService]
ON QUEUE dbo.UniFlowTaskSenderQueue;
GO

CREATE OR ALTER TRIGGER trg_Task_ServiceBroker
ON [Task]
AFTER INSERT, UPDATE, DELETE
AS
BEGIN
    SET NOCOUNT ON;

    -- No inserted records
    IF NOT EXISTS (SELECT 1 FROM inserted)
        RETURN;

    DECLARE @dialog_handle UNIQUEIDENTIFIER;
    DECLARE @payload NVARCHAR(MAX);

    -- Generate JSON containing all inserted notifications
    SELECT @payload = (
        SELECT
            i.id AS task_id,
            i.project_id
        FROM inserted i
        FOR JSON PATH
    );

    -- Create conversation
    BEGIN DIALOG @dialog_handle
        FROM SERVICE [//UniFlow/TaskSenderService]
        TO SERVICE N'//UniFlow/TaskService'
        ON CONTRACT [//UniFlow/TaskContract];

    -- Send notification event
    SEND ON CONVERSATION (@dialog_handle)
        MESSAGE TYPE [//UniFlow/Task]
        (CONVERT(VARBINARY(MAX), @payload));

    -- Close conversation
    END CONVERSATION @dialog_handle;
END;
GO