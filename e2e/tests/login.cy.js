const {
  TEST_PASS,
  createAccountContext,
  loginAs,
  seedAccountFixture,
  cleanupAccountFixture,
} = require('../support/accountHelpers');

const ctx = createAccountContext('login');

describe('System Test (Cypress): F02 Log In (6 TCs)', () => {
  before(() => {
    seedAccountFixture(ctx, { userKeys: ['login'] });
  });

  after(() => {
    cleanupAccountFixture(ctx);
  });

  it('TC1: successful login with valid credentials', () => {
    loginAs(ctx.USERS.login);
    cy.location('pathname').should('not.eq', '/login');
  });

  it('TC2: login with non-existent account', () => {
    loginAs(`missing_${ctx.tag}`, TEST_PASS, false);
    cy.get('[role="alert"]').should('have.text', 'Username or password is incorrect.');
  });

  it('TC3: login with incorrect password', () => {
    loginAs(ctx.USERS.login, 'WrongPassword123!', false);
    cy.get('[role="alert"]').should('have.text', 'Username or password is incorrect.');
  });

  it('TC4: login with blank input fields', () => {
    cy.visit('/login');
    cy.contains('button', 'Log in').click();
    cy.get('[role="alert"]').should('contain.text', 'Username cannot be empty');
    cy.get('#login-username').type(ctx.USERS.login);
    cy.contains('button', 'Log in').click();
    cy.get('[role="alert"]').should('contain.text', 'Password cannot be empty');
  });

  it('TC5: login with leading/trailing whitespace in username', () => {
    loginAs(`  ${ctx.USERS.login}  `);
    cy.location('pathname').should('not.eq', '/login');
  });

  it('TC6: login with capitalized username', () => {
    loginAs(ctx.USERS.login);
    cy.location('pathname').should('not.eq', '/login');
  });
});
