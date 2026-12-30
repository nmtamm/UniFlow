const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const sessionCache = new Map();

function writeBrowserSession(win, session) {
  win.localStorage.removeItem('uniflow.session');
  win.sessionStorage.removeItem('uniflow.navCache');
  win.sessionStorage.setItem('uniflow.session', JSON.stringify(session));
}

function getAuthSession(username) {
  const cacheKey = `${API_BASE}|${username}`;
  if (sessionCache.has(cacheKey)) {
    return cy.wrap(sessionCache.get(cacheKey), { log: false });
  }
  return cy
    .request({
      method: 'POST',
      url: `${API_BASE}/auth/login`,
      body: { username, password: TEST_PASS },
      log: false,
    })
    .then((res) => {
      expect(res.status, `API login for ${username}`).to.eq(200);
      const session = {
        member: res.body.user,
        ...(res.body.token ? { token: res.body.token } : {}),
        role: 'member',
      };
      sessionCache.set(cacheKey, session);
      return session;
    });
}

function createManualTaskContext(prefix) {
  const SUFFIX = Math.random().toString(36).slice(2, 7);
  const tag = `${prefix.slice(0, 1)}${SUFFIX}`;
  return {
    API_BASE,
    TEST_PASS,
    SUFFIX,
    tag,
    MANAGER: `cypress_mt_mgr_${tag}`,
    MEMBER: `cypress_mt_mem_${tag}`,
    MT_SERVER_ID: `e2e_mt_srv_${tag}`,
    MT_PROJECT_NAME: `Cypress Manual Task ${tag}`,
    projectId: 0,
  };
}

function registerAndAttach(ctx, username, fullName, roleId) {
  cy.request({
    method: 'POST',
    url: `${API_BASE}/auth/register`,
    body: { username, password: TEST_PASS, full_name: fullName },
  })
    .its('status')
    .should('eq', 201);

  cy.task(
    'runSql',
    `
    INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
    SELECT ${ctx.projectId}, u.[id], N'cypress_acc_${username}', ${roleId}, 1, 0
    FROM [User] u
    WHERE u.[user_name] = N'${username}';
    `,
  ).should('deep.include', { ok: true });
}

function loginAs(username, visitPath = null) {
  return getAuthSession(username).then((session) => {
    if (visitPath) {
      cy.visit(visitPath, {
        onBeforeLoad(win) {
          writeBrowserSession(win, session);
        },
      });
      return cy.wrap(session, { log: false });
    }
    const baseUrl = Cypress.config('baseUrl') || '';
    let expectedOrigin = '';
    try {
      expectedOrigin = baseUrl ? new URL(baseUrl).origin : '';
    } catch {
      expectedOrigin = '';
    }
    return cy.window({ log: false }).then((win) => {
      if (expectedOrigin && win.location && win.location.origin === expectedOrigin) {
        writeBrowserSession(win, session);
      } else {
        cy.visit('/login', {
          onBeforeLoad(win2) {
            writeBrowserSession(win2, session);
          },
        });
      }
      return session;
    });
  });
}

function dialog() {
  return cy.get('[role="dialog"]:visible').first();
}

function openCreateTask(username = null) {
  if (username) {
    loginAs(username, '/tasks');
  } else {
    cy.visit('/tasks');
  }
  cy.contains('button', 'Create task').click();
  dialog().should('be.visible');
}

function fillTitleAndDescription(title, description) {
  cy.contains('label', /^Task title/i).find('input').clear().type(title, { delay: 0 });
  cy.contains('label', /^Description/i).find('textarea').clear().type(description, { delay: 0 });
}

function insertPendingTask(ctx, title, assigneeUsername = ctx.MEMBER, personal = false) {
  cy.task(
    'runSql',
    `
    INSERT INTO [Task]
      ([title], [description], [due_date], [status], [personal], [user_id], [project_id])
    SELECT
      N'${title}',
      N'System-test task created through SQL setup.',
      DATEADD(DAY, 7, GETUTCDATE()),
      N'pending-accept',
      ${personal ? 1 : 0},
      u.[id],
      ${ctx.projectId}
    FROM [User] u
    WHERE u.[user_name] = N'${assigneeUsername}';
    `,
  ).should('deep.include', { ok: true });
}

function openTaskByTitle(title, username = null) {
  if (username) {
    loginAs(username, '/tasks');
  } else {
    cy.visit('/tasks');
  }
  cy.contains('h3', title, { timeout: 15_000 }).scrollIntoView().click({ force: true });
  dialog().should('be.visible');
}

function createPersonalTask(ctx, title, asMember = false) {
  openCreateTask(asMember ? ctx.MEMBER : ctx.MANAGER);
  dialog().within(() => {
    cy.get('input[type="checkbox"]').then(($toggle) => {
      if (!$toggle.prop('disabled') && !$toggle.prop('checked')) {
        cy.wrap($toggle).check();
      }
    });
    fillTitleAndDescription(title, 'Personal task system-test description.');
    cy.contains('button', 'Create task').should('be.enabled').click();
  });
  cy.get('[role="dialog"]').should('not.exist');
  cy.contains(title, { timeout: 15_000 }).should('exist');
}

function logout() {
  cy.contains('button', /Logout|Log out/i).click();
  cy.location('pathname').should('include', '/login');
}

function getLoggedInSession() {
  return cy.window().then((win) => {
    const raw = win.sessionStorage.getItem('uniflow.session');
    expect(raw).to.exist;
    return JSON.parse(raw);
  });
}

function seedManualTaskProject(ctx) {
  cy.task(
    'runSql',
    `
    INSERT INTO [Project] ([name], [server_id], [platform])
    VALUES (N'${ctx.MT_PROJECT_NAME}', N'${ctx.MT_SERVER_ID}', N'Discord');
    `,
  ).should('deep.include', { ok: true });

  cy.task(
    'runSqlRows',
    `SELECT [id] FROM [Project] WHERE [server_id] = N'${ctx.MT_SERVER_ID}';`,
  ).then((res) => {
    expect(res.ok, res.error).to.eq(true);
    ctx.projectId = res.rows[0][0];
    registerAndAttach(ctx, ctx.MANAGER, 'Cypress Task Manager', 1);
    registerAndAttach(ctx, ctx.MEMBER, 'Cypress Task Member', 2);
  });
}

function cleanupManualTaskProject(ctx) {
  sessionCache.delete(`${API_BASE}|${ctx.MANAGER}`);
  sessionCache.delete(`${API_BASE}|${ctx.MEMBER}`);
  const projectCleanup = ctx.projectId
    ? `
      DELETE FROM [Feedback]
      WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${ctx.projectId});
      DELETE FROM [Resource]
      WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${ctx.projectId});
      DELETE FROM [Task] WHERE [project_id] = ${ctx.projectId};
      DELETE FROM [Notification] WHERE [project_id] = ${ctx.projectId};
      DELETE FROM [Project_Member] WHERE [project_id] = ${ctx.projectId};
      DELETE FROM [Project] WHERE [id] = ${ctx.projectId} AND [server_id] = N'${ctx.MT_SERVER_ID}';
    `
    : '';
  cy.task(
    'runSql',
    `
    DELETE FROM [Notification_User]
    WHERE [user_id] IN (
      SELECT [id] FROM [User] WHERE [user_name] IN (N'${ctx.MANAGER}', N'${ctx.MEMBER}')
    );
    ${projectCleanup}
    DELETE FROM [Project_Member]
    WHERE [user_id] IN (
      SELECT [id] FROM [User] WHERE [user_name] IN (N'${ctx.MANAGER}', N'${ctx.MEMBER}')
    );
    DELETE FROM [User]
    WHERE [user_name] IN (N'${ctx.MANAGER}', N'${ctx.MEMBER}');
    `,
  ).should('deep.include', { ok: true });
}

module.exports = {
  API_BASE,
  TEST_PASS,
  createManualTaskContext,
  registerAndAttach,
  getAuthSession,
  loginAs,
  dialog,
  openCreateTask,
  fillTitleAndDescription,
  insertPendingTask,
  openTaskByTitle,
  createPersonalTask,
  logout,
  getLoggedInSession,
  seedManualTaskProject,
  cleanupManualTaskProject,
};
