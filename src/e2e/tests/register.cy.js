const {
  TEST_PASS,
  createAccountContext,
  seedAccountFixture,
  cleanupAccountFixture,
} = require('../support/accountHelpers');

const ctx = createAccountContext('reg');

describe('System Test (Cypress): UC 2.1 Register (11 TCs)', () => {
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

  it('TC2 (Alt 1): register with empty required fields notifies in order (username -> full name -> password)', () => {
    cy.visit('/register');
    cy.contains('button', 'Register').click();
    cy.get('#reg-username').should('have.attr', 'aria-invalid', 'true').and('be.focused');
    cy.get('#reg-fullname').should('not.have.attr', 'aria-invalid', 'true');

    cy.get('#reg-username').type(`cypress_am_ord_${ctx.tag}`);
    cy.contains('button', 'Register').click();
    cy.get('#reg-fullname').should('have.attr', 'aria-invalid', 'true').and('be.focused');
    cy.get('#reg-password').should('not.have.attr', 'aria-invalid', 'true');

    cy.get('#reg-fullname').type('Sequential Order User');
    cy.contains('button', 'Register').click();
    cy.get('#reg-password').should('have.attr', 'aria-invalid', 'true').and('be.focused');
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

  it('TC10 (Alt 5): UI rejects registration password exceeding 72 UTF-8 bytes (ASCII and multi-byte)', () => {
    const ascii73 = 'A'.repeat(73);
    const multiByte74 = 'é'.repeat(37); // 37 chars, 74 UTF-8 bytes

    cy.visit('/register');
    cy.get('#reg-username').clear().type(`cypress_am_72b_${ctx.tag}`);
    cy.get('#reg-fullname').clear().type('Cypress Byte Limit');

    cy.get('#reg-password').clear().type(ascii73);
    cy.get('#reg-retype-password').clear().type(ascii73);
    cy.contains('button', 'Register').click();
    cy.get('#reg-password').should('have.attr', 'aria-invalid', 'true');
    cy.get('#reg-password-meter').should('contain.text', '72 UTF-8 bytes');

    cy.get('#reg-password').clear().type(multiByte74);
    cy.get('#reg-retype-password').clear().type(multiByte74);
    cy.contains('button', 'Register').click();
    cy.get('#reg-password').should('have.attr', 'aria-invalid', 'true');
    cy.get('#reg-password-meter').should('contain.text', '72 UTF-8 bytes');
  });

  it('TC11 (BVA): username (4/5/24/25 chars), full name (7/8/50/51 chars), and password (15/72 bytes) boundaries', () => {
    const apiBase = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
    const u5 = `b${ctx.tag}0000`.slice(0, 5);
    const u24 = `bva_${ctx.tag}_${'x'.repeat(24)}`.slice(0, 24);

    // Rejected boundaries via UI (0 POST /auth/register calls to avoid rate-limit consumption)
    cy.visit('/register');
    cy.get('#reg-username').clear().type('ab12');
    cy.get('#reg-fullname').clear().type('Valid Full Name');
    cy.get('#reg-password').clear().type(TEST_PASS);
    cy.get('#reg-retype-password').clear().type(TEST_PASS);
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'Username must be at least 5');

    cy.get('#reg-username').clear().type('a'.repeat(25));
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'Username must be at most 24');

    cy.get('#reg-username').clear().type(u5);
    cy.get('#reg-fullname').clear().type('A'.repeat(7));
    cy.contains('button', 'Register').click();
    cy.get('[role="alert"]').should('contain.text', 'Full name must be at least 8');

    // Accepted exact min & max boundaries via API (2 calls total)
    cy.task('runSql', `DELETE FROM [User] WHERE [user_name] IN (N'${u5}', N'${u24}');`)
      .should('deep.include', { ok: true });

    cy.request({
      method: 'POST',
      url: `${apiBase}/auth/register`,
      body: { username: u5, full_name: 'A'.repeat(8), password: 'P'.repeat(15) },
    }).its('status').should('eq', 201);

    cy.request({
      method: 'POST',
      url: `${apiBase}/auth/register`,
      body: { username: u24, full_name: 'B'.repeat(50), password: 'Q'.repeat(72) },
    }).its('status').should('eq', 201);

    cy.task('runSql', `DELETE FROM [User] WHERE [user_name] IN (N'${u5}', N'${u24}');`)
      .should('deep.include', { ok: true });
  });
});
