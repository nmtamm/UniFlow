describe('System Test (Cypress): In-Chat Command Execution', () => {
  const apiBase = 'http://localhost:8000/api';
  const suffix = Math.random().toString(36).slice(2, 8);
  const username = `e2e_chat_${suffix}`;
  const serverId = `999000${suffix}`;
  const memberChatId = `888000${suffix}`;
  const outsiderChatId = `777000${suffix}`;
  const seededStatuses = ['pending-accept', 'to-do', 'on-going', 'in-review', 'done'];

  before(() => {
    cy.task(
      'runSql',
      `
      SET NOCOUNT ON;
      DECLARE @uid INT, @pid INT;
      INSERT INTO [User] ([user_name], [password], [fullname]) VALUES (N'${username}', N'HashedPass123!', N'Chat SysTest User');
      SET @uid = SCOPE_IDENTITY();

      DECLARE @p TABLE ([id] INT);
      INSERT INTO [Project] ([name], [server_id], [platform])
      OUTPUT INSERTED.[id] INTO @p
      VALUES (N'__sys_chat_${suffix}', N'${serverId}', N'Discord');
      SELECT @pid = [id] FROM @p;

      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
      VALUES (@pid, @uid, N'${memberChatId}', 2, 1);

      INSERT INTO [Task] ([title], [description], [assigned_time], [due_date], [status], [personal], [user_id], [project_id])
      VALUES
        (N'Task-pending-accept', N'Desc pending', GETUTCDATE(), DATEADD(day, 3, GETUTCDATE()), N'pending-accept', 0, @uid, @pid),
        (N'Task-to-do',          N'Desc todo',    GETUTCDATE(), DATEADD(day, 3, GETUTCDATE()), N'to-do',          0, @uid, @pid),
        (N'Task-on-going',       N'Desc ongoing', GETUTCDATE(), DATEADD(day, 3, GETUTCDATE()), N'on-going',       0, @uid, @pid),
        (N'Task-in-review',      N'Desc review',  GETUTCDATE(), DATEADD(day, 3, GETUTCDATE()), N'in-review',      0, @uid, @pid),
        (N'Task-done',           N'Desc done',    GETUTCDATE(), DATEADD(day, 3, GETUTCDATE()), N'done',           0, @uid, @pid);

      INSERT INTO [Summary] ([checkpoint], [summary], [project_id])
      VALUES
        (DATEADD(hour, -2, GETUTCDATE()), N'Checkpoint 1: Kickoff decisions', @pid),
        (DATEADD(hour, -1, GETUTCDATE()), N'Checkpoint 2: API integration complete', @pid);
      `,
    );
  });

  after(() => {
    cy.task(
      'runSql',
      `
      DECLARE @pid INT = (SELECT [id] FROM [Project] WHERE [server_id] = N'${serverId}');
      IF @pid IS NOT NULL
      BEGIN
        DELETE FROM [Notification_User]
        WHERE [notification_id] IN (SELECT [id] FROM [Notification] WHERE [project_id] = @pid);
        DELETE FROM [Notification] WHERE [project_id] = @pid;
        DELETE FROM [Summary] WHERE [project_id] = @pid;
        DELETE FROM [Task] WHERE [project_id] = @pid;
        DELETE FROM [Project_Member] WHERE [project_id] = @pid;
        DELETE FROM [Project] WHERE [id] = @pid;
      END
      DELETE FROM [User] WHERE [user_name] = N'${username}';
      `,
    );
  });

  it('E2E: /api/tasks returns all 5 statuses, filters each status accurately, and rejects unlinked user', () => {
    cy.request({
      url: `${apiBase}/tasks`,
      qs: { messaging_account_id: memberChatId, server_id: serverId },
    }).then((res) => {
      expect(res.status).to.eq(200);
      for (const st of seededStatuses) {
        expect(res.body).to.include(`Task-${st}`);
      }
    });

    for (const targetStatus of seededStatuses) {
      cy.request({
        url: `${apiBase}/tasks`,
        qs: { messaging_account_id: memberChatId, server_id: serverId, status: targetStatus },
      }).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body).to.include(`Task-${targetStatus}`);
        for (const other of seededStatuses) {
          if (other !== targetStatus) {
            expect(res.body).not.to.include(`Task-${other}`);
          }
        }
      });
    }

    cy.request({
      url: `${apiBase}/tasks`,
      qs: { messaging_account_id: outsiderChatId, server_id: serverId },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.eq('You are not associated with any project. Please join a project first.');
    });
  });

  it('E2E: /api/summaries returns ordered SQL checkpoints (200) and enforces membership (403) / existence (404)', () => {
    cy.request({
      url: `${apiBase}/summaries`,
      qs: { messaging_account_id: memberChatId, server_id: serverId },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.have.length(2);
      expect(res.body[0].summary).to.eq('Checkpoint 1: Kickoff decisions');
      expect(res.body[1].summary).to.eq('Checkpoint 2: API integration complete');
    });

    cy.request({
      url: `${apiBase}/summaries`,
      qs: { messaging_account_id: outsiderChatId, server_id: serverId },
      failOnStatusCode: false,
    }).its('status').should('eq', 403);

    cy.request({
      url: `${apiBase}/summaries`,
      qs: { messaging_account_id: memberChatId, server_id: `missing_${suffix}` },
      failOnStatusCode: false,
    }).its('status').should('eq', 404);
  });
});
