const {
  createManualTaskContext,
  seedManualTaskProject,
  cleanupManualTaskProject,
  loginAs,
  getLoggedInSession,
} = require('../support/manualTaskHelpers');

const ctx = createManualTaskContext('rmmem');

function ensureMemberAttached() {
  return cy
    .task(
      'runSql',
      `
      IF NOT EXISTS (
        SELECT 1 FROM [Project_Member] pm
        JOIN [User] u ON u.[id] = pm.[user_id]
        WHERE pm.[project_id] = ${ctx.projectId} AND u.[user_name] = N'${ctx.MEMBER}'
      )
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
      SELECT ${ctx.projectId}, u.[id], N'cypress_acc_${ctx.MEMBER}', 2, 1, 0
      FROM [User] u
      WHERE u.[user_name] = N'${ctx.MEMBER}';
      `,
    )
    .should('deep.include', { ok: true });
}

describe('System Test (Cypress): UC 2.11 Remove Project Members (5 TCs)', () => {
  before(() => {
    seedManualTaskProject(ctx);
  });

  after(() => {
    cleanupManualTaskProject(ctx);
  });

  beforeEach(() => {
    ensureMemberAttached();
    loginAs(ctx.MANAGER);
    cy.visit('/project-settings');
    cy.get('#project-name').should('have.value', ctx.MT_PROJECT_NAME);
  });

  it('TC1 (Basic Flow UI + DB): manager removes a member and DB removes membership', () => {
    cy.intercept('DELETE', `**/projects/${ctx.projectId}/members/*`).as('removeMember');

    cy.get('.team-remove').should('have.length', 1).click();
    cy.contains('[role="dialog"]', /Remove/i).should('be.visible');
    cy.contains('[role="dialog"] button', /^Remove$/).click();
    cy.wait('@removeMember').its('response.statusCode').should('eq', 204);

    cy.get('[role="dialog"]').should('not.exist');
    cy.reload();
    cy.contains('.team-list', 'Manager').should('exist');
    cy.get('.team-remove').should('not.exist');

    cy.task(
      'runSqlRows',
      `
      SELECT COUNT(*) FROM [Project_Member] pm
      JOIN [User] u ON u.[id] = pm.[user_id]
      WHERE pm.[project_id] = ${ctx.projectId} AND u.[user_name] = N'${ctx.MEMBER}';
      `,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(0);
    });
  });

  it('TC2 (Cancel Flow): cancelling removal dialog preserves membership in UI and DB', () => {
    cy.get('.team-remove').should('have.length', 1).click();
    cy.contains('[role="dialog"] button', 'Cancel').click();
    cy.get('[role="dialog"]').should('not.exist');
    cy.get('.team-remove').should('have.length', 1);

    cy.task(
      'runSqlRows',
      `
      SELECT COUNT(*) FROM [Project_Member] pm
      JOIN [User] u ON u.[id] = pm.[user_id]
      WHERE pm.[project_id] = ${ctx.projectId} AND u.[user_name] = N'${ctx.MEMBER}';
      `,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(1);
    });
  });

  it('TC3 (Error Recovery): handles 503 failure on removal and succeeds on retry', () => {
    const url = `**/projects/${ctx.projectId}/members/*`;
    cy.intercept('DELETE', url).as('removeMemberRetry');
    cy.intercept(
      { method: 'DELETE', url, times: 1 },
      { statusCode: 503, body: { detail: 'Please retry removal' } },
    ).as('failedRemoval');

    cy.get('.team-remove').should('have.length', 1).click();
    cy.contains('[role="dialog"] button', /^Remove$/).click();
    cy.wait('@failedRemoval');
    cy.get('[role="dialog"] [role="alert"]').should('be.visible');

    cy.contains('[role="dialog"] button', /^Remove$/).click();
    cy.wait('@removeMemberRetry').its('response.statusCode').should('eq', 204);
    cy.get('[role="dialog"]').should('not.exist');
  });

  it('TC4 (Task Access Revocation): removed member loses project task access and membership', () => {
    cy.request('POST', `${ctx.API_BASE}/auth/login`, {
      username: ctx.MEMBER,
      password: ctx.TEST_PASS,
    }).then((memLogin) => {
      const memId = memLogin.body.user.id;
      const memAuth = { Authorization: `Bearer ${memLogin.body.token}` };

      cy.task(
        'runSql',
        `
        INSERT INTO [Task] ([title], [description], [due_date], [status], [personal], [user_id], [project_id])
        VALUES (N'RM Member Task ${ctx.tag}', N'Cascade check', DATEADD(DAY, 5, GETUTCDATE()), N'to-do', 0, ${memId}, ${ctx.projectId});
        `,
      ).should('deep.include', { ok: true });

      cy.intercept('DELETE', `**/projects/${ctx.projectId}/members/${memId}`).as('removeTarget');
      cy.get('.team-remove').should('have.length', 1).click();
      cy.contains('[role="dialog"] button', /^Remove$/).click();
      cy.wait('@removeTarget').its('response.statusCode').should('eq', 204);

      cy.request({
        method: 'GET',
        url: `${ctx.API_BASE}/${memId}/projects/${ctx.projectId}/settings`,
        headers: memAuth,
        failOnStatusCode: false,
      })
        .its('status')
        .should('be.oneOf', [403, 404]);

      cy.task(
        'runSqlRows',
        `
        SELECT
          (SELECT COUNT(*) FROM [Project_Member] WHERE [project_id] = ${ctx.projectId} AND [user_id] = ${memId}),
          (SELECT COUNT(*) FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [user_id] = ${memId});
        `,
      ).then((res) => {
        expect(res.ok).to.eq(true);
        expect(res.rows[0][0]).to.eq(0);
        expect(res.rows[0][1]).to.eq(0);
      });
    });
  });

  it('TC5 (RBAC & Guardrails): blocks self-removal, member-initiated removal, unauth, and 404', () => {
    getLoggedInSession().then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };

      cy.request('POST', `${ctx.API_BASE}/auth/login`, {
        username: ctx.MEMBER,
        password: ctx.TEST_PASS,
      }).then((memLogin) => {
        const memId = memLogin.body.user.id;
        const memAuth = { Authorization: `Bearer ${memLogin.body.token}` };

        cy.request({
          method: 'DELETE',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/members/${mgrId}`,
          headers: mgrAuth,
          failOnStatusCode: false,
        })
          .its('status')
          .should('be.oneOf', [400, 403, 409]);

        cy.request({
          method: 'DELETE',
          url: `${ctx.API_BASE}/${memId}/projects/${ctx.projectId}/members/${mgrId}`,
          headers: memAuth,
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 403);

        cy.request({
          method: 'DELETE',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/members/999999`,
          headers: mgrAuth,
          failOnStatusCode: false,
        })
          .its('status')
          .should('be.oneOf', [400, 404]);

        cy.request({
          method: 'DELETE',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/members/${memId}`,
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 401);
      });
    });
  });
});
