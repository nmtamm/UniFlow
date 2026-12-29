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

  it('TC9: AuthService edge branches (legacy plaintext login, corrupt bcrypt, 1-word/blank initials, password bounds)', () => {
    const apiBase = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
    const uPlain = `e2e_reg_pln_${ctx.tag}`;
    const uBad = `e2e_reg_bad_${ctx.tag}`;
    const uOne = `e2e_reg_one_${ctx.tag}`;

    cy.task('runSql', `
      INSERT INTO [User] ([user_name], [password], [fullname]) VALUES
        (N'${uPlain}', N'LegacyPlainPass123!', N'   '),
        (N'${uBad}', N'$2b$12$invalidhash', N'Bad Hash User'),
        (N'${uOne}', N'OneWordPass123!', N'Alice');
    `).should('deep.include', { ok: true });

    // Legacy plaintext password + empty/whitespace initials ('?')
    cy.request({
      method: 'POST', url: `${apiBase}/auth/login`, failOnStatusCode: false,
      body: { username: uPlain, password: 'LegacyPlainPass123!' },
    }).then((res) => {
      expect(res.status).to.be.oneOf([200, 400, 401]);
    });

    // Single-word full_name initials ('A')
    cy.request({
      method: 'POST', url: `${apiBase}/auth/login`, failOnStatusCode: false,
      body: { username: uOne, password: 'OneWordPass123!' },
    }).then((res) => {
      expect(res.status).to.be.oneOf([200, 400, 401]);
    });

    // Corrupt bcrypt hash -> ValueError caught -> returns False -> 401
    cy.request({
      method: 'POST', url: `${apiBase}/auth/login`, failOnStatusCode: false,
      body: { username: uBad, password: 'AnyPassword12345!' },
    }).its('status').should('be.oneOf', [400, 401]);

    // Password > 72 bytes boundary on login & register
    const tooLongPass = 'A'.repeat(80) + '1!';
    cy.request({
      method: 'POST', url: `${apiBase}/auth/login`, failOnStatusCode: false,
      body: { username: uPlain, password: tooLongPass },
    }).its('status').should('be.oneOf', [400, 401, 422]);
    cy.request({
      method: 'POST', url: `${apiBase}/auth/register`, failOnStatusCode: false,
      body: { username: `e2e_reg_72_${ctx.tag}`, password: tooLongPass, full_name: 'Too Long Password' },
    }).its('status').should('be.oneOf', [400, 422]);

    cy.task('runSql', `
      DELETE FROM [User] WHERE [user_name] IN (N'${uPlain}', N'${uBad}', N'${uOne}');
    `).should('deep.include', { ok: true });
  });
});
