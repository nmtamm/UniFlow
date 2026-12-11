-- Existing databases: make username uniqueness case-sensitive without changing data.
-- Fresh databases already receive this collation from schema.sql.
-- Handoff/preflight/rollback: prepared_docs/api-contract/auth-database-handoff.md.
-- Run on a staging copy first. ALTER COLUMN takes schema locks; pause account writes.
-- This handles the schema.sql single-column UNIQUE constraint only. Review custom
-- indexes, statistics, foreign keys and schema-bound dependencies before execution.
USE UniFlowDB;
GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.User', N'U') IS NULL
    THROW 50001, 'Run schema.sql before the username collation migration.', 1;

IF EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id = OBJECT_ID(N'dbo.User') AND name = N'user_name'
      AND collation_name <> N'SQL_Latin1_General_CP1_CS_AS'
)
BEGIN
    DECLARE @constraint_name sysname;
    DECLARE @drop_sql nvarchar(max);
    -- SQL Server cannot alter the column while its UNIQUE constraint depends on it.
    -- Discover generated constraint names; leave unrelated/composite constraints alone.
    DECLARE username_constraints CURSOR LOCAL FAST_FORWARD FOR
        SELECT kc.name
        FROM sys.key_constraints kc
        WHERE kc.parent_object_id = OBJECT_ID(N'dbo.User') AND kc.type = 'UQ'
          AND (SELECT COUNT(*) FROM sys.index_columns ic
               WHERE ic.object_id = kc.parent_object_id
                 AND ic.index_id = kc.unique_index_id AND ic.key_ordinal > 0) = 1
          AND EXISTS (
              SELECT 1 FROM sys.index_columns ic
              JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
              WHERE ic.object_id = kc.parent_object_id
                AND ic.index_id = kc.unique_index_id AND c.name = N'user_name'
          );
    OPEN username_constraints;
    FETCH NEXT FROM username_constraints INTO @constraint_name;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        SET @drop_sql = N'ALTER TABLE dbo.[User] DROP CONSTRAINT ' + QUOTENAME(@constraint_name);
        EXEC sys.sp_executesql @drop_sql;
        FETCH NEXT FROM username_constraints INTO @constraint_name;
    END;
    CLOSE username_constraints;
    DEALLOCATE username_constraints;

    ALTER TABLE dbo.[User] ALTER COLUMN [user_name]
        NVARCHAR(100) COLLATE SQL_Latin1_General_CP1_CS_AS NOT NULL;
    -- Database uniqueness is the final guard against two simultaneous registrations.
    ALTER TABLE dbo.[User] ADD CONSTRAINT UQ_User_UserName UNIQUE ([user_name]);
END;

COMMIT TRANSACTION;
GO
