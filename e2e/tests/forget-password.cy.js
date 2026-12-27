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

describe('System Test (Cypress): F03 Forget Password (6 TCs)', () => {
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
});
