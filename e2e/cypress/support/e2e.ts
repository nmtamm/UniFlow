declare global {
  namespace Cypress {
    interface Chainable {
      loginAs(username: string, password: string): Chainable<void>;
    }
  }
}

Cypress.Commands.add('loginAs', (username: string, password: string) => {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(password, { log: false });
  cy.contains('button', /^Log in$/).click();
  cy.location('pathname', { timeout: 15000 }).should('not.eq', '/login');
});

export {};
