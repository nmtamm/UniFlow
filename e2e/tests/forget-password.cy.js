const {
  TEST_PASS,
  createAccountContext,
  loginAs,
  logout,
  openResetModal,
  seedAccountFixture,
  resetAccountFixture,
  cleanupAccountFixture,
} = require('../support/accountHelpers');

const ctx = createAccountContext('fpw');

describe('System Test (Cypress): UC 2.5 Forget Password (8 TCs)', () => {
  before(() => {
    seedAccountFixture(ctx, { userKeys: ['reset'] });
  });

  beforeEach(() => {
    resetAccountFixture(ctx, { passwordKeys: ['reset'], fullNameKeys: [] });
  });

  after(() => {
    cleanupAccountFixture(ctx);
  });

  it('TC1: password reset for valid registered username', () => {
    loginAs(ctx.USERS.reset);
    logout();
    openResetModal();
    cy.get('#reset-username').clear().type(ctx.USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').should('be.visible');
  });

  it('TC2: password reset for non-existent username', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(`missing_${ctx.tag}`);
    cy.contains('button', 'Verify').click();
    cy.get('[role="alert"]').should('contain.text', 'Account not found');
  });

  it('TC3: enter reset password obeying complexity rules', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(ctx.USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').clear().type('ResetPass123456!');
    cy.get('#reset-confirm-password').clear().type('ResetPass123456!');
    cy.contains('button', 'Reset password').click();
    cy.contains('Password reset successfully!', { timeout: 15_000 }).should('exist');
  });

  it('TC4: enter reset password failing complexity rules', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(ctx.USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').clear().type('short');
    cy.get('#reset-confirm-password').clear().type('short');
    cy.contains('button', 'Reset password').click();
    cy.get('[role="alert"]').should('contain.text', 'at least 15');
  });

  it('TC5: login after reset password successfully', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(ctx.USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').clear().type('ResetLoginPass123!');
    cy.get('#reset-confirm-password').clear().type('ResetLoginPass123!');
    cy.contains('button', 'Reset password').click();
    cy.contains('Password reset successfully!', { timeout: 15_000 }).should('exist');
    loginAs(ctx.USERS.reset, 'ResetLoginPass123!');
  });

  it('TC6: reset password is similar to current password', () => {
    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(ctx.USERS.reset);
    cy.contains('button', 'Verify').click();
    cy.get('#reset-new-password').clear().type(TEST_PASS);
    cy.get('#reset-confirm-password').clear().type(TEST_PASS);
    cy.contains('button', 'Reset password').click();
    cy.get('[role="alert"]').should('contain.text', 'different from current');
  });

  it('TC7 (Alt 3): rejects reset password exceeding 72 UTF-8 bytes on UI and API', () => {
    const ascii73 = 'A'.repeat(73);
    const multiByte74 = 'é'.repeat(37); // 74 UTF-8 bytes

    cy.visit('/login');
    openResetModal();
    cy.get('#reset-username').clear().type(ctx.USERS.reset);
    cy.contains('button', 'Verify').click();

    cy.get('#reset-new-password').clear().type(ascii73);
    cy.get('#reset-confirm-password').clear().type(ascii73);
    cy.contains('button', 'Reset password').click();
    cy.get('[role="alert"]').should('contain.text', '72 UTF-8 bytes');

    cy.get('#reset-new-password').clear().type(multiByte74);
    cy.get('#reset-confirm-password').clear().type(multiByte74);
    cy.contains('button', 'Reset password').click();
    cy.get('[role="alert"]').should('contain.text', '72 UTF-8 bytes');

    cy.request({
      method: 'POST',
      url: `${ctx.API_BASE}/auth/reset-password`,
      body: { username: ctx.USERS.reset, new_password: ascii73 },
      failOnStatusCode: false,
    })
      .its('status')
      .should('be.oneOf', [400, 422]);
  });

  it('TC8 (BVA): reset password boundaries (14 chars & 73 UTF-8 bytes rejected 400; 15 chars & 72 UTF-8 bytes accepted 200)', () => {
    const cases = [
      ['A'.repeat(14), 400],
      ['B'.repeat(15), 200],
      ['C'.repeat(72), 200],
      ['D'.repeat(73), 400],
    ];
    cases.forEach(([newPassword, expected]) => {
      cy.request({
        method: 'POST',
        url: `${ctx.API_BASE}/auth/reset-password`,
        body: { username: ctx.USERS.reset, new_password: newPassword },
        failOnStatusCode: false,
      }).its('status').should('eq', expected);
    });
  });
});
