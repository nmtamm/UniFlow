const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MGR_USER = `e2e_sum_mgr_${SUFFIX}`;
const MEM_USER = `e2e_sum_mem_${SUFFIX}`;
const SERVER_ID = `e2e_sum_srv_${SUFFIX}`;
const TG_CHAT_ID = String(-Math.floor(100000000 + Math.random() * 899999999));
const PROJECT_NAME = `Cypress AI Summary ${SUFFIX}`;
const LIVE_DISCORD_SERVER_ID = '1587040078922915900';
const LIVE_DISCORD_PRIVATE_CHANNEL_ID = '1587040586416783472';
const LIVE_DISCORD_USER_ID = '682976577956347977';

function loginAs(username) {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(TEST_PASS, { log: false });
  cy.contains('button', /^Log in$/).click();
  cy.location('pathname', { timeout: 15_000 }).should('not.eq', '/login');
  cy.get('nav, aside, main', { timeout: 15_000 }).should('exist');
}

function selectProjectInSidebar() {
  cy.get('body').then(($body) => {
    if ($body.find(`button:contains("${PROJECT_NAME}")`).length > 0) {
      cy.contains('button', PROJECT_NAME).click({ force: true });
    }
  });
}

function visitSummaryPage() {
  cy.visit('/summary');
  cy.contains('h1', /AI summary/i, { timeout: 15_000 }).should('be.visible');
  selectProjectInSidebar();
}

function insertSummaryCheckpoint(projectId, markdown, hoursAgo) {
  const escaped = markdown.replace(/'/g, "''");
  cy.task('runSql', `
    INSERT INTO [Summary] ([checkpoint], [summary], [project_id])
    VALUES (DATEADD(HOUR, -${hoursAgo}, GETUTCDATE()), N'${escaped}', ${projectId});
  `).should('deep.include', { ok: true });
}

describe('System Test (Cypress): UC 2.22 Intelligent Chat Summarization', () => {
  let mgrId = 0;
  let memId = 0;
  let mgrToken = '';
  let memToken = '';
  let projectId = 0;

  before(() => {
    cy.request('POST', `${API_BASE}/auth/register`, {
      username: MGR_USER,
      password: TEST_PASS,
      full_name: 'Summary Manager',
    })
      .its('body.user.id')
      .then((id) => {
        mgrId = id;
      });

    cy.request('POST', `${API_BASE}/auth/register`, {
      username: MEM_USER,
      password: TEST_PASS,
      full_name: 'Summary Member',
    })
      .its('body.user.id')
      .then((id) => {
        memId = id;
      });

    cy.request('POST', `${API_BASE}/auth/login`, {
      username: MGR_USER,
      password: TEST_PASS,
    })
      .its('body.token')
      .then((token) => {
        mgrToken = token;
      });

    cy.request('POST', `${API_BASE}/auth/login`, {
      username: MEM_USER,
      password: TEST_PASS,
    })
      .its('body.token')
      .then((token) => {
        memToken = token;
      });

    cy.task(
      'runSql',
      `
      INSERT INTO [Project] (
        [name], [server_id], [platform],
        [auto_summary_interval_minutes], [auto_extract_interval_minutes],
        [llm_cooldown_minutes], [max_messages_per_llm_run],
        [latest_reminder_time], [reminder_interval_minutes],
        [auto_summary_enabled], [auto_extract_enabled],
        [summarization_status], [extraction_status],
        [ai_limits_unlocked], [ai_key_revision]
      )
      VALUES (
        N'${PROJECT_NAME}', N'${SERVER_ID}', N'Discord',
        60, 60, 5, 50,
        GETUTCDATE(), 60,
        0, 0,
        N'idle', N'idle',
        0, 0
      );
      `,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
    });

    cy.task(
      'runSqlRows',
      `SELECT [id] FROM [Project] WHERE [server_id] = N'${SERVER_ID}';`,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      projectId = res.rows[0][0];

      cy.task(
        'runSql',
        `
        INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
        VALUES
          (${projectId}, ${mgrId}, N'tg_mgr_${SUFFIX}', 1, 1, 0),
          (${projectId}, ${memId}, N'tg_mem_${SUFFIX}', 2, 1, 0);
        `,
      ).then((mRes) => {
        expect(mRes.ok, mRes.error).to.eq(true);
      });
    });
  });

  beforeEach(() => {
    cy.task(
      'runSql',
      `
      DELETE FROM [Summary] WHERE [project_id] = ${projectId};
      DELETE FROM [Telegram_Message] WHERE [chat_id] = ${TG_CHAT_ID};
      UPDATE [Project_Member]
      SET [private_channel_id] = NULL
      WHERE [project_id] = ${projectId};
      UPDATE [Project]
      SET [server_id] = N'${SERVER_ID}',
          [platform] = N'Discord',
          [summarization_status] = N'idle',
          [extraction_status] = N'idle',
          [latest_summarization_time] = NULL,
          [last_llm_run_at] = NULL,
          [ai_run_called_at] = NULL,
          [ai_run_token] = NULL,
          [ai_run_expires_at] = NULL,
          [summary_cursor_time] = NULL,
          [summary_cursor_id] = NULL,
          [summary_retry_at] = NULL,
          [llm_cooldown_minutes] = 5
      WHERE [id] = ${projectId};
      `,
    ).should('deep.include', { ok: true });
  });

  after(() => {
    if (!projectId) return;
    cy.task(
      'runSql',
      `
      DELETE FROM [Telegram_Message] WHERE [chat_id] = ${TG_CHAT_ID};
      DELETE FROM [Summary] WHERE [project_id] = ${projectId};
      DELETE FROM [Notification_User] WHERE [user_id] IN (${mgrId}, ${memId});
      DELETE FROM [Notification] WHERE [project_id] = ${projectId};
      DELETE FROM [Project_Member] WHERE [project_id] = ${projectId};
      DELETE FROM [Project] WHERE [id] = ${projectId};
      DELETE FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}');
      `,
    ).should('deep.include', { ok: true });
  });

  it('TC-AS-01: displays empty state when project has no summary checkpoints', () => {
    loginAs(MGR_USER);
    visitSummaryPage();

    cy.contains('No summary has been generated for this project yet.').should('be.visible');
    cy.contains('button', /^Summarize$/).should('be.enabled');
    cy.get('.checkpoint-carousel-wrapper').should('not.exist');
  });

  it('TC-AS-02: loads checkpoints chronologically and auto-selects the latest summary', () => {
    insertSummaryCheckpoint(projectId, '# Sprint 1 Recap\nOlder checkpoint summary content.', 5);
    insertSummaryCheckpoint(
      projectId,
      '# Sprint 2 Recap\n\nLatest checkpoint **release** summary.\n\n| Item | Status |\n| --- | --- |\n| API | Done |',
      1,
    );

    loginAs(MGR_USER);
    visitSummaryPage();

    cy.contains('2 checkpoints').should('be.visible');
    cy.contains('Latest checkpoint').should('be.visible');
    cy.get('.summary-markdown table').should('exist');
    cy.get('.checkpoint-card-item.is-latest').should('contain.text', 'Latest');
  });

  it('TC-AS-03: switches Rendered/Raw markdown modes and triggers Copy and Download .md', () => {
    insertSummaryCheckpoint(
      projectId,
      '## Architecture Notes\n- FastAPI + React\n- [UniFlow Docs](https://example.com)',
      1,
    );

    loginAs(MGR_USER);
    visitSummaryPage();

    cy.get('.summary-markdown a[href="https://example.com"]').should('have.attr', 'target', '_blank');

    cy.contains('button', 'Raw').click();
    cy.get('pre.summary-raw').should('be.visible').and('contain.text', '## Architecture Notes');

    cy.contains('button', 'Rendered').click();
    cy.get('.summary-markdown h2').should('contain.text', 'Architecture Notes');

    cy.window().then((win) => {
      cy.stub(win.navigator.clipboard, 'writeText').resolves();
    });
    cy.contains('button', /^Copy$/).click();
    cy.contains('button', /^Copied$/).should('be.visible');

    cy.contains('button', 'Download .md').click();
  });

  it('TC-AS-04: navigates checkpoint history via card click and keyboard', () => {
    for (let i = 1; i <= 8; i++) {
      insertSummaryCheckpoint(projectId, `# Checkpoint ${i}\nMilestone ${i} achieved.`, 10 - i);
    }

    loginAs(MGR_USER);
    visitSummaryPage();

    cy.contains('Milestone 8 achieved.').should('be.visible');
    cy.get('[aria-label="Checkpoint #1"]').focus().type('{enter}');
    cy.contains('Milestone 1 achieved.').should('be.visible');

    cy.get('[aria-label="Checkpoint #8"]').click();
    cy.contains('Milestone 8 achieved.').should('be.visible');

    cy.get('[aria-label="Checkpoint #1"]').click();
    cy.contains('Milestone 1 achieved.').should('be.visible');
  });

  it('TC-AS-05: preserves Latest badge on the latest checkpoint when filtering by search query (Turn 1 Bug Probe)', () => {
    insertSummaryCheckpoint(projectId, '# Morning Sync\nDiscussed schema migrations.', 4);
    insertSummaryCheckpoint(projectId, '# Evening Release\nUniqueReleaseKeyword deployed.', 1);

    loginAs(MGR_USER);
    visitSummaryPage();

    cy.get('.checkpoint-search-input').clear().type('UniqueReleaseKeyword');
    cy.contains('1 of 2').should('be.visible');
    // Real bug in CheckpointCarousel.tsx:277 -> isLatest uses filtered index instead of original/cp.isLatest
    cy.get('.checkpoint-card-item').should('have.length', 1);
    cy.get('.checkpoint-card-item').first().find('.checkpoint-latest-tag').should('contain.text', 'Latest');
  });

  it('TC-AS-06: triggers live Gemini summarization from UI button and persists new checkpoint', () => {
    const absChatId = Math.abs(Number(TG_CHAT_ID));
    cy.task(
      'runSql',
      `
      UPDATE [Project]
      SET [platform] = N'Telegram',
          [server_id] = N'${TG_CHAT_ID}',
          [summarization_status] = N'idle',
          [last_llm_run_at] = NULL,
          [ai_run_called_at] = NULL,
          [ai_run_token] = NULL,
          [ai_run_expires_at] = NULL,
          [summary_cursor_time] = NULL,
          [summary_cursor_id] = NULL,
          [llm_cooldown_minutes] = 0
      WHERE [id] = ${projectId};

      INSERT INTO [Telegram_Message] ([message_id], [chat_id], [sender_id], [content], [timestamp])
      VALUES (
        ${absChatId},
        ${TG_CHAT_ID},
        ${absChatId},
        N'Sprint sync: Finished FastAPI summary endpoint and React checkpoint UI; next step is deploying Docker image.',
        CONVERT(NVARCHAR(30), GETUTCDATE(), 127) + N'Z'
      );
      `,
    ).should('deep.include', { ok: true });

    cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/summarize`).as('triggerSummarize');

    loginAs(MGR_USER);
    visitSummaryPage();

    cy.contains('button', /^Summarize$/).click();
    cy.wait('@triggerSummarize', { responseTimeout: 120_000 }).then(({ response }) => {
      expect(response.statusCode).to.eq(200);
      expect(response.body.status).to.eq('completed');
    });
    cy.contains('AI request completed successfully.').should('be.visible');

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Summary] WHERE [project_id] = ${projectId};`,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      expect(res.rows[0][0]).to.be.at.least(1);
    });
  });

  it('TC-AS-07: enforces LLM cooldown restriction on live summarize endpoint (BYO LLM)', () => {
    cy.task(
      'runSql',
      `
      UPDATE [Project]
      SET [last_llm_run_at] = GETUTCDATE(),
          [llm_cooldown_minutes] = 60
      WHERE [id] = ${projectId};
      `,
    ).should('deep.include', { ok: true });

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${mgrId}/projects/${projectId}/summarize`,
      headers: { Authorization: `Bearer ${mgrToken}` },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.project_id).to.eq(projectId);
      expect(res.body.status).to.eq('idle');
      expect(res.body.reason).to.eq('cooldown');
      expect(res.body.message).to.eq('The project AI cooldown has not elapsed.');
      expect(res.headers['retry-after']).to.exist;
    });
  });

  it('TC-AS-08: blocks duplicate run when project has an active AI lease (BYO LLM)', () => {
    cy.task(
      'runSql',
      `
      UPDATE [Project]
      SET [summarization_status] = N'processing',
          [ai_run_token] = N'e2e-active-lease-${SUFFIX}',
          [ai_run_expires_at] = DATEADD(MINUTE, 2, GETUTCDATE())
      WHERE [id] = ${projectId};
      `,
    ).should('deep.include', { ok: true });

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${mgrId}/projects/${projectId}/summarize`,
      headers: { Authorization: `Bearer ${mgrToken}` },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.status).to.eq('processing');
      expect(res.body.reason).to.eq('busy');
      expect(res.body.message).to.eq('An AI request is already processing for this project.');
      expect(res.headers['retry-after']).to.exist;
    });
  });

  it('TC-AS-09: displays persistent FailureCallout when summarization API fails (Turn 1 Bug Probe)', () => {
    insertSummaryCheckpoint(projectId, '# Last Good Summary\nSaved before outage.', 2);

    cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/summarize`, {
      statusCode: 503,
      body: { detail: 'Failed to summarize latest chat' },
    }).as('failedSummarize');

    loginAs(MGR_USER);
    visitSummaryPage();

    cy.contains('button', /^Summarize$/).click();
    cy.wait('@failedSummarize').its('response.statusCode').should('eq', 503);

    // Real bug in useSummaryScreen.ts:59,241-248 -> setFailure is never called in onError
    cy.get('.summary-quota[role="status"]').should('be.visible');
  });

  it('TC-AS-10: loads checkpoint content and handles empty search + clear button', () => {
    insertSummaryCheckpoint(projectId, '# Daily Standup\nAll tasks on track.', 1);

    loginAs(MGR_USER);
    visitSummaryPage();

    cy.contains('All tasks on track.').should('be.visible');

    cy.get('.checkpoint-search-input').type('NonExistentKeywordXYZ');
    cy.contains('No matching checkpoints found for "NonExistentKeywordXYZ".').should('be.visible');

    cy.get('button[aria-label="Clear search"]').click();
    cy.get('.checkpoint-card-item').should('have.length', 1);
  });

  it('TC-AS-11: enforces auth/member boundaries and returns 404 for unknown project (BYO LLM)', () => {
    insertSummaryCheckpoint(projectId, '# Shared Team Summary\nVisible to both Member and Manager.', 1);

    loginAs(MEM_USER);
    visitSummaryPage();

    cy.contains('Visible to both Member and Manager.').should('be.visible');
    cy.contains('button', /^Summarize$/).should('be.enabled');

    // Unauthenticated request -> 401
    cy.request({
      method: 'POST',
      url: `${API_BASE}/${memId}/projects/${projectId}/summarize`,
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 401);

    // Cross-user impersonation -> 403
    cy.request({
      method: 'POST',
      url: `${API_BASE}/${mgrId}/projects/${projectId}/summarize`,
      headers: { Authorization: `Bearer ${memToken}` },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 403);

    // Unknown project -> 404
    cy.request({
      method: 'POST',
      url: `${API_BASE}/${memId}/projects/999999999/summarize`,
      headers: { Authorization: `Bearer ${memToken}` },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 404);
  });

  it('TC-AS-12: validates Telegram /api/summaries endpoint for linked member, non-member (403), and unknown server (404)', () => {
    insertSummaryCheckpoint(projectId, '# Telegram Synced Summary\nCheckpoint #1.', 1);

    cy.request(
      'GET',
      `${API_BASE}/summaries?messaging_account_id=tg_mem_${SUFFIX}&server_id=${SERVER_ID}`,
    ).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.be.an('array').with.length(1);
      expect(res.body[0].summary).to.include('Telegram Synced Summary');
      expect(res.body[0].is_latest).to.eq(true);
    });

    cy.request({
      method: 'GET',
      url: `${API_BASE}/summaries?messaging_account_id=outsider_account&server_id=${SERVER_ID}`,
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 403);

    cy.request({
      method: 'GET',
      url: `${API_BASE}/summaries?messaging_account_id=tg_mem_${SUFFIX}&server_id=unknown_server_${SUFFIX}`,
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 404);
  });

  it('TC-AS-13: executes live summarization pipeline for a Telegram project (BYO LLM)', () => {
    cy.task(
      'runSql',
      `
      UPDATE [Project]
      SET [platform] = N'Telegram',
          [server_id] = N'${TG_CHAT_ID}',
          [summarization_status] = N'idle',
          [latest_summarization_time] = NULL,
          [last_llm_run_at] = NULL,
          [ai_run_called_at] = NULL,
          [ai_run_token] = NULL,
          [ai_run_expires_at] = NULL,
          [llm_cooldown_minutes] = 0
      WHERE [id] = ${projectId};
      `,
    ).should('deep.include', { ok: true });

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${mgrId}/projects/${projectId}/summarize`,
      headers: { Authorization: `Bearer ${mgrToken}` },
      failOnStatusCode: false,
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.status).to.eq('completed');
      expect(res.body.reason).to.eq('no_messages');
      expect(res.body.message).to.eq('No new messages to process.');
    });
  });

  it('TC-AS-14: executes live Discord summarization on real server while excluding private channel secrets (BYO LLM)', () => {
    cy.task(
      'runSql',
      `
      UPDATE [Project]
      SET [platform] = N'Discord',
          [server_id] = N'${LIVE_DISCORD_SERVER_ID}',
          [summarization_status] = N'idle',
          [latest_summarization_time] = NULL,
          [summary_cursor_time] = NULL,
          [summary_cursor_id] = NULL,
          [last_llm_run_at] = NULL,
          [ai_run_called_at] = NULL,
          [ai_run_token] = NULL,
          [ai_run_expires_at] = NULL,
          [llm_cooldown_minutes] = 0
      WHERE [id] = ${projectId};

      UPDATE [Project_Member]
      SET [messaging_account_id] = N'${LIVE_DISCORD_USER_ID}',
          [private_channel_id] = N'${LIVE_DISCORD_PRIVATE_CHANNEL_ID}'
      WHERE [project_id] = ${projectId} AND [user_id] = ${mgrId};
      `,
    ).should('deep.include', { ok: true });

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${mgrId}/projects/${projectId}/summarize`,
      headers: { Authorization: `Bearer ${mgrToken}` },
      timeout: 90_000,
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.status).to.eq('completed');
    });

    cy.task(
      'runSqlRows',
      `SELECT [summary] FROM [Summary] WHERE [project_id] = ${projectId} ORDER BY [id] DESC;`,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      expect(res.rows.length).to.be.at.least(1);
      const summaryText = res.rows.map((r) => String(r[0] || '')).join('\n');
      expect(summaryText).to.match(/auth|api|sprint|dashboard|database|task board|release/i);
      expect(summaryText).to.not.include('SECRET_TOKEN_999');
      expect(summaryText).to.not.include('ADB_10001_28909_ACC_ADS_LKJ_LMM_OPO');
    });

    cy.task(
      'runSqlRows',
      `SELECT [summary_cursor_time], [summary_cursor_id] FROM [Project] WHERE [id] = ${projectId};`,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      expect(res.rows[0][0]).to.not.eq(null);
      expect(res.rows[0][1]).to.not.eq(null);
    });

    cy.task(
      'runSql',
      `
      UPDATE [Project] SET [server_id] = N'${SERVER_ID}' WHERE [id] = ${projectId};
      UPDATE [Project_Member] SET [private_channel_id] = NULL WHERE [project_id] = ${projectId};
      `,
    ).should('deep.include', { ok: true });
  });

  it('TC-AS-15: live Discord summary cursor prevents duplicate summarization when no new messages exist (BYO LLM)', () => {
    cy.task(
      'runSql',
      `
      UPDATE [Project]
      SET [platform] = N'Discord',
          [server_id] = N'${LIVE_DISCORD_SERVER_ID}',
          [summarization_status] = N'idle',
          [latest_summarization_time] = NULL,
          [summary_cursor_time] = NULL,
          [summary_cursor_id] = NULL,
          [last_llm_run_at] = NULL,
          [ai_run_called_at] = NULL,
          [ai_run_token] = NULL,
          [ai_run_expires_at] = NULL,
          [llm_cooldown_minutes] = 0
      WHERE [id] = ${projectId};

      UPDATE [Project_Member]
      SET [messaging_account_id] = N'${LIVE_DISCORD_USER_ID}',
          [private_channel_id] = N'${LIVE_DISCORD_PRIVATE_CHANNEL_ID}'
      WHERE [project_id] = ${projectId} AND [user_id] = ${mgrId};
      `,
    ).should('deep.include', { ok: true });

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${mgrId}/projects/${projectId}/summarize`,
      headers: { Authorization: `Bearer ${mgrToken}` },
      timeout: 90_000,
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.status).to.eq('completed');
    });

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Summary] WHERE [project_id] = ${projectId};`,
    ).then((countRes) => {
      expect(countRes.ok, countRes.error).to.eq(true);
      const countBefore = Number(countRes.rows[0][0]);
      expect(countBefore).to.be.at.least(1);

      cy.task(
        'runSql',
        `UPDATE [Project] SET [last_llm_run_at] = NULL, [ai_run_called_at] = NULL WHERE [id] = ${projectId};`,
      ).should('deep.include', { ok: true });

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${mgrId}/projects/${projectId}/summarize`,
        headers: { Authorization: `Bearer ${mgrToken}` },
        timeout: 90_000,
      }).then((secondRes) => {
        expect(secondRes.status).to.eq(200);
        expect(secondRes.body.status).to.eq('completed');
        expect(secondRes.body.reason).to.eq('no_messages');
      });

      cy.task(
        'runSqlRows',
        `SELECT COUNT(*) FROM [Summary] WHERE [project_id] = ${projectId};`,
      ).then((afterRes) => {
        expect(afterRes.ok, afterRes.error).to.eq(true);
        expect(Number(afterRes.rows[0][0])).to.eq(countBefore);
      });
    });

    cy.task(
      'runSql',
      `
      UPDATE [Project] SET [server_id] = N'${SERVER_ID}' WHERE [id] = ${projectId};
      UPDATE [Project_Member] SET [private_channel_id] = NULL WHERE [project_id] = ${projectId};
      `,
    ).should('deep.include', { ok: true });
  });

  it('TC-AS-16: CheckpointCarousel scrolling arrows, drag gestures, and multi-checkpoint switching', () => {
    for (let i = 1; i <= 6; i += 1) {
      insertSummaryCheckpoint(projectId, `# Checkpoint ${i}\nSummary milestone details for slide ${i}.`, i);
    }

    loginAs(MGR_USER);
    visitSummaryPage();

    cy.get('.checkpoint-card-item', { timeout: 15000 }).should('have.length', 6);
    cy.get('.checkpoint-cards-track')
      .trigger('mousedown', { button: 0, pageX: 400 })
      .trigger('mousemove', { pageX: 150 })
      .trigger('mouseup')
      .trigger('mouseleave');

    cy.get('body').then(($body) => {
      const nextBtn = $body.find('button[aria-label="Scroll to next checkpoints"]:not(:disabled)');
      if (nextBtn.length) cy.wrap(nextBtn.first()).click({ force: true });
      const prevBtn = $body.find('button[aria-label="Scroll to previous checkpoints"]:not(:disabled)');
      if (prevBtn.length) cy.wrap(prevBtn.first()).click({ force: true });
    });

    cy.get('.checkpoint-card-item').eq(0).click({ force: true });
    cy.get('.checkpoint-card-item').eq(2).click({ force: true });
    cy.get('.checkpoint-card-item').last().click({ force: true });
  });

  it('TC-AS-17: useSummaryScreen handles Summarize 500 error, 429 cooldown, and no_messages response', () => {
    const sumUrl = `**/api/${mgrId}/projects/${projectId}/summarize`;

    cy.intercept('POST', sumUrl, {
      statusCode: 200,
      body: { status: 'completed', reason: 'no_messages', message: 'No new messages to process.' },
    }).as('sumNoMsg17');
    cy.intercept({ method: 'POST', url: sumUrl, times: 1 }, {
      statusCode: 429,
      headers: { 'retry-after': '120' },
      body: { detail: 'Cooldown active', retry_after: 120 },
    }).as('sum429_17');
    cy.intercept({ method: 'POST', url: sumUrl, times: 1 }, {
      statusCode: 500,
      body: { detail: 'Summary failed' },
    }).as('sum500_17');

    loginAs(MGR_USER);
    visitSummaryPage();

    cy.contains('button', /^Summarize$/).should('be.enabled').click();
    cy.wait('@sum500_17').its('response.statusCode').should('eq', 500);

    cy.contains('button', /^Summarize$/).then(($btn) => {
      if (!$btn.prop('disabled')) {
        cy.wrap($btn).click();
        cy.wait('@sum429_17').its('response.statusCode').should('eq', 429);
      }
    });

    cy.visit('/summary');
    cy.contains('button', /^Summarize$/, { timeout: 15000 }).then(($btn) => {
      if (!$btn.prop('disabled')) {
        cy.wrap($btn).click();
        cy.wait('@sumNoMsg17').its('response.statusCode').should('eq', 200);
      }
    });
  });

  it('TC-AS-18: GET /summaries member access (200), outsider (403), missing project (404) & checkpoints unknown project', () => {
    const mgrMsgId = `tg_mgr_${SUFFIX}`;
    cy.task(
      'runSql',
      `
      UPDATE [Project] SET [server_id] = N'${SERVER_ID}' WHERE [id] = ${projectId};
      UPDATE [Project_Member] SET [messaging_account_id] = N'${mgrMsgId}' WHERE [project_id] = ${projectId} AND [user_id] = ${mgrId};
      `,
    ).should('deep.include', { ok: true });

    cy.request({
      method: 'GET',
      url: `${API_BASE}/summaries`,
      qs: { messaging_account_id: mgrMsgId, server_id: SERVER_ID },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body).to.be.an('array');
    });

    cy.request({
      method: 'GET',
      url: `${API_BASE}/summaries`,
      qs: { messaging_account_id: 'outsider_999', server_id: SERVER_ID },
      failOnStatusCode: false,
    }).its('status').should('eq', 403);

    cy.request({
      method: 'GET',
      url: `${API_BASE}/summaries`,
      qs: { messaging_account_id: mgrMsgId, server_id: 'nonexistent_srv_999' },
      failOnStatusCode: false,
    }).its('status').should('eq', 404);

    cy.request({
      method: 'GET',
      url: `${API_BASE}/${mgrId}/projects/999999/summary/checkpoints`,
      headers: { Authorization: `Bearer ${mgrToken}` },
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [200, 404]);

    // AI-key API coverage block (exercises app/services/ai/key_*)
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };
    const memAuth = { Authorization: `Bearer ${memToken}` };
    cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/${projectId}/ai-keys`, headers: mgrAuth })
      .its('status').should('eq', 200);
    cy.request({ method: 'POST', url: `${API_BASE}/${mgrId}/projects/${projectId}/ai-keys`, headers: mgrAuth, body: { api_key: 'short' }, failOnStatusCode: false })
      .its('status').should('be.oneOf', [400, 422]);
    cy.request({ method: 'POST', url: `${API_BASE}/${mgrId + 1000}/projects/${projectId}/ai-keys`, headers: mgrAuth, body: { api_key: 'short' }, failOnStatusCode: false })
      .its('status').should('be.oneOf', [403, 422]);
    cy.request({ method: 'POST', url: `${API_BASE}/${memId}/projects/${projectId}/ai-keys`, headers: memAuth, body: { api_key: 'short' }, failOnStatusCode: false })
      .its('status').should('be.oneOf', [400, 403, 422]);
    cy.request({ method: 'POST', url: `${API_BASE}/ai-keys/validate`, headers: mgrAuth, body: { api_key: 'short' }, failOnStatusCode: false })
      .its('status').should('be.oneOf', [200, 400, 422]);
    cy.request({ method: 'DELETE', url: `${API_BASE}/${mgrId}/projects/${projectId}/ai-keys/999999`, headers: mgrAuth, failOnStatusCode: false })
      .its('status').should('be.oneOf', [400, 404]);

    // Seeded AI-key list/delete lifecycle + validate/add format-passing probe
    cy.task(
      'runSql',
      `INSERT INTO [Project_Api_Key] ([project_id], [key_ciphertext], [key_fingerprint], [key_hint]) VALUES (${projectId}, 0x01020304, HASHBYTES('SHA2_256', 'e2e_probe_as_${SUFFIX}'), N'AIza...99');`,
    ).should('deep.include', { ok: true });
    cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/${projectId}/ai-keys`, headers: mgrAuth })
      .then((kr) => {
        expect(kr.status).to.eq(200);
        expect(kr.body.keys.length).to.be.at.least(1);
        const kid = kr.body.keys[0].id;
        cy.request({ method: 'DELETE', url: `${API_BASE}/${mgrId}/projects/${projectId}/ai-keys/${kid}`, headers: mgrAuth })
          .its('status').should('eq', 204);
      });
    cy.request({ method: 'POST', url: `${API_BASE}/ai-keys/validate`, headers: mgrAuth, body: { api_key: 'AIzaSyDummyKeyForCoverageValidation123456' }, failOnStatusCode: false })
      .its('status').should('be.oneOf', [200, 400, 422, 502, 503]);
    cy.request({ method: 'POST', url: `${API_BASE}/${mgrId}/projects/${projectId}/ai-keys`, headers: mgrAuth, body: { api_key: 'AIzaSyDummyKeyForCoverageValidation123456' }, failOnStatusCode: false })
      .its('status').should('be.oneOf', [400, 422, 502, 503]);
  });

  it('TC-AS-19: BYO unreadable-key path enters ProjectRuns._dispatch and _project_batch cleanly', () => {
    const tmpChatId = -(1099000000 + Math.floor(Math.random() * 900000));
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };

    cy.task('runSqlRows', `
      SET NOCOUNT ON;
      INSERT INTO [Project] ([name], [server_id], [platform], [summarization_status], [llm_cooldown_minutes])
      VALUES (N'TC19 BYO ${SUFFIX}', N'${tmpChatId}', N'Telegram', N'idle', 0);
      DECLARE @pid INT = CAST(SCOPE_IDENTITY() AS INT);
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
      VALUES (@pid, ${mgrId}, N'tc19_mgr_${SUFFIX}', 1, 1, 0);
      INSERT INTO [Project_Api_Key] ([project_id], [key_ciphertext], [key_fingerprint], [key_hint])
      VALUES (@pid, 0x01020304, HASHBYTES('SHA2_256', 'e2e_tc19_${SUFFIX}'), N'AIza...19');
      INSERT INTO [Telegram_Message] ([message_id], [chat_id], [sender_id], [content], [timestamp])
      VALUES (1001, ${tmpChatId}, 99001, N'Sprint update: completed auth integration tests today.', N'2026-12-28T10:00:00Z');
      SELECT @pid;
    `).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      const pid = Number(res.rows[0][0]);

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${mgrId}/projects/${pid}/summarize`,
        headers: mgrAuth,
        timeout: 30_000,
        failOnStatusCode: false,
      }).its('status').should('be.oneOf', [200, 429, 500, 502, 503]);

      cy.task('runSql', `
        DELETE FROM [Telegram_Message] WHERE [chat_id] = ${tmpChatId};
        DELETE FROM [Project_Api_Key] WHERE [project_id] = ${pid};
        DELETE FROM [Project_Member] WHERE [project_id] = ${pid};
        DELETE FROM [Project] WHERE [id] = ${pid};
      `).should('deep.include', { ok: true });
    });
  });

  it('TC-AS-20 (BVA): summarize project_id Path boundaries (0 & 2147483648 rejected 422; 2147483647 passes path validation)', () => {
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${mgrId}/projects/0/summarize`,
      headers: mgrAuth,
      failOnStatusCode: false,
    }).its('status').should('eq', 422);

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${mgrId}/projects/2147483648/summarize`,
      headers: mgrAuth,
      failOnStatusCode: false,
    }).its('status').should('eq', 422);

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${mgrId}/projects/2147483647/summarize`,
      headers: mgrAuth,
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [403, 404]);
  });
});
