const {
  TEST_PASS,
  NEW_PASS,
  createAccountContext,
  loginAs,
  openAccountPage,
  seedAccountFixture,
  resetAccountFixture,
  cleanupAccountFixture,
} = require('../support/accountHelpers');

const ctx = createAccountContext('upw');

describe('System Test (Cypress): UC 2.4 Update Password (7 TCs)', () => {
  before(() => {
    seedAccountFixture(ctx, { userKeys: ['account'] });
  });

  beforeEach(() => {
    resetAccountFixture(ctx, { passwordKeys: ['account'], fullNameKeys: [] });
  });

  after(() => {
    cleanupAccountFixture(ctx);
  });

  it('TC1: successful password update', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type(NEW_PASS);
    cy.get('#pw-confirm').clear().type(NEW_PASS);
    cy.contains('button', 'Update password').click();
    cy.contains('Password changed.', { timeout: 15_000 }).should('exist');
  });

  it('TC2: update password with wrong current password', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    cy.get('#pw-current').clear().type('WrongPassword123!');
    cy.get('#pw-new').clear().type('AnotherPass123456!');
    cy.get('#pw-confirm').clear().type('AnotherPass123456!');
    cy.contains('button', 'Update password').click();
    cy.get('[role="alert"]').should('contain.text', 'incorrect');
  });

  it('TC3: new password fails complexity requirement', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type('short');
    cy.get('#pw-confirm').clear().type('short');
    cy.contains('button', 'Update password').click();
    cy.get('[role="alert"]').should('contain.text', 'at least 15');
  });

  it('TC4: new password is identical to current password', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type(TEST_PASS);
    cy.get('#pw-confirm').clear().type(TEST_PASS);
    cy.contains('button', 'Update password').click();
    cy.get('[role="alert"]').should('contain.text', 'different from current');
  });

  it('TC5: re-entered new password does not match', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type('DifferentPass123!');
    cy.get('#pw-confirm').clear().type('MismatchPass123!');
    cy.contains('button', 'Update password').click();
    cy.get('[role="alert"]').should('contain.text', 'Passwords do not match');
  });

  it('TC6 (BVA): password length boundary rejects 14 chars and accepts 15 chars', () => {
    const pass14 = 'ValidPass1234!'; // length 14 (min - 1)
    const pass15 = 'ValidPass12345!'; // length 15 (min)
    expect(pass14).to.have.length(14);
    expect(pass15).to.have.length(15);

    loginAs(ctx.USERS.account);
    openAccountPage();

    // Below minimum (14 chars) -> rejected
    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type(pass14);
    cy.get('#pw-confirm').clear().type(pass14);
    cy.contains('button', 'Update password').click();
    cy.get('[role="alert"]').should('contain.text', 'at least 15');

    // Exact minimum (15 chars) -> accepted
    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type(pass15);
    cy.get('#pw-confirm').clear().type(pass15);
    cy.contains('button', 'Update password').click();
    cy.contains('Password changed.', { timeout: 15_000 }).should('exist');

    // Restore original password
    cy.get('#pw-current').clear().type(pass15);
    cy.get('#pw-new').clear().type(TEST_PASS);
    cy.get('#pw-confirm').clear().type(TEST_PASS);
    cy.contains('button', 'Update password').click();
    cy.contains('Password changed.', { timeout: 15_000 }).should('exist');
  });

  it('TC7 (Alt 3): rejects new password exceeding 72 UTF-8 bytes on UI and API', () => {
    const ascii73 = 'A'.repeat(73);
    const multiByte74 = 'é'.repeat(37); // 74 UTF-8 bytes

    loginAs(ctx.USERS.account);
    openAccountPage();

    cy.get('#pw-current').clear().type(TEST_PASS);
    cy.get('#pw-new').clear().type(ascii73);
    cy.get('#pw-confirm').clear().type(ascii73);
    cy.contains('button', 'Update password').click();
    cy.get('#pw-new').should('have.attr', 'aria-invalid', 'true');
    cy.get('#pw-new-meter').should('contain.text', '72 UTF-8 bytes');

    cy.get('#pw-new').clear().type(multiByte74);
    cy.get('#pw-confirm').clear().type(multiByte74);
    cy.contains('button', 'Update password').click();
    cy.get('#pw-new').should('have.attr', 'aria-invalid', 'true');
    cy.get('#pw-new-meter').should('contain.text', '72 UTF-8 bytes');

    cy.window().then((win) => {
      const session = JSON.parse(win.sessionStorage.getItem('uniflow.session'));
      cy.request({
        method: 'POST',
        url: `${ctx.API_BASE}/auth/change-password`,
        headers: { Authorization: `Bearer ${session.token}` },
        body: {
          user_id: session.member.id,
          current_password: TEST_PASS,
          new_password: ascii73,
        },
        failOnStatusCode: false,
      })
        .its('status')
        .should('be.oneOf', [400, 422]);
    });
  });
});
