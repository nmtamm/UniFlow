const {
  createManualTaskContext,
  seedManualTaskProject,
  cleanupManualTaskProject,
  loginAs,
  getLoggedInSession,
} = require('../support/manualTaskHelpers');

const ctx = createManualTaskContext('delproj');

describe('System Test (Cypress): UC 2.12 Delete Project (5 TCs)', () => {
  before(() => {
    seedManualTaskProject(ctx);
  });

  after(() => {
    cleanupManualTaskProject(ctx);
  });

  beforeEach(() => {
    loginAs(ctx.MANAGER);
    cy.visit('/project-settings');
    cy.get('#project-name').should('have.value', ctx.MT_PROJECT_NAME);
  });

  it('TC1 (Basic Flow — Real Non-Stubbed UI Deletion + DB Verification)', () => {
    const disposableName = `DeleteTarget_${ctx.tag}`;
    const disposableSrv = `e2e_dp_real_${ctx.tag}`;

    getLoggedInSession().then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };

      cy.request({
        method: 'POST',
        url: `${ctx.API_BASE}/${mgrId}/projects`,
        headers: mgrAuth,
        qs: { name: disposableName, server_id: disposableSrv, platform: 'Discord' },
        body: {
          members: [
            { user_name: ctx.MANAGER, messaging_account_id: `dp_mgr_${ctx.tag}`, role: 1 },
          ],
        },
      })
        .its('status')
        .should('be.oneOf', [200, 201]);

      cy.task(
        'runSqlRows',
        `SELECT [id] FROM [Project] WHERE [server_id] = N'${disposableSrv}';`,
      ).then((res) => {
        expect(res.ok, res.error).to.eq(true);
        const disposablePid = res.rows[0][0];

        cy.visit('/project-settings');
        cy.get('button.switcher-btn').should('be.visible').click();
        cy.contains('button', disposableName, { timeout: 10_000 }).click();
        cy.get('#project-name').should('have.value', disposableName);

        cy.intercept('DELETE', `**/api/${mgrId}/projects/${disposablePid}`).as('realDelete');
        cy.contains('button', 'Delete project').click();
        cy.get('#delete-project-name').clear().type(disposableName);
        cy.contains('button', 'Delete permanently').should('be.enabled').click();
        cy.wait('@realDelete').its('response.statusCode').should('eq', 204);
        cy.location('pathname').should('eq', '/dashboard');

        cy.task(
          'runSqlRows',
          `
          SELECT
            (SELECT COUNT(*) FROM [Project] WHERE [id] = ${disposablePid}),
            (SELECT COUNT(*) FROM [Project_Member] WHERE [project_id] = ${disposablePid});
          `,
        ).then((chk) => {
          expect(chk.ok).to.eq(true);
          expect(chk.rows[0]).to.deep.equal([0, 0]);
        });
      });
    });
  });

  it('TC2 (Alt 1 — Exact Name Match): blocks wrong text, wrong case, and extra spaces', () => {
    cy.contains('button', 'Delete project').click();

    cy.get('#delete-project-name').type('wrong project');
    cy.contains('button', 'Delete permanently').should('be.disabled');

    cy.get('#delete-project-name').clear().type(ctx.MT_PROJECT_NAME.toLowerCase());
    cy.contains('button', 'Delete permanently').should('be.disabled');

    cy.get('#delete-project-name').clear().type(ctx.MT_PROJECT_NAME.replace(' ', '  '));
    cy.contains('button', 'Delete permanently').should('be.disabled');

    cy.get('#delete-project-name').clear().type(ctx.MT_PROJECT_NAME);
    cy.contains('button', 'Delete permanently').should('be.enabled');
    cy.contains('button', 'Keep this project').click();
  });

  it('TC3 (Cancel Flow): cancelling deletion preserves project in UI and DB', () => {
    cy.contains('button', 'Delete project').click();
    cy.get('#delete-project-name').clear().type(ctx.MT_PROJECT_NAME);
    cy.contains('button', 'Delete permanently').should('be.enabled');
    cy.contains('button', 'Keep this project').click();

    cy.get('#delete-project-name').should('not.exist');
    cy.reload();
    cy.get('#project-name').should('have.value', ctx.MT_PROJECT_NAME);

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Project] WHERE [id] = ${ctx.projectId};`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(1);
    });
  });

  it('TC4 (Error Recovery): retains confirmation after 409 error and redirects on retry', () => {
    const url = `**/projects/${ctx.projectId}`;
    cy.intercept('DELETE', url, { statusCode: 204 }).as('deleted');
    cy.intercept(
      { method: 'DELETE', url, times: 1 },
      { statusCode: 409, body: { detail: 'Project is busy' } },
    );

    cy.contains('button', 'Delete project').click();
    cy.get('#delete-project-name').type(ctx.MT_PROJECT_NAME);
    cy.contains('button', 'Delete permanently').click();
    cy.contains('[role="alert"]', 'Project is busy').should('be.visible');
    cy.get('#delete-project-name').should('have.value', ctx.MT_PROJECT_NAME);
    cy.contains('button', 'Delete permanently').click();
    cy.wait('@deleted');
    cy.location('pathname').should('eq', '/dashboard');
  });

  it('TC5 (API RBAC & Error Guards): rejects unauth (401), member (403), mismatch (403), and missing (404)', () => {
    getLoggedInSession().then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };

      cy.request({
        method: 'DELETE',
        url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}`,
        failOnStatusCode: false,
      })
        .its('status')
        .should('eq', 401);

      cy.request({
        method: 'DELETE',
        url: `${ctx.API_BASE}/${mgrId + 1000}/projects/${ctx.projectId}`,
        headers: mgrAuth,
        failOnStatusCode: false,
      })
        .its('status')
        .should('eq', 403);

      cy.request({
        method: 'DELETE',
        url: `${ctx.API_BASE}/${mgrId}/projects/999999`,
        headers: mgrAuth,
        failOnStatusCode: false,
      })
        .its('status')
        .should('eq', 404);

      cy.request('POST', `${ctx.API_BASE}/auth/login`, {
        username: ctx.MEMBER,
        password: ctx.TEST_PASS,
      }).then((memLogin) => {
        cy.request({
          method: 'DELETE',
          url: `${ctx.API_BASE}/${memLogin.body.user.id}/projects/${ctx.projectId}`,
          headers: { Authorization: `Bearer ${memLogin.body.token}` },
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 403);
      });
    });
  });
});
