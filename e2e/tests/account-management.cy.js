const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const NEW_PASS = 'NewAccountPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);

const USERS = {
  login: `AMLOGIN_${SUFFIX.toUpperCase()}`,
  account: `amacc_${SUFFIX}`,
  reset: `amreset_${SUFFIX}`,
  project: `amproj_${SUFFIX}`,
  delete: `amdel_${SUFFIX}`,
};

const FULL_NAMES = {
  login: 'Cypress Login Account',
  account: 'Cypress Account Name',
  reset: 'Cypress Reset Name',
  project: 'Cypress Project User',
  delete: 'Cypress Delete User',
};

const AM_SERVER_ID = `cypress_am_srv_${SUFFIX}`;
const AM_PROJECT_NAME = `Cypress Account ${SUFFIX}`;

function register(username, fullName, password = TEST_PASS) {
  cy.request({
    method: 'POST',
    url: `${API_BASE}/auth/register`,
    body: { username, password, full_name: fullName },
  }).its('status').should('eq', 201);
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
  cy.get('[role="dialog"]:visible').filter(':contains("Delete your account?")')
    .should('be.visible');
}

describe('Account management', () => {
  let projectId = 0;

  before(() => {
    register(USERS.login, FULL_NAMES.login);
    register(USERS.account, FULL_NAMES.account);
    register(USERS.reset, FULL_NAMES.reset);
    register(USERS.project, FULL_NAMES.project);
    register(USERS.delete, FULL_NAMES.delete);

    cy.task('runSql', `
      INSERT INTO [Project] ([name], [server_id], [platform])
      VALUES (N'${AM_PROJECT_NAME}', N'${AM_SERVER_ID}', N'Discord');
    `).should('deep.include', { ok: true });

    cy.task('runSqlRows', `
      SELECT [id] FROM [Project] WHERE [server_id] = N'${AM_SERVER_ID}';
    `).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      projectId = res.rows[0][0];
      cy.task('runSql', `
        INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
        SELECT ${projectId}, u.[id], N'cypress_am_project_${SUFFIX}', 2, 1
        FROM [User] u
        WHERE u.[user_name] = N'${USERS.project}';
      `).should('deep.include', { ok: true });
    });
  });

  beforeEach(() => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/reset-password`,
      body: { username: USERS.account, new_password: TEST_PASS },
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [200, 400]);

    cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/reset-password`,
      body: { username: USERS.reset, new_password: TEST_PASS },
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [200, 400]);

    cy.task('runSql', `
      UPDATE [User]
      SET [fullname] = N'${FULL_NAMES.account}'
      WHERE [user_name] = N'${USERS.account}';
      UPDATE [User]
      SET [fullname] = N'${FULL_NAMES.project}'
      WHERE [user_name] = N'${USERS.project}';
      UPDATE [User]
      SET [fullname] = N'${FULL_NAMES.delete}'
      WHERE [user_name] = N'${USERS.delete}';
    `).should('deep.include', { ok: true });
  });

  after(() => {
    const usernames = Object.values(USERS).map((username) => `N'${username}'`).join(', ');
    const projectCleanup = projectId
      ? `
        DELETE FROM [Notification] WHERE [project_id] = ${projectId};
        DELETE FROM [Project_Member] WHERE [project_id] = ${projectId};
        DELETE FROM [Project] WHERE [id] = ${projectId} AND [server_id] = N'${AM_SERVER_ID}';
      `
      : '';
    cy.task('runSql', `
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (
        SELECT [id] FROM [User]
        WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${SUFFIX}'
      );
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (
        SELECT [id] FROM [User]
        WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${SUFFIX}'
      );
      DELETE FROM [Feedback]
      WHERE [task_id] IN (
        SELECT [id] FROM [Task]
        WHERE [user_id] IN (
          SELECT [id] FROM [User]
          WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${SUFFIX}'
        )
      );
      DELETE FROM [Resource]
      WHERE [task_id] IN (
        SELECT [id] FROM [Task]
        WHERE [user_id] IN (
          SELECT [id] FROM [User]
          WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${SUFFIX}'
        )
      );
      DELETE FROM [Task]
      WHERE [user_id] IN (
        SELECT [id] FROM [User]
        WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${SUFFIX}'
      );
      ${projectCleanup}
      DELETE FROM [User]
      WHERE [user_name] IN (${usernames}) OR [user_name] LIKE N'cypress_am_%_${SUFFIX}';
    `).should('deep.include', { ok: true });
  });

  it('successful registration with valid data', () => {
    const username = `cypress_am_reg_${SUFFIX}`;
    cy.visit('/register');
    cy.get('#reg-username').clear().type(username);
    cy.get('#reg-fullname').clear().type('Cypress Registration');
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(TEST_PASS);
    cy.contains('button', 'Register').click();
    cy.location('pathname').should('not.eq', '/register');
  });

  it('register with empty required field', () => {
    cy.visit('/register');
    cy.contains('button', 'Register').click();
    cy.get('#reg-username').should('have.attr', 'aria-invalid', 'true');
  });

  it('register with duplicate username', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type(USERS.login);
    cy.get('#reg-fullname').clear().type('Duplicate Account');
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(TEST_PASS);
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'already taken');
  });

  it('register with short password', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type(`cypress_am_short_${SUFFIX}`);
    cy.get('#reg-fullname').clear().type('Cypress ShortPass');
    cy.get('#reg-password').clear().type('Short123');
    cy.get('#reg-retype-password').clear().type('Short123');
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'at least 15');
  });

  it('register with non-matching password confirmation', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type(`cypress_am_match_${SUFFIX}`);
    cy.get('#reg-fullname').clear().type('Cypress Match Name');
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(`${TEST_PASS}!`);
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'Passwords do not match');
  });

  it('register with username containing special characters', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type('bad@name');
    cy.get('#reg-fullname').clear().type('Cypress Special Name');
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(TEST_PASS);
    cy.contains('button', 'Register').click();
    cy.get('#reg-username').should('have.attr', 'aria-invalid', 'true');
  });

  it('registration full name exceeds 50 characters', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type(`cypress_am_long_${SUFFIX}`);
    cy.get('#reg-fullname').clear().type('A'.repeat(51));
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(TEST_PASS);
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'at most 50');
  });

  it('registration with short full name', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type(`cypress_am_name_${SUFFIX}`);
    cy.get('#reg-fullname').clear().type('Tiny');
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(TEST_PASS);
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'at least 8');
  });

  it('successful login with valid credentials', () => {
    loginAs(USERS.login);
    cy.location('pathname').should('not.eq', '/login');
  });

  it('login with non-existent account', () => {
    loginAs(`missing_${SUFFIX}`, TEST_PASS, false);
    cy.get('[role="alert"]').should('have.text', 'Username or password is incorrect.');
  });

  it('login with incorrect password', () => {
    loginAs(USERS.login, 'WrongPassword123!', false);
    cy.get('[role="alert"]').should('have.text', 'Username or password is incorrect.');
  });

  it('login with blank input fields', () => {
    cy.visit('/login');
    cy.contains('button', 'Log in').click();
    cy.get('[role="alert"]').should('contain.text', 'Username cannot be empty');
    cy.get('#login-username').type(USERS.login);
    cy.contains('button', 'Log in').click();
    cy.get('[role="alert"]').should('contain.text', 'Password cannot be empty');
  });

  it('login with leading/trailing whitespace in username', () => {
    loginAs(`  ${USERS.login}  `);
    cy.location('pathname').should('not.eq', '/login');
  });

  it('login with capitalized username', () => {
    loginAs(USERS.login);
    cy.location('pathname').should('not.eq', '/login');
  });

  it('password reset for valid registered username', () => {
    loginAs(USERS.reset);
    logout();
    openResetModal();
    cy.get('#reset-username').clear().type(USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').should('be.visible');
  });

  it('password reset for non-existent username', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(`missing_${SUFFIX}`);
    cy.contains('button', 'Verify').click();
    cy.get('[role="alert"]').should('contain.text', 'Account not found');
  });

  it('enter reset password obeying complexity rules', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').clear().type('ResetPass123456!');
    cy.get('#reset-confirm-password').clear().type('ResetPass123456!');
    cy.contains('button', 'Reset password').click();
    cy.contains('Password reset successfully!', { timeout: 15_000 }).should('exist');
  });

  it('enter reset password failing complexity rules', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').clear().type('short');
    cy.get('#reset-confirm-password').clear().type('short');
    cy.contains('button', 'Reset password').click();
    cy.get('[role="alert"]').should('contain.text', 'at least 15');
  });

  it('login after reset password successfully', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').clear().type('ResetLoginPass123!');
    cy.get('#reset-confirm-password').clear().type('ResetLoginPass123!');
    cy.contains('button', 'Reset password').click();
    cy.contains('Password reset successfully!', { timeout: 15_000 }).should('exist');
    loginAs(USERS.reset, 'ResetLoginPass123!');
  });

  it('reset password is similar to current password', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').clear().type(TEST_PASS);
    cy.get('#reset-confirm-password').clear().type(TEST_PASS);
    cy.contains('button', 'Reset password').click();
    cy.get('[role="alert"]').should('contain.text', 'different from current');
  });

  it('update full name with valid new string', () => {
    loginAs(USERS.account);
    openAccountPage();
    cy.get('#account-name').clear().type('Cypress Updated Name');
    cy.contains('button', 'Save changes').click();
    cy.contains('Profile saved.', { timeout: 15_000 }).should('exist');
  });

  it('attempt to set full name to empty string', () => {
    loginAs(USERS.account);
    openAccountPage();
    cy.get('#account-name').clear();
    cy.contains('button', 'Save changes').should('be.disabled');
    cy.get('#account-name').type('   ');
    cy.contains('button', 'Save changes').should('be.disabled');
  });

  it('enter full name identical to current name', () => {
    loginAs(USERS.account);
    openAccountPage();
    cy.get('#account-name').clear().type(FULL_NAMES.account);
    cy.contains('button', 'Save changes').should('be.disabled');
  });

  it('enter full name with very long length', () => {
    loginAs(USERS.account);
    openAccountPage();
    cy.get('#account-name').clear().type('A'.repeat(51));
    cy.contains('button', 'Save changes').click();
    cy.get('[role="alert"]').should('contain.text', 'at most 50');
  });

  it('enter full name with very short length', () => {
    loginAs(USERS.account);
    openAccountPage();
    cy.get('#account-name').clear().type('Tiny');
    cy.contains('button', 'Save changes').click();
    cy.get('[role="alert"]').should('contain.text', 'at least 8');
  });

  it('successful password update', () => {
    loginAs(USERS.account);
    openAccountPage();
    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type(NEW_PASS);
    cy.get('#pw-confirm').clear().type(NEW_PASS);
    cy.contains('button', 'Update password').click();
    cy.contains('Password changed.', { timeout: 15_000 }).should('exist');
  });

  it('update password with wrong current password', () => {
    loginAs(USERS.account);
    openAccountPage();
    cy.get('#pw-current').clear().type('WrongPassword123!');
    cy.get('#pw-new').clear().type('AnotherPass123456!');
    cy.get('#pw-confirm').clear().type('AnotherPass123456!');
    cy.contains('button', 'Update password').click();
    cy.get('[role="alert"]').should('contain.text', 'incorrect');
  });

  it('new password fails complexity requirement', () => {
    loginAs(USERS.account);
    openAccountPage();
    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type('short');
    cy.get('#pw-confirm').clear().type('short');
    cy.contains('button', 'Update password').click();
    cy.get('[role="alert"]').should('contain.text', 'at least 15');
  });

  it('new password is identical to current password', () => {
    loginAs(USERS.account);
    openAccountPage();
    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type(TEST_PASS);
    cy.get('#pw-confirm').clear().type(TEST_PASS);
    cy.contains('button', 'Update password').click();
    cy.get('[role="alert"]').should('contain.text', 'different from current');
  });

  it('re-entered new password does not match', () => {
    loginAs(USERS.account);
    openAccountPage();
    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type('DifferentPass123!');
    cy.get('#pw-confirm').clear().type('MismatchPass123!');
    cy.contains('button', 'Update password').click();
    cy.get('[role="alert"]').should('contain.text', 'Passwords do not match');
  });

  it('delete account successfully', () => {
    loginAs(USERS.delete);
    openAccountPage();
    openDeleteModal();
    cy.get('#delete-confirm-name').clear().type(USERS.delete);
    cy.get('#delete-password').clear().type(TEST_PASS);
    cy.contains('button', 'Delete permanently').click();
    cy.location('pathname').should('eq', '/login');
  });

  it('delete account rejects wrong username confirmation', () => {
    loginAs(USERS.account);
    openAccountPage();
    openDeleteModal();
    cy.get('#delete-confirm-name').clear().type('Wrong Account Name');
    cy.get('#delete-password').clear().type(TEST_PASS);
    cy.contains('button', 'Delete permanently').should('be.disabled');
  });

  it('delete account rejects wrong password', () => {
    loginAs(USERS.account);
    openAccountPage();
    openDeleteModal();
    cy.get('#delete-confirm-name').clear().type(USERS.account);
    cy.get('#delete-password').clear().type('WrongPassword123!');
    cy.contains('button', 'Delete permanently').click();
    cy.get('[role="alert"]').should('contain.text', 'Incorrect password');
  });

  it('delete account fails when user belongs to a project', () => {
    loginAs(USERS.project);
    openAccountPage();
    openDeleteModal();
    cy.get('#delete-confirm-name').clear().type(USERS.project);
    cy.get('#delete-password').clear().type(TEST_PASS);
    cy.contains('button', 'Delete permanently').click();
    cy.get('[role="alert"]')
      .should('contain.text', 'you still belong to this project')
      .and('contain.text', AM_PROJECT_NAME)
      .and('contain.text', 'Ask each project manager to remove you');
  });

  it('user cancels account deletion progress', () => {
    loginAs(USERS.account);
    openAccountPage();
    openDeleteModal();
    cy.get('#delete-confirm-name').clear().type(USERS.account);
    cy.contains('button', 'Keep my account').click();
    cy.get('body').should('not.contain.text', 'Delete your account?');
  });

  it('NFR Security: reject cross-account profile, password, and delete requests', () => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/login`,
      body: { username: USERS.account, password: TEST_PASS },
    }).then((accountResponse) => {
      const auth = { Authorization: `Bearer ${accountResponse.body.token}` };

      cy.task('runSql', `
        IF NOT EXISTS (
          SELECT 1 FROM [User] WHERE [user_name] = N'${USERS.delete}'
        )
        INSERT INTO [User] ([user_name], [password], [fullname])
        VALUES (N'${USERS.delete}', N'dummy-cross-account-test-hash', N'${FULL_NAMES.delete}');
      `).should('deep.include', { ok: true });

      cy.task('runSqlRows', `
        SELECT [id]
        FROM [User]
        WHERE [user_name] = N'${USERS.delete}';
      `).then((result) => {
        expect(result.ok).to.eq(true);
        const targetId = result.rows[0][0];

        cy.request({
          method: 'PUT',
          url: `${API_BASE}/users/${targetId}`,
          headers: auth,
          body: { full_name: 'Unauthorized Name' },
          failOnStatusCode: false,
        }).its('status').should('eq', 403);

        cy.request({
          method: 'POST',
          url: `${API_BASE}/auth/change-password`,
          headers: auth,
          body: {
            user_id: targetId,
            current_password: TEST_PASS,
            new_password: 'UnauthorizedPass123!',
          },
          failOnStatusCode: false,
        }).its('status').should('eq', 403);

        cy.request({
          method: 'DELETE',
          url: `${API_BASE}/users/${targetId}`,
          headers: auth,
          body: { password: TEST_PASS },
          failOnStatusCode: false,
        }).its('status').should('eq', 403);
      });
    });
  });

  it('NFR Security: reject unauthenticated account mutations', () => {
    cy.request({
      method: 'PUT',
      url: `${API_BASE}/users/1`,
      body: { full_name: 'Unauthenticated Name' },
      failOnStatusCode: false,
    }).its('status').should('eq', 401);

    cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/change-password`,
      body: {
        user_id: 1,
        current_password: TEST_PASS,
        new_password: 'UnauthenticatedPass123!',
      },
      failOnStatusCode: false,
    }).its('status').should('eq', 401);

    cy.request({
      method: 'DELETE',
      url: `${API_BASE}/users/1`,
      body: { password: TEST_PASS },
      failOnStatusCode: false,
    }).its('status').should('eq', 401);
  });

  it('NFR Security: store password as a hash rather than plaintext', () => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/reset-password`,
      body: { username: USERS.reset, new_password: 'HashedResetPass123!' },
    }).its('status').should('eq', 200);

    cy.task('runSqlRows', `
      SELECT [password]
      FROM [User]
      WHERE [user_name] = N'${USERS.reset}';
    `).then((result) => {
      expect(result.ok).to.eq(true);
      const storedPassword = result.rows[0][0];
      expect(storedPassword).to.be.a('string');
      expect(storedPassword).not.to.eq('HashedResetPass123!');
      expect(storedPassword).not.to.eq(TEST_PASS);
    });
  });

  it('NFR Usability: submit account profile and password forms with the keyboard', () => {
    loginAs(USERS.account);
    openAccountPage();
    cy.get('#account-name').clear().type('Cypress Keyboard Name').type('{enter}');
    cy.contains('Profile saved.', { timeout: 15_000 }).should('exist');

    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type('KeyboardPass123456!');
    cy.get('#pw-confirm').clear().type('KeyboardPass123456!').type('{enter}');
    cy.contains('Password changed.', { timeout: 15_000 }).should('exist');
  });

  it('NFR Usability: reset password confirmation mismatch is reported', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').clear().type('MismatchReset123456!');
    cy.get('#reset-confirm-password').clear().type('MismatchReset123457!');
    cy.contains('button', 'Reset password').click();
    cy.get('[role="alert"]').should('contain.text', 'Passwords do not match');
  });

  it('NFR Compatibility: render account management without overflow at desktop and mobile widths', () => {
    loginAs(USERS.account);

    [1440, 375].forEach((width) => {
      cy.viewport(width, 812);
      openAccountPage();
      cy.get('#account-name').should('be.visible');
      cy.get('#pw-current').should('be.visible');
      cy.contains('button', 'Delete account').scrollIntoView().should('be.visible');
      cy.document().then((doc) => {
        expect(doc.documentElement.scrollWidth).to.be.at.most(width);
      });
    });
  });

  it('NFR Performance: account profile API stays below 500 ms', () => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/login`,
      body: { username: USERS.account, password: TEST_PASS },
    }).then((loginResponse) => {
      const auth = { Authorization: `Bearer ${loginResponse.body.token}` };
      cy.request({
        method: 'PUT',
        url: `${API_BASE}/users/${loginResponse.body.user.id}`,
        headers: auth,
        body: { full_name: FULL_NAMES.account },
      }).then((updateResponse) => {
        expect(updateResponse.status).to.eq(200);
        expect(updateResponse.duration).to.be.lessThan(500);
      });
    });
  });
});
