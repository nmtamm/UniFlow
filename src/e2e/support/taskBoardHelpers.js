const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';

function createTaskBoardContext(prefix) {
  const SUFFIX = Math.random().toString(36).slice(2, 7);
  const tag = `${prefix.slice(0, 1)}${SUFFIX}`;
  return {
    API_BASE,
    TEST_PASS,
    SUFFIX,
    tag,
    MGR_USER: `e2e_tb_mgr_${tag}`,
    MEM_USER: `e2e_tb_mem_${tag}`,
    SERVER_ID: `e2e_tb_srv_${tag}`,
    PROJECT_NAME: `Cypress TB ${tag}`,
    mgrId: 0,
    memId: 0,
    projectId: 0,
  };
}

function loginAs(username) {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(TEST_PASS, { log: false });
  cy.contains('button', /^Log in$/).click();
  cy.location('pathname', { timeout: 15_000 }).should('not.eq', '/login');
  cy.get('nav, aside, main', { timeout: 15_000 }).should('exist');
}

function selectProjectInSidebar(ctx) {
  cy.get('body').then(($body) => {
    if ($body.find(`button:contains("${ctx.PROJECT_NAME}")`).length > 0) {
      cy.contains('button', ctx.PROJECT_NAME).click({ force: true });
    }
  });
}

function visitTaskBoard(ctx) {
  cy.visit('/tasks');
  cy.contains('h1', /Task board/i, { timeout: 15_000 }).should('be.visible');
  selectProjectInSidebar(ctx);
}

function dialog() {
  return cy.get('[role="dialog"]:visible').last();
}

function insertSprint(projectId, name, startDate, endDate, isProposed = 0) {
  const escName = name.replace(/'/g, "''");
  cy.task(
    'runSql',
    `
    INSERT INTO [Sprint] ([project_id], [name], [description], [start_date], [end_date], [is_proposed])
    VALUES (${projectId}, N'${escName}', N'Cypress sprint', '${startDate}', '${endDate}', ${isProposed});
    `,
  ).should('deep.include', { ok: true });

  return cy
    .task(
      'runSqlRows',
      `SELECT TOP 1 [id] FROM [Sprint] WHERE [project_id] = ${projectId} AND [name] = N'${escName}' ORDER BY [id] DESC;`,
    )
    .then((res) => {
      expect(res.ok, res.error).to.eq(true);
      return res.rows[0][0];
    });
}

function insertPurpose(projectId, description, isProposed = 0) {
  const escDesc = description.replace(/'/g, "''");
  cy.task(
    'runSql',
    `
    INSERT INTO [Purpose] ([project_id], [description], [is_proposed])
    VALUES (${projectId}, N'${escDesc}', ${isProposed});
    `,
  ).should('deep.include', { ok: true });

  return cy
    .task(
      'runSqlRows',
      `SELECT TOP 1 [id] FROM [Purpose] WHERE [project_id] = ${projectId} AND [description] = N'${escDesc}' ORDER BY [id] DESC;`,
    )
    .then((res) => {
      expect(res.ok, res.error).to.eq(true);
      return res.rows[0][0];
    });
}

function insertTask(projectId, userId, title, status = 'to-do', options = {}) {
  const escTitle = title.replace(/'/g, "''");
  const escDesc = (options.description || 'Cypress Task Board test task').replace(/'/g, "''");
  const personal = options.personal ? 1 : 0;
  const sprintId = options.sprintId ?? 'NULL';
  const purposeId = options.purposeId ?? 'NULL';
  const dueOffset = options.dueDays ?? 5;

  cy.task(
    'runSql',
    `
    INSERT INTO [Task]
      ([title], [description], [due_date], [status], [personal], [user_id], [project_id], [sprint_id], [purpose_id])
    VALUES
      (N'${escTitle}', N'${escDesc}', DATEADD(DAY, ${dueOffset}, GETUTCDATE()), N'${status}', ${personal}, ${userId}, ${projectId}, ${sprintId}, ${purposeId});
    `,
  ).should('deep.include', { ok: true });

  return cy
    .task(
      'runSqlRows',
      `SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'${escTitle}' ORDER BY [id] DESC;`,
    )
    .then((res) => {
      expect(res.ok, res.error).to.eq(true);
      return res.rows[0][0];
    });
}

function queryTaskRow(taskId) {
  return cy
    .task(
      'runSqlRows',
      `SELECT [status], [sprint_id], [purpose_id] FROM [Task] WHERE [id] = ${taskId};`,
    )
    .then((res) => {
      expect(res.ok, res.error).to.eq(true);
      return res.rows[0] || null;
    });
}

function keyboardDrag(taskId, directionKey) {
  const keyCode = directionKey === 'ArrowRight' ? 39 : 37;
  cy.get(`[aria-label="Drag handle for task ${taskId}"]`)
    .scrollIntoView()
    .focus()
    .trigger('keydown', { keyCode: 32, which: 32, key: ' ', force: true })
    .wait(120)
    .trigger('keydown', { keyCode, which: keyCode, key: directionKey, force: true })
    .wait(120)
    .trigger('keydown', { keyCode: 32, which: 32, key: ' ', force: true });
}

function seedTaskBoardProject(ctx) {
  cy.request('POST', `${API_BASE}/auth/register`, {
    username: ctx.MGR_USER,
    password: TEST_PASS,
    full_name: 'TaskBoard Manager',
  })
    .its('body.user.id')
    .then((id) => {
      ctx.mgrId = id;
    });

  cy.request('POST', `${API_BASE}/auth/register`, {
    username: ctx.MEM_USER,
    password: TEST_PASS,
    full_name: 'TaskBoard Member',
  })
    .its('body.user.id')
    .then((id) => {
      ctx.memId = id;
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
      N'${ctx.PROJECT_NAME}', N'${ctx.SERVER_ID}', N'Discord',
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
    `SELECT [id] FROM [Project] WHERE [server_id] = N'${ctx.SERVER_ID}';`,
  ).then((res) => {
    expect(res.ok, res.error).to.eq(true);
    ctx.projectId = res.rows[0][0];

    cy.task(
      'runSql',
      `
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
      VALUES
        (${ctx.projectId}, ${ctx.mgrId}, N'tb_mgr_${ctx.tag}', 1, 1, 0),
        (${ctx.projectId}, ${ctx.memId}, N'tb_mem_${ctx.tag}', 2, 1, 0);
      `,
    ).then((mRes) => {
      expect(mRes.ok, mRes.error).to.eq(true);
    });
  });
}

function clearTaskBoardData(ctx) {
  cy.task(
    'runSql',
    `
    DELETE FROM [Notification_User]
    WHERE [user_id] IN (${ctx.mgrId}, ${ctx.memId});
    DELETE FROM [Feedback]
    WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${ctx.projectId});
    DELETE FROM [Resource]
    WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${ctx.projectId});
    DELETE FROM [Task] WHERE [project_id] = ${ctx.projectId};
    DELETE FROM [Sprint] WHERE [project_id] = ${ctx.projectId};
    DELETE FROM [Purpose] WHERE [project_id] = ${ctx.projectId};
    UPDATE [Project]
    SET [last_llm_run_at] = NULL,
        [ai_run_called_at] = NULL,
        [ai_run_token] = NULL,
        [ai_run_expires_at] = NULL,
        [llm_cooldown_minutes] = 0
    WHERE [id] = ${ctx.projectId};
    `,
  ).should('deep.include', { ok: true });
}

function cleanupTaskBoardProject(ctx) {
  if (!ctx.projectId) return;
  cy.task(
    'runSql',
    `
    DELETE FROM [Notification_User]
    WHERE [user_id] IN (${ctx.mgrId}, ${ctx.memId});
    DELETE FROM [Notification]
    WHERE [project_id] = ${ctx.projectId};
    DELETE FROM [Feedback]
    WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${ctx.projectId});
    DELETE FROM [Resource]
    WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${ctx.projectId});
    DELETE FROM [Task] WHERE [project_id] = ${ctx.projectId};
    DELETE FROM [Sprint] WHERE [project_id] = ${ctx.projectId};
    DELETE FROM [Purpose] WHERE [project_id] = ${ctx.projectId};
    DELETE FROM [Project_Member] WHERE [project_id] = ${ctx.projectId};
    DELETE FROM [Project] WHERE [id] = ${ctx.projectId};
    DELETE FROM [User] WHERE [id] IN (${ctx.mgrId}, ${ctx.memId});
    `,
  );
}

module.exports = {
  API_BASE,
  TEST_PASS,
  createTaskBoardContext,
  loginAs,
  selectProjectInSidebar,
  visitTaskBoard,
  dialog,
  insertSprint,
  insertPurpose,
  insertTask,
  queryTaskRow,
  keyboardDrag,
  seedTaskBoardProject,
  clearTaskBoardData,
  cleanupTaskBoardProject,
};
