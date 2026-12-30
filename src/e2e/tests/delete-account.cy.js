const {
  API_BASE,
  TEST_PASS,
  createAccountContext,
  loginAs,
  openResetModal,
  openAccountPage,
  openDeleteModal,
  seedAccountFixture,
  resetAccountFixture,
  cleanupAccountFixture,
} = require('../support/accountHelpers');

const ctx = createAccountContext('del');

describe('System Test (Cypress): UC 2.6 Delete Account & Account NFR (12 TCs)', () => {
  before(() => {
    seedAccountFixture(ctx, {
      withProject: true,
      userKeys: ['account', 'reset', 'project', 'delete'],
    });
  });

  beforeEach(() => {
    resetAccountFixture(ctx, {
      passwordKeys: ['account', 'reset'],
      fullNameKeys: ['account', 'project', 'delete'],
    });
  });

  after(() => {
    cleanupAccountFixture(ctx);
  });

  it('TC1: delete account successfully', () => {
    loginAs(ctx.USERS.delete);
    openAccountPage();
    openDeleteModal();
    cy.get('#delete-confirm-name').clear().type(ctx.USERS.delete);
    cy.get('#delete-password').clear().type(TEST_PASS);
    cy.contains('button', 'Delete permanently').click();
    cy.location('pathname').should('eq', '/login');
  });

  it('TC2: delete account rejects wrong username confirmation', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    openDeleteModal();
    cy.get('#delete-confirm-name').clear().type('Wrong Account Name');
    cy.get('#delete-password').clear().type(TEST_PASS);
    cy.contains('button', 'Delete permanently').should('be.disabled');
  });

  it('TC3: delete account rejects wrong password', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    openDeleteModal();
    cy.get('#delete-confirm-name').clear().type(ctx.USERS.account);
    cy.get('#delete-password').clear().type('WrongPassword123!');
    cy.contains('button', 'Delete permanently').click();
    cy.get('[role="alert"]').should('contain.text', 'Incorrect password');
  });

  it('TC4: delete account fails when user belongs to a project', () => {
    loginAs(ctx.USERS.project);
    openAccountPage();
    openDeleteModal();
    cy.get('#delete-confirm-name').clear().type(ctx.USERS.project);
    cy.get('#delete-password').clear().type(TEST_PASS);
    cy.contains('button', 'Delete permanently').click();
    cy.get('[role="alert"]')
      .should('contain.text', 'you still belong to this project')
      .and('contain.text', ctx.AM_PROJECT_NAME)
      .and('contain.text', 'Ask each project manager to remove you');
  });

  it('TC5: user cancels account deletion progress', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    openDeleteModal();
    cy.get('#delete-confirm-name').clear().type(ctx.USERS.account);
    cy.contains('button', 'Keep my account').click();
    cy.get('body').should('not.contain.text', 'Delete your account?');
  });

  it('TC6: NFR Security: reject cross-account profile, password, and delete requests', () => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/login`,
      body: { username: ctx.USERS.account, password: TEST_PASS },
    }).then((accountResponse) => {
      const auth = { Authorization: `Bearer ${accountResponse.body.token}` };

      cy.task(
        'runSql',
        `
        IF NOT EXISTS (
          SELECT 1 FROM [User] WHERE [user_name] = N'${ctx.USERS.delete}'
        )
        INSERT INTO [User] ([user_name], [password], [fullname])
        VALUES (N'${ctx.USERS.delete}', N'dummy-cross-account-test-hash', N'${ctx.FULL_NAMES.delete}');
        `,
      ).should('deep.include', { ok: true });

      cy.task(
        'runSqlRows',
        `
        SELECT [id]
        FROM [User]
        WHERE [user_name] = N'${ctx.USERS.delete}';
        `,
      ).then((result) => {
        expect(result.ok).to.eq(true);
        const targetId = result.rows[0][0];

        cy.request({
          method: 'PUT',
          url: `${API_BASE}/users/${targetId}`,
          headers: auth,
          body: { full_name: 'Unauthorized Name' },
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 403);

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
        })
          .its('status')
          .should('eq', 403);

        cy.request({
          method: 'DELETE',
          url: `${API_BASE}/users/${targetId}`,
          headers: auth,
          body: { password: TEST_PASS },
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 403);
      });
    });
  });

  it('TC7: NFR Security: reject unauthenticated account mutations', () => {
    cy.request({
      method: 'PUT',
      url: `${API_BASE}/users/1`,
      body: { full_name: 'Unauthenticated Name' },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 401);

    cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/change-password`,
      body: {
        user_id: 1,
        current_password: TEST_PASS,
        new_password: 'UnauthenticatedPass123!',
      },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 401);

    cy.request({
      method: 'DELETE',
      url: `${API_BASE}/users/1`,
      body: { password: TEST_PASS },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 401);
  });

  it('TC8: NFR Security: store password as a hash rather than plaintext', () => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/reset-password`,
      body: { username: ctx.USERS.reset, new_password: 'HashedResetPass123!' },
    })
      .its('status')
      .should('eq', 200);

    cy.task(
      'runSqlRows',
      `
      SELECT [password]
      FROM [User]
      WHERE [user_name] = N'${ctx.USERS.reset}';
      `,
    ).then((result) => {
      expect(result.ok).to.eq(true);
      const storedPassword = result.rows[0][0];
      expect(storedPassword).to.be.a('string');
      expect(storedPassword).not.to.eq('HashedResetPass123!');
      expect(storedPassword).not.to.eq(TEST_PASS);
    });
  });

  it('TC9: NFR Usability: submit account profile and password forms with the keyboard', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    cy.get('#account-name').clear().type('Cypress Keyboard Name').type('{enter}');
    cy.contains('Profile saved.', { timeout: 15_000 }).should('exist');

    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type('KeyboardPass123456!');
    cy.get('#pw-confirm').clear().type('KeyboardPass123456!').type('{enter}');
    cy.contains('Password changed.', { timeout: 15_000 }).should('exist');
  });

  it('TC10: NFR Usability: reset password confirmation mismatch is reported', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(ctx.USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').clear().type('MismatchReset123456!');
    cy.get('#reset-confirm-password').clear().type('MismatchReset123457!');
    cy.contains('button', 'Reset password').click();
    cy.get('[role="alert"]').should('contain.text', 'Passwords do not match');
  });

  it('TC11: NFR Compatibility: render account management without overflow at desktop and mobile widths', () => {
    loginAs(ctx.USERS.account);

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

  it('TC12: NFR Performance: account profile API stays below 500 ms', () => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/login`,
      body: { username: ctx.USERS.account, password: TEST_PASS },
    }).then((loginResponse) => {
      const auth = { Authorization: `Bearer ${loginResponse.body.token}` };
      cy.request({
        method: 'PUT',
        url: `${API_BASE}/users/${loginResponse.body.user.id}`,
        headers: auth,
        body: { full_name: ctx.FULL_NAMES.account },
      }).then((updateResponse) => {
        expect(updateResponse.status).to.eq(200);
        expect(updateResponse.duration).to.be.lessThan(500);
      });
    });
  });
});
