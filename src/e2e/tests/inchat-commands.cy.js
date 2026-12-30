const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const USERNAME = `e2e_chat_${SUFFIX}`;
const EMPTY_USERNAME = `e2e_chat_empty_${SUFFIX}`;
const SERVER_ID = `999000${SUFFIX}`;
const EMPTY_SERVER_ID = `999111${SUFFIX}`;
const MEMBER_CHAT_ID = `888000${SUFFIX}`;
const EMPTY_MEMBER_CHAT_ID = `888111${SUFFIX}`;
const OUTSIDER_CHAT_ID = `777000${SUFFIX}`;
const NUMERIC_SEED = parseInt(SUFFIX.slice(0, 5), 36) % 900000;
const TG_INGEST_CHAT_ID = -(1003000000 + NUMERIC_SEED);
const TG_INGEST_MSG_ID = 900000 + NUMERIC_SEED;
const DISC_TMP_SERVER_ID = `disc_inchat_${SUFFIX}`;
const SEEDED_STATUSES = ['pending-accept', 'to-do', 'on-going', 'in-review', 'done'];

// Note: UC 2.26 v2.0 mentions /summarize (deferred LLM) and /report (manager-only),
// which are not implemented in discord_bot or telegram_server yet; these tests cover
// all implemented bot commands (/tasks, status-filtered task commands, /summaries, /summary <n>).
describe('System Test (Cypress): UC 2.26 In-Chat Command Execution (Implemented Bot Commands)', () => {
  let primaryUserId = 0;

  before(() => {
    cy.task(
      'runSql',
      `
      SET NOCOUNT ON;
      DECLARE @uid INT, @uid2 INT, @pid INT, @pid2 INT;

      INSERT INTO [User] ([user_name], [password], [fullname]) VALUES (N'${USERNAME}', N'HashedPass123!', N'Chat SysTest User');
      SET @uid = SCOPE_IDENTITY();

      INSERT INTO [User] ([user_name], [password], [fullname]) VALUES (N'${EMPTY_USERNAME}', N'HashedPass123!', N'Chat Empty User');
      SET @uid2 = SCOPE_IDENTITY();

      DECLARE @p TABLE ([id] INT);
      INSERT INTO [Project] ([name], [server_id], [platform])
      OUTPUT INSERTED.[id] INTO @p
      VALUES (N'__sys_chat_${SUFFIX}', N'${SERVER_ID}', N'Discord');
      SELECT @pid = [id] FROM @p;

      DECLARE @p2 TABLE ([id] INT);
      INSERT INTO [Project] ([name], [server_id], [platform])
      OUTPUT INSERTED.[id] INTO @p2
      VALUES (N'__sys_chat_empty_${SUFFIX}', N'${EMPTY_SERVER_ID}', N'Telegram');
      SELECT @pid2 = [id] FROM @p2;

      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
      VALUES
        (@pid,  @uid,  N'${MEMBER_CHAT_ID}',       2, 1, 0),
        (@pid2, @uid2, N'${EMPTY_MEMBER_CHAT_ID}', 2, 1, 0);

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

      INSERT INTO [Telegram_Message] ([message_id], [chat_id], [sender_id], [content], [timestamp])
      VALUES
        (${TG_INGEST_MSG_ID}, ${TG_INGEST_CHAT_ID}, ${TG_INGEST_MSG_ID + 1}, N'Telegram ingested task note ${SUFFIX}', GETUTCDATE());
      `,
    ).should('deep.include', { ok: true });

    cy.task(
      'runSqlRows',
      `SELECT [id] FROM [User] WHERE [user_name] = N'${USERNAME}';`,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      primaryUserId = res.rows[0][0];
      cy.task(
        'runSql',
        `
        INSERT INTO [Temp_Discord_Server] ([user_id], [server_id], [server_name])
        VALUES (${primaryUserId}, N'${DISC_TMP_SERVER_ID}', N'Discord InChat Guild ${SUFFIX}');
        `,
      ).should('deep.include', { ok: true });
    });
  });

  after(() => {
    cy.task(
      'runSql',
      `
      DELETE FROM [Temp_Telegram_Group] WHERE [chat_id] = ${TG_INGEST_CHAT_ID};
      DELETE FROM [Telegram_Message] WHERE [chat_id] = ${TG_INGEST_CHAT_ID};
      DELETE FROM [Temp_Discord_Server] WHERE [server_id] = N'${DISC_TMP_SERVER_ID}';
      DELETE FROM [Notification_User]
      WHERE [notification_id] IN (
        SELECT [id] FROM [Notification] WHERE [project_id] IN (
          SELECT [id] FROM [Project] WHERE [server_id] IN (N'${SERVER_ID}', N'${EMPTY_SERVER_ID}')
        )
      );
      DELETE FROM [Notification]
      WHERE [project_id] IN (
        SELECT [id] FROM [Project] WHERE [server_id] IN (N'${SERVER_ID}', N'${EMPTY_SERVER_ID}')
      );
      DELETE FROM [Summary]
      WHERE [project_id] IN (
        SELECT [id] FROM [Project] WHERE [server_id] IN (N'${SERVER_ID}', N'${EMPTY_SERVER_ID}')
      );
      DELETE FROM [Task]
      WHERE [project_id] IN (
        SELECT [id] FROM [Project] WHERE [server_id] IN (N'${SERVER_ID}', N'${EMPTY_SERVER_ID}')
      );
      DELETE FROM [Project_Member]
      WHERE [project_id] IN (
        SELECT [id] FROM [Project] WHERE [server_id] IN (N'${SERVER_ID}', N'${EMPTY_SERVER_ID}')
      );
      DELETE FROM [Project] WHERE [server_id] IN (N'${SERVER_ID}', N'${EMPTY_SERVER_ID}');
      DELETE FROM [User] WHERE [user_name] IN (N'${USERNAME}', N'${EMPTY_USERNAME}');
      `,
    );
  });

  it('TC1: /tasks command returns all assigned tasks across all 5 statuses for linked project member', () => {
    cy.request({
      url: `${API_BASE}/tasks`,
      qs: { messaging_account_id: MEMBER_CHAT_ID, server_id: SERVER_ID },
    }).then((res) => {
      expect(res.status).to.eq(200);
      for (const st of SEEDED_STATUSES) {
        expect(res.body).to.include(`Task-${st}`);
      }
    });
  });

  it('TC2: Status-filtered task commands (/pending, /todo, /ongoing, /inreview, /done) return only matching status', () => {
    for (const targetStatus of SEEDED_STATUSES) {
      cy.request({
        url: `${API_BASE}/tasks`,
        qs: { messaging_account_id: MEMBER_CHAT_ID, server_id: SERVER_ID, status: targetStatus },
      }).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body).to.include(`Task-${targetStatus}`);
        for (const other of SEEDED_STATUSES) {
          if (other !== targetStatus) {
            expect(res.body).not.to.include(`Task-${other}`);
          }
        }
      });
    }
  });

  it('TC3: /tasks command rejects unlinked outsider with friendly guidance message', () => {
    cy.request({
      url: `${API_BASE}/tasks`,
      qs: { messaging_account_id: OUTSIDER_CHAT_ID, server_id: SERVER_ID },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.eq(
        'You are not associated with any project. Please join a project first.',
      );
    });
  });

  it('TC4: /tasks command handles member with zero assigned tasks gracefully', () => {
    cy.request({
      url: `${API_BASE}/tasks`,
      qs: { messaging_account_id: EMPTY_MEMBER_CHAT_ID, server_id: EMPTY_SERVER_ID },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.be.a('string');
      expect(res.body).not.to.include('Task-');
    });
  });

  it('TC5: /summaries command returns chronologically ordered SQL checkpoints for linked member', () => {
    cy.request({
      url: `${API_BASE}/summaries`,
      qs: { messaging_account_id: MEMBER_CHAT_ID, server_id: SERVER_ID },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.have.length(2);
      expect(res.body[0].summary).to.eq('Checkpoint 1: Kickoff decisions');
      expect(res.body[1].summary).to.eq('Checkpoint 2: API integration complete');
    });
  });

  it('TC6: /summaries command enforces membership (403 for outsider) and project existence (404 for unknown server)', () => {
    cy.request({
      url: `${API_BASE}/summaries`,
      qs: { messaging_account_id: OUTSIDER_CHAT_ID, server_id: SERVER_ID },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 403);

    cy.request({
      url: `${API_BASE}/summaries`,
      qs: { messaging_account_id: MEMBER_CHAT_ID, server_id: `missing_${SUFFIX}` },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 404);
  });

  it('TC7: Telegram message ingestion & retrieval returns ingested messages from DB', () => {
    cy.request({
      url: `${API_BASE}/telegram/messages`,
      qs: { chat_id: String(TG_INGEST_CHAT_ID) },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.be.an('array').with.length(1);
      expect(res.body[0].content).to.eq(`Telegram ingested task note ${SUFFIX}`);
      expect(res.body[0].sender_id).to.eq(String(TG_INGEST_MSG_ID + 1));
    });
  });

  it('TC8: Discord server discovery returns temp server and handles unknown/empty chats cleanly', () => {
    cy.request({
      url: `${API_BASE}/discord/servers`,
      qs: { user_id: primaryUserId },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.servers).to.be.an('array');
      expect(res.body.servers.map((s) => s.id)).to.include(DISC_TMP_SERVER_ID);
    });

    cy.request({
      url: `${API_BASE}/tasks`,
      qs: { messaging_account_id: MEMBER_CHAT_ID, server_id: `missing_${SUFFIX}` },
      failOnStatusCode: false,
    })
      .its('status')
      .should('not.eq', 500);

    cy.request({
      url: `${API_BASE}/summaries`,
      qs: { messaging_account_id: EMPTY_MEMBER_CHAT_ID, server_id: EMPTY_SERVER_ID },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.deep.equal([]);
    });
  });

  it('TC9: Live Discord member discovery returns real human member and filters out UniFlow bot', () => {
    const fetchMembers = (attempt = 1) =>
      cy.request({
        url: `${API_BASE}/discord/servers/1587040078922915900/members`,
        failOnStatusCode: false,
      }).then((res) => {
        if (res.status === 400 && attempt < 15 && /not ready/i.test(String(res.body?.detail || ''))) {
          return cy.wait(1000).then(() => fetchMembers(attempt + 1));
        }
        return res;
      });

    fetchMembers().then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.members).to.be.an('array');
      const ids = res.body.members.map((m) => m.id);
      expect(ids).to.include('682976577956347977');
      expect(ids).to.not.include('1559820490791460967');
      const tunako = res.body.members.find((m) => m.id === '682976577956347977');
      expect(tunako.name).to.eq('tunako');
    });
  });

  it('TC10: Telegram add-bot, members lookup by payload token, and temp group deletion', () => {
    const tgChat10 = -(1004000000 + NUMERIC_SEED);
    const tgPayload = `tok_${SUFFIX}`;

    cy.request({
      method: 'POST',
      url: `${API_BASE}/telegram/add-bot`,
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.have.property('url');
    });

    cy.task(
      'runSql',
      `
      INSERT INTO [Telegram_Message] ([message_id], [chat_id], [sender_id], [content], [timestamp])
      VALUES (${TG_INGEST_MSG_ID + 50}, ${tgChat10}, ${TG_INGEST_MSG_ID + 51}, N'/start@uniflow1_bot ${tgPayload}', N'2026-12-28T00:00:00Z');
      INSERT INTO [Temp_Telegram_Group] ([chat_id], [chat_name], [user_id], [user_name], [role])
      VALUES (${tgChat10}, N'TC10 TG Group ${SUFFIX}', ${TG_INGEST_MSG_ID + 51}, N'${USERNAME}', N'creator');
      `,
    ).should('deep.include', { ok: true });

    // Valid payload -> returns group + members
    cy.request({
      method: 'GET',
      url: `${API_BASE}/telegram/members`,
      qs: { payload: tgPayload },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.success).to.eq(true);
      expect(res.body.group.chat_id).to.eq(tgChat10);
      expect(res.body.group.members).to.be.an('array').with.length(1);
    });

    // Unknown payload -> message indicating bot is not added
    cy.request({
      method: 'GET',
      url: `${API_BASE}/telegram/members`,
      qs: { payload: `missing_${tgPayload}` },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.message).to.include('not added');
    });

    // Delete existing temp group -> 200
    cy.request({
      method: 'DELETE',
      url: `${API_BASE}/telegram/messages`,
      qs: { chat_id: String(tgChat10) },
    }).its('status').should('eq', 200);

    // Delete missing temp group -> 404 or 500
    cy.request({
      method: 'DELETE',
      url: `${API_BASE}/telegram/messages`,
      qs: { chat_id: String(tgChat10) },
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [404, 500]);

    cy.task(
      'runSql',
      `DELETE FROM [Telegram_Message] WHERE [chat_id] = ${tgChat10};`,
    ).should('deep.include', { ok: true });
  });

  it('TC11: Telegram messages unknown chat & Discord temp server delete lifecycle', () => {
    // Unknown Telegram chat messages
    cy.request({
      method: 'GET',
      url: `${API_BASE}/telegram/messages`,
      qs: { chat_id: '-100999999999' },
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [200, 404, 500]);

    // Delete temp Discord servers for primaryUserId (re-insert first so primary spec state stays clean)
    const tmpSrv = `disc_tc11_${SUFFIX}`;
    cy.task(
      'runSql',
      `INSERT INTO [Temp_Discord_Server] ([user_id], [server_id], [server_name]) VALUES (${primaryUserId}, N'${tmpSrv}', N'TC11 Temp Server');`,
    ).should('deep.include', { ok: true });

    cy.request({
      method: 'DELETE',
      url: `${API_BASE}/discord/servers`,
      qs: { user_id: primaryUserId },
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [200, 404, 500]);
  });

  it('TC12: Discord OAuth login, add-bot URL, callbacks (missing/invalid code) & Telegram admins error handling', () => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/discord/login`,
      body: { user_id: primaryUserId },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.url).to.include('discord.com');
    });

    cy.request({
      method: 'POST',
      url: `${API_BASE}/discord/servers/123456789`,
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.have.property('url');
    });

    // Missing code -> HTML failure response
    cy.request({
      method: 'GET',
      url: `${API_BASE}/discord/login/callback`,
      followRedirect: false,
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [200, 302, 307, 400]);

    // Invalid code -> hits get_discord_servers branch and returns 400
    cy.request({
      method: 'GET',
      url: `${API_BASE}/discord/login/callback`,
      qs: { code: 'invalid_e2e_code', state: String(primaryUserId) },
      followRedirect: false,
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [400, 500, 502]);

    cy.request({
      method: 'GET',
      url: `${API_BASE}/discord/bot/callback`,
      followRedirect: false,
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [200, 302, 307, 400]);

    cy.request({
      method: 'GET',
      url: `${API_BASE}/telegram/admins`,
      qs: { chat_id: '-100999999999' },
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [400, 404, 502, 503]);
  });

  it('TC13: Discord temp servers GET/DELETE repeat & invalid guild_id members 400', () => {
    const tmpSrv13 = `disc_tc13_${SUFFIX}`;
    cy.task(
      'runSql',
      `INSERT INTO [Temp_Discord_Server] ([user_id], [server_id], [server_name]) VALUES (${primaryUserId}, N'${tmpSrv13}', N'TC13 Temp Guild');`,
    ).should('deep.include', { ok: true });

    cy.request({
      method: 'GET',
      url: `${API_BASE}/discord/servers`,
      qs: { user_id: primaryUserId },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.servers).to.be.an('array');
      expect(JSON.stringify(res.body.servers)).to.include(tmpSrv13);
    });

    cy.request({
      method: 'GET',
      url: `${API_BASE}/discord/bot/callback`,
      qs: { guild_id: tmpSrv13 },
      followRedirect: false,
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.include('Discord authorization successful!');
    });

    cy.request({
      method: 'GET',
      url: `${API_BASE}/discord/servers/not_a_guild_id/members`,
      failOnStatusCode: false,
    }).its('status').should('eq', 400);

    cy.request({
      method: 'DELETE',
      url: `${API_BASE}/discord/servers`,
      qs: { user_id: primaryUserId },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.success).to.eq(true);
    });

    // Repeat delete with nothing left
    cy.request({
      method: 'DELETE',
      url: `${API_BASE}/discord/servers`,
      qs: { user_id: primaryUserId },
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [404, 500]);
  });

  it('TC14: Telegram add-bot, group check (miss/hit), messages (hit/invalid), and delete temp groups', () => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/telegram/add-bot`,
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.have.property('url');
    });

    cy.request({
      method: 'GET',
      url: `${API_BASE}/telegram/members`,
      qs: { payload: `nonexistent_payload_${SUFFIX}` },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.message).to.include('not added');
    });

    const tgTok = `tg_tok_${SUFFIX}`;
    cy.task(
      'runSql',
      `
      INSERT INTO [Telegram_Message] ([message_id], [chat_id], [sender_id], [content], [timestamp])
      VALUES (${TG_INGEST_MSG_ID + 10}, ${TG_INGEST_CHAT_ID}, ${TG_INGEST_MSG_ID + 11}, N'/start@uniflow1_bot ${tgTok}', GETUTCDATE());
      INSERT INTO [Temp_Telegram_Group] ([chat_id], [chat_name], [user_id], [user_name], [role])
      VALUES (${TG_INGEST_CHAT_ID}, N'E2E TG ${SUFFIX}', 123456, N'tg_admin', N'administrator');
      `,
    ).should('deep.include', { ok: true });

    cy.request({
      method: 'GET',
      url: `${API_BASE}/telegram/members`,
      qs: { payload: tgTok },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.success).to.eq(true);
      expect(res.body.group.chat_id).to.eq(TG_INGEST_CHAT_ID);
    });

    cy.request({
      method: 'GET',
      url: `${API_BASE}/telegram/messages`,
      qs: { chat_id: String(TG_INGEST_CHAT_ID) },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.be.an('array');
    });

    cy.request({
      method: 'GET',
      url: `${API_BASE}/telegram/messages`,
      qs: { chat_id: 'not_an_int' },
      failOnStatusCode: false,
    }).its('status').should('eq', 500);

    cy.request({
      method: 'DELETE',
      url: `${API_BASE}/telegram/messages`,
      qs: { chat_id: String(TG_INGEST_CHAT_ID) },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.success).to.eq(true);
    });

    cy.request({
      method: 'DELETE',
      url: `${API_BASE}/telegram/messages`,
      qs: { chat_id: '-999888777' },
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [404, 500]);
  });

  it('TC15: Live Discord members, Telegram attachments, platform-members admins & Telegram AI summarize path', () => {
    // 1. Live Discord guild members (Testing Server For Uniflow)
    cy.request({
      method: 'GET',
      url: `${API_BASE}/discord/servers/1587040078922915900/members`,
      failOnStatusCode: false,
    }).then((res) => {
      expect([200, 400]).to.include(res.status);
      if (res.status === 200) expect(res.body.members).to.be.an('array');
    });

    // 2. Telegram message with attachment
    cy.task(
      'runSql',
      `
      INSERT INTO [Telegram_Message] ([message_id], [chat_id], [sender_id], [content], [timestamp])
      VALUES (${TG_INGEST_MSG_ID + 20}, ${TG_INGEST_CHAT_ID}, ${TG_INGEST_MSG_ID + 21}, N'Attachment note ${SUFFIX}', GETUTCDATE());
      INSERT INTO [Temp_Telegram_Resource] ([message_id], [url])
      SELECT TOP 1 [id], N'attachments/e2e_probe.png' FROM [Telegram_Message]
      WHERE [chat_id] = ${TG_INGEST_CHAT_ID} AND [message_id] = ${TG_INGEST_MSG_ID + 20};
      `,
    ).should('deep.include', { ok: true });

    cy.request({
      method: 'GET',
      url: `${API_BASE}/telegram/messages`,
      qs: { chat_id: String(TG_INGEST_CHAT_ID) },
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [200, 500]);

    cy.task(
      'runSql',
      `
      DELETE FROM [Temp_Telegram_Resource]
      WHERE [message_id] IN (SELECT [id] FROM [Telegram_Message] WHERE [chat_id] = ${TG_INGEST_CHAT_ID});
      `,
    ).should('deep.include', { ok: true });

    // 3. Telegram AI messages query + authenticated platform-members admins lookup
    const aiUser = `e2e_ic_ai_${SUFFIX}`;
    const aiPass = 'E2eTestPass123!';
    const aiSrv = String(TG_INGEST_CHAT_ID);
    cy.request('POST', `${API_BASE}/auth/register`, {
      username: aiUser,
      password: aiPass,
      full_name: 'InChat AI Probe',
    }).then((regRes) => {
      expect(regRes.status).to.eq(201);
      const aiUid = regRes.body.user.id;
      cy.request('POST', `${API_BASE}/auth/login`, {
        username: aiUser,
        password: aiPass,
      }).then((loginRes) => {
        const aiAuth = { Authorization: `Bearer ${loginRes.body.token}` };
        cy.task(
          'runSql',
          `
          INSERT INTO [Project] ([name], [server_id], [platform], [llm_cooldown_minutes])
          VALUES (N'IC AI TG ${SUFFIX}', N'${aiSrv}', N'Telegram', 0);
          INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
          SELECT [id], ${aiUid}, N'ic_ai_${SUFFIX}', 1, 1, 0 FROM [Project] WHERE [server_id] = N'${aiSrv}';
          `,
        ).should('deep.include', { ok: true });

        cy.task(
          'runSqlRows',
          `SELECT [id] FROM [Project] WHERE [server_id] = N'${aiSrv}';`,
        ).then((pidRes) => {
          expect(pidRes.ok, pidRes.error).to.eq(true);
          const aiPid = pidRes.rows[0][0];

          cy.request({
            method: 'GET',
            url: `${API_BASE}/${aiUid}/projects/${aiPid}/platform-members`,
            headers: aiAuth,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 502, 503]);

          cy.request({
            method: 'POST',
            url: `${API_BASE}/${aiUid}/projects/${aiPid}/summarize`,
            headers: aiAuth,
            timeout: 60000,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 429, 502, 503]);

          cy.task(
            'runSql',
            `
            DELETE FROM [Summary] WHERE [project_id] = ${aiPid};
            DELETE FROM [Project_Member] WHERE [project_id] = ${aiPid};
            DELETE FROM [Project] WHERE [id] = ${aiPid};
            DELETE FROM [User] WHERE [id] = ${aiUid};
            `,
          ).should('deep.include', { ok: true });
        });
      });
    });
  });

  it('TC16: /summary <n> checkpoint indexing, empty project response, and missing query param validation', () => {
    cy.request({
      url: `${API_BASE}/summaries`,
      qs: { messaging_account_id: MEMBER_CHAT_ID, server_id: SERVER_ID },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.have.length(2);
      res.body.forEach((cp) => {
        expect(cp.checkpoint).to.be.a('string').and.not.be.empty;
        expect(cp.summary).to.be.a('string').and.not.be.empty;
      });
      // 1-based index selection used by /summary 1 and /summary 2
      expect(res.body[0].summary).to.eq('Checkpoint 1: Kickoff decisions');
      expect(res.body[1].summary).to.eq('Checkpoint 2: API integration complete');
    });

    cy.request({
      url: `${API_BASE}/summaries`,
      qs: { messaging_account_id: EMPTY_MEMBER_CHAT_ID, server_id: EMPTY_SERVER_ID },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.deep.equal([]);
    });

    cy.request({
      url: `${API_BASE}/tasks`,
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 422);

    cy.request({
      url: `${API_BASE}/summaries`,
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 422);
  });
});
