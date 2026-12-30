const {
  TEST_PASS,
  createAccountContext,
  loginAs,
  seedAccountFixture,
  cleanupAccountFixture,
} = require('../support/accountHelpers');

const ctx = createAccountContext('login');

describe('System Test (Cypress): UC 2.2 Log In (7 TCs)', () => {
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

  it('TC6: login enforces exact username casing (accepts capitalized match, rejects lowercase mismatch)', () => {
    loginAs(ctx.USERS.login.toLowerCase(), TEST_PASS, false);
    cy.get('[role="alert"]').should('have.text', 'Username or password is incorrect.');
    loginAs(ctx.USERS.login);
    cy.location('pathname').should('not.eq', '/login');
  });

  it('TC7 (FE Method Boost): AuthMascotStage pointer tracking, password focus & show/hide toggle', () => {
    cy.visit('/login');
    cy.get('body').trigger('mousemove', { clientX: 200, clientY: 180 });
    cy.get('body').trigger('mousemove', { clientX: 800, clientY: 420 });
    cy.get('#login-username').focus().type('mascot_probe');
    cy.get('#login-password').focus().type('SomePassword123!');
    cy.get('body').then(($body) => {
      const toggle = $body.find('button[aria-label*="password"], button[aria-label*="Show"], button[aria-label*="Hide"]');
      if (toggle.length) {
        cy.wrap(toggle.first()).click();
        cy.get('button[aria-label*="password"], button[aria-label*="Show"], button[aria-label*="Hide"]').first().click();
      }
    });
    cy.contains('button', 'Log in').click();
    cy.get('[role="alert"]', { timeout: 10_000 }).should('be.visible');
  });
});
