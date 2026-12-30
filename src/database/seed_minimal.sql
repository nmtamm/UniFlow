-- ============================================================================
-- UniFlowDB Minimal Reference Seed (Idempotent)
-- Seeds only static reference lookup rows required by the application & E2E tests.
-- ============================================================================

USE [UniFlowDB];
GO

SET NOCOUNT ON;
SET XACT_ABORT ON;
GO

BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.Role', N'U') IS NULL
    THROW 50001, 'Run schema.sql before seed_minimal.sql.', 1;

IF NOT EXISTS (SELECT 1 FROM [dbo].[Role] WHERE [id] = 1)
   OR NOT EXISTS (SELECT 1 FROM [dbo].[Role] WHERE [id] = 2)
BEGIN
    SET IDENTITY_INSERT [dbo].[Role] ON;

    IF NOT EXISTS (SELECT 1 FROM [dbo].[Role] WHERE [id] = 1)
        INSERT INTO [dbo].[Role] ([id], [name]) VALUES (1, N'Manager');

    IF NOT EXISTS (SELECT 1 FROM [dbo].[Role] WHERE [id] = 2)
        INSERT INTO [dbo].[Role] ([id], [name]) VALUES (2, N'Member');

    SET IDENTITY_INSERT [dbo].[Role] OFF;
END;

DECLARE @max_role_id INT = ISNULL((SELECT MAX([id]) FROM [dbo].[Role]), 0);
DBCC CHECKIDENT (N'[dbo].[Role]', RESEED, @max_role_id);

COMMIT TRANSACTION;
GO
