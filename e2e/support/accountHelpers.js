const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const NEW_PASS = 'NewAccountPass123!';

function createAccountContext(prefix) {
  const SUFFIX = Math.random().toString(36).slice(2, 7);
  const tag = `${prefix.slice(0, 1)}${SUFFIX}`;
  return {
    API_BASE,
    TEST_PASS,
    NEW_PASS,
    SUFFIX,
    tag,
    USERS: {
      login: `AMLOGIN_${tag.toUpperCase()}`,
      account: `amacc_${tag}`,
      reset: `amreset_${tag}`,
      project: `amproj_${tag}`,
      delete: `amdel_${tag}`,
    },
    FULL_NAMES: {
      login: 'Cypress Login Account',
      account: 'Cypress Account Name',
      reset: 'Cypress Reset Name',
      project: 'Cypress Project User',
      delete: 'Cypress Delete User',
    },
    AM_SERVER_ID: `cypress_am_srv_${tag}`,
    AM_PROJECT_NAME: `Cypress Account ${tag}`,
    projectId: 0,
  };
}

function register(username, fullName, password = TEST_PASS) {
  cy.request({
    method: 'POST',
    url: `${API_BASE}/auth/register`,
    body: { username, password, full_name: fullName },
  })
    .its('status')
    .should('eq', 201);
}

function loginAs(username, password = TEST_PASS, expectSuccess = true) {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(password);
  cy.contains('button', 'Log in').click();
  if (expectSuccess) {
    cy.location('pathname').should('not.eq', '/login');
  }
}

function logout() {
  cy.contains('button', /Logout|Log out/i).click();
  cy.location('pathname').should('include', '/login');
}

function openResetModal() {
  cy.contains('button', 'Forgot password?').click();
  cy.get('[role="dialog"]').should('be.visible');
  cy.contains('Enter your username');
}

function resetPassword(username, newPassword) {
  openResetModal();
  cy.get('#reset-username').clear().type(username);
  cy.contains('button', 'Verify').click();
  cy.get('#reset-new-password').clear().type(newPassword);
  cy.get('#reset-confirm-password').clear().type(newPassword);
  cy.contains('button', 'Reset password').click();
  cy.contains('Password reset successfully!', { timeout: 15_000 }).should('exist');
}

function openAccountPage() {
  cy.visit('/account');
  cy.contains('h1, h2', 'Account').should('exist');
}

function openDeleteModal() {
  cy.contains('button', 'Delete account').click();
  cy.get('[role="dialog"]:visible')
    .filter(':contains("Delete your account?")')
    .should('be.visible');
}

function seedAccountFixture(ctx, { withProject = false, userKeys = ['login', 'account', 'reset', 'project', 'delete'] } = {}) {
  userKeys.forEach((key) => {
    register(ctx.USERS[key], ctx.FULL_NAMES[key]);
  });

  if (withProject) {
    cy.task(
      'runSql',
      `
      INSERT INTO [Project] ([name], [server_id], [platform])
      VALUES (N'${ctx.AM_PROJECT_NAME}', N'${ctx.AM_SERVER_ID}', N'Discord');
      `,
    ).should('deep.include', { ok: true });

    cy.task(
      'runSqlRows',
      `SELECT [id] FROM [Project] WHERE [server_id] = N'${ctx.AM_SERVER_ID}';`,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      ctx.projectId = res.rows[0][0];
      cy.task(
        'runSql',
        `
        INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
        SELECT ${ctx.projectId}, u.[id], N'cypress_am_project_${ctx.tag}', 2, 1, 0
        FROM [User] u
        WHERE u.[user_name] = N'${ctx.USERS.project}';
        `,
      ).should('deep.include', { ok: true });
    });
  }
}

function resetAccountFixture(ctx, { passwordKeys = ['account', 'reset'], fullNameKeys = ['account', 'project', 'delete'] } = {}) {
  passwordKeys.forEach((key) => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/reset-password`,
      body: { username: ctx.USERS[key], new_password: TEST_PASS },
      failOnStatusCode: false,
    })
      .its('status')
      .should('be.oneOf', [200, 400]);
  });

  if (fullNameKeys.length > 0) {
    const updates = fullNameKeys
      .map(
        (key) => `
      UPDATE [User]
      SET [fullname] = N'${ctx.FULL_NAMES[key]}'
      WHERE [user_name] = N'${ctx.USERS[key]}';`,
      )
      .join('\n');
    cy.task('runSql', updates).should('deep.include', { ok: true });
  }
}

function cleanupAccountFixture(ctx) {
  const usernames = Object.values(ctx.USERS)
    .map((username) => `N'${username}'`)
    .join(', ');
  const projectCleanup = ctx.projectId
    ? `
      DELETE FROM [Notification] WHERE [project_id] = ${ctx.projectId};
      DELETE FROM [Project_Member] WHERE [project_id] = ${ctx.projectId};
      DELETE FROM [Project] WHERE [id] = ${ctx.projectId} AND [server_id] = N'${ctx.AM_SERVER_ID}';
    `
    : '';
  cy.task(
    'runSql',
    `
    DELETE FROM [Notification_User]
    WHERE [user_id] IN (
      SELECT [id] FROM [User]
      WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${ctx.tag}'
    );
    DELETE FROM [Project_Member]
    WHERE [user_id] IN (
      SELECT [id] FROM [User]
      WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${ctx.tag}'
    );
    DELETE FROM [Feedback]
    WHERE [task_id] IN (
      SELECT [id] FROM [Task]
      WHERE [user_id] IN (
        SELECT [id] FROM [User]
        WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${ctx.tag}'
      )
    );
    DELETE FROM [Resource]
    WHERE [task_id] IN (
      SELECT [id] FROM [Task]
      WHERE [user_id] IN (
        SELECT [id] FROM [User]
        WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${ctx.tag}'
      )
    );
    DELETE FROM [Task]
    WHERE [user_id] IN (
      SELECT [id] FROM [User]
      WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${ctx.tag}'
    );
    ${projectCleanup}
    DELETE FROM [User]
    WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${ctx.tag}';
    `,
  ).should('deep.include', { ok: true });
}

module.exports = {
  API_BASE,
  TEST_PASS,
  NEW_PASS,
  createAccountContext,
  register,
  loginAs,
  logout,
  openResetModal,
  resetPassword,
  openAccountPage,
  openDeleteModal,
  seedAccountFixture,
  resetAccountFixture,
  cleanupAccountFixture,
};
