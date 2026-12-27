const {
  TEST_PASS,
  createAccountContext,
  seedAccountFixture,
  cleanupAccountFixture,
} = require('../support/accountHelpers');

const ctx = createAccountContext('reg');

describe('System Test (Cypress): F01 Register (8 TCs)', () => {
  before(() => {
    seedAccountFixture(ctx, { userKeys: ['login'] });
  });

  after(() => {
    cleanupAccountFixture(ctx);
  });

  it('TC1: successful registration with valid data', () => {
    const username = `cypress_am_reg_${ctx.tag}`;
    cy.visit('/register');
    cy.get('#reg-username').clear().type(username);
    cy.get('#reg-fullname').clear().type('Cypress Registration');
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(TEST_PASS);
    cy.contains('button', 'Register').click();
    cy.location('pathname').should('not.eq', '/register');
  });

  it('TC2: register with empty required field', () => {
    cy.visit('/register');
    cy.contains('button', 'Register').click();
    cy.get('#reg-username').should('have.attr', 'aria-invalid', 'true');
  });

  it('TC3: register with duplicate username', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type(ctx.USERS.login);
    cy.get('#reg-fullname').clear().type('Duplicate Account');
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(TEST_PASS);
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'already taken');
  });

  it('TC4: register with short password', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type(`cypress_am_short_${ctx.tag}`);
    cy.get('#reg-fullname').clear().type('Cypress ShortPass');
    cy.get('#reg-password').clear().type('Short123');
    cy.get('#reg-retype-password').clear().type('Short123');
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'at least 15');
  });

  it('TC5: register with non-matching password confirmation', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type(`cypress_am_match_${ctx.tag}`);
    cy.get('#reg-fullname').clear().type('Cypress Match Name');
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(`${TEST_PASS}!`);
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'Passwords do not match');
  });

  it('TC6: register with username containing special characters', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type('bad@name');
    cy.get('#reg-fullname').clear().type('Cypress Special Name');
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(TEST_PASS);
    cy.contains('button', 'Register').click();
    cy.get('#reg-username').should('have.attr', 'aria-invalid', 'true');
  });

  it('TC7: registration full name exceeds 50 characters', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type(`cypress_am_long_${ctx.tag}`);
    cy.get('#reg-fullname').clear().type('A'.repeat(51));
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(TEST_PASS);
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'at most 50');
  });

  it('TC8: registration with short full name', () => {
    cy.visit('/register');
    cy.get('#reg-username').clear().type(`cypress_am_name_${ctx.tag}`);
    cy.get('#reg-fullname').clear().type('Tiny');
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(TEST_PASS);
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'at least 8');
  });
});
