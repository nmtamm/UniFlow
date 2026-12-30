const {
  createAccountContext,
  loginAs,
  openAccountPage,
  seedAccountFixture,
  resetAccountFixture,
  cleanupAccountFixture,
} = require('../support/accountHelpers');

const ctx = createAccountContext('ufn');

describe('System Test (Cypress): UC 2.3 Update Full Name (6 TCs)', () => {
  before(() => {
    seedAccountFixture(ctx, { userKeys: ['account'] });
  });

  beforeEach(() => {
    resetAccountFixture(ctx, { passwordKeys: [], fullNameKeys: ['account'] });
  });

  after(() => {
    cleanupAccountFixture(ctx);
  });

  it('TC1: update full name with valid new string', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    cy.get('#account-name').clear().type('Cypress Updated Name');
    cy.contains('button', 'Save changes').click();
    cy.contains('Profile saved.', { timeout: 15_000 }).should('exist');
  });

  it('TC2: attempt to set full name to empty string', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    cy.get('#account-name').clear();
    cy.contains('button', 'Save changes').should('be.disabled');
    cy.get('#account-name').type('   ');
    cy.contains('button', 'Save changes').should('be.disabled');
  });

  it('TC3: enter full name identical to current name', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    cy.get('#account-name').clear().type(ctx.FULL_NAMES.account);
    cy.contains('button', 'Save changes').should('be.disabled');
  });

  it('TC4: enter full name with very long length', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    cy.get('#account-name').clear().type('A'.repeat(51));
    cy.contains('button', 'Save changes').click();
    cy.get('[role="alert"]').should('contain.text', 'at most 50');
  });

  it('TC5: enter full name with very short length', () => {
    loginAs(ctx.USERS.account);
    openAccountPage();
    cy.get('#account-name').clear().type('Tiny');
    cy.contains('button', 'Save changes').click();
    cy.get('[role="alert"]').should('contain.text', 'at least 8');
  });

  it('TC6 (BVA): full name length boundaries (7 & 51 chars rejected 400; 8 & 50 chars accepted 200)', () => {
    loginAs(ctx.USERS.account);
    cy.window().then((win) => {
      const session = JSON.parse(win.sessionStorage.getItem('uniflow.session'));
      const userId = session.member.id;
      const auth = { Authorization: `Bearer ${session.token}` };
      const minName = 'A'.repeat(8);
      const maxName = 'B'.repeat(50);

      cy.request({
        method: 'PUT',
        url: `${ctx.API_BASE}/users/${userId}`,
        headers: auth,
        body: { full_name: 'A'.repeat(7) },
        failOnStatusCode: false,
      }).its('status').should('eq', 400);

      cy.request({
        method: 'PUT',
        url: `${ctx.API_BASE}/users/${userId}`,
        headers: auth,
        body: { full_name: 'A'.repeat(51) },
        failOnStatusCode: false,
      }).its('status').should('eq', 400);

      cy.request({
        method: 'PUT',
        url: `${ctx.API_BASE}/users/${userId}`,
        headers: auth,
        body: { full_name: minName },
      }).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body.fullName).to.eq(minName);
      });

      cy.request({
        method: 'PUT',
        url: `${ctx.API_BASE}/users/${userId}`,
        headers: auth,
        body: { full_name: maxName },
      }).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body.fullName).to.eq(maxName);
      });
    });
  });
});
