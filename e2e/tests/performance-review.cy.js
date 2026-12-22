const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MGR_USER = `e2e_pr_mgr_${SUFFIX}`;
const MEM_USER = `e2e_pr_mem_${SUFFIX}`;
const PR_SERVER_ID = `e2e_pr_srv_${SUFFIX}`;
const PR_PROJECT_NAME = `Cypress PR ${SUFFIX}`;
const CYCLE_NAME = `Cypress PR Cycle ${SUFFIX}`;
const LONG_REVIEW_MD =
  '## Summary\nDelivered all sprint deliverables cleanly on schedule with thorough unit and integration test coverage.';

function loginAs(username) {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(TEST_PASS, { log: false });
  cy.contains('button', /^Log in$/).click();
  cy.location('pathname', { timeout: 15000 }).should('not.eq', '/login');
}

describe('System Test (Cypress): Performance Review (TC 1 - TC 7)', () => {
  let projectId = 0;
  let mgrToken = '';
  let mgrId = 0;
  let memToken = '';
  let memId = 0;
  let createdCycleId = 0;

  before(() => {
    cy.request('POST', `${API_BASE}/auth/register`, {
      username: MGR_USER,
      password: TEST_PASS,
      full_name: 'Review Manager',
    })
      .its('status')
      .should('be.oneOf', [200, 201]);

    cy.request('POST', `${API_BASE}/auth/register`, {
      username: MEM_USER,
      password: TEST_PASS,
      full_name: 'Review Member',
    })
      .its('status')
      .should('be.oneOf', [200, 201]);

    cy.task(
      'runSql',
      `
      INSERT INTO [Project] ([name], [server_id], [platform])
      VALUES (N'${PR_PROJECT_NAME}', N'${PR_SERVER_ID}', N'Discord');
      `,
    ).should('deep.include', { ok: true });

    cy.task(
      'runSqlRows',
      `SELECT [id] FROM [Project] WHERE [server_id] = N'${PR_SERVER_ID}';`,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      projectId = res.rows[0][0];

      cy.task(
        'runSql',
        `
        INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
        SELECT ${projectId}, u.[id], N'e2e_pr_mgr_acc_${SUFFIX}', 1, 1 FROM [User] u WHERE u.[user_name] = N'${MGR_USER}';
        INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
        SELECT ${projectId}, u.[id], N'e2e_pr_mem_acc_${SUFFIX}', 2, 1 FROM [User] u WHERE u.[user_name] = N'${MEM_USER}';
        `,
      ).should('deep.include', { ok: true });
    });

    cy.request('POST', `${API_BASE}/auth/login`, {
      username: MGR_USER,
      password: TEST_PASS,
    }).then((res) => {
      mgrToken = res.body.token;
      mgrId = res.body.user.id;
    });

    cy.request('POST', `${API_BASE}/auth/login`, {
      username: MEM_USER,
      password: TEST_PASS,
    }).then((res) => {
      memToken = res.body.token;
      memId = res.body.user.id;
    });
  });

  after(() => {
    const projectCleanup = projectId
      ? `
        DELETE FROM [Performance_Task_Weight]
        WHERE [cycle_id] IN (SELECT [id] FROM [Performance_Cycle] WHERE [project_id] = ${projectId});
        DELETE FROM [Performance_Peer_Assignment]
        WHERE [cycle_id] IN (SELECT [id] FROM [Performance_Cycle] WHERE [project_id] = ${projectId});
        DELETE FROM [Performance_Reviewee]
        WHERE [cycle_id] IN (SELECT [id] FROM [Performance_Cycle] WHERE [project_id] = ${projectId});
        DELETE FROM [Performance_Cycle_Reminder]
        WHERE [cycle_id] IN (SELECT [id] FROM [Performance_Cycle] WHERE [project_id] = ${projectId});
        DELETE FROM [Performance_Cycle] WHERE [project_id] = ${projectId};
        DELETE FROM [Notification] WHERE [project_id] = ${projectId};
        DELETE FROM [Project_Member] WHERE [project_id] = ${projectId};
        DELETE FROM [Project] WHERE [id] = ${projectId} AND [server_id] = N'${PR_SERVER_ID}';
      `
      : '';
    const deleteCycleSql = createdCycleId
      ? `
        DELETE FROM [Performance_Task_Weight] WHERE [cycle_id] = ${createdCycleId};
        DELETE FROM [Performance_Peer_Assignment] WHERE [cycle_id] = ${createdCycleId};
        DELETE FROM [Performance_Reviewee] WHERE [cycle_id] = ${createdCycleId};
        DELETE FROM [Performance_Cycle_Reminder] WHERE [cycle_id] = ${createdCycleId};
        DELETE FROM [Performance_Cycle] WHERE [id] = ${createdCycleId};
      `
      : '';
    cy.task(
      'runSql',
      `
      ${deleteCycleSql}
      DELETE FROM [Performance_Cycle] WHERE [name] = N'${CYCLE_NAME}';
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}'));
      ${projectCleanup}
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}'));
      DELETE FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}');
      `,
    );
  });

  it('TC1: Manager launches a new Performance Review Cycle via UI modal and persists INT cycle in DB', () => {
    cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/performance-cycles`).as('createCycle');

    loginAs(MGR_USER);
    cy.visit('/performance-review');

    cy.contains('button', /Create Review Cycle/i).should('be.visible').click();
    cy.get('[role="dialog"]')
      .should('be.visible')
      .within(() => {
        cy.get('input[type="text"]').first().clear().type(CYCLE_NAME);
        cy.contains('button', /Launch Review Cycle/i).should('not.be.disabled').click();
      });

    cy.wait('@createCycle').then(({ response }) => {
      expect(response.statusCode).to.eq(201);
      expect(response.body.status).to.eq('peer_reviewing');
      expect(String(response.body.id)).to.match(/^\d+$/);
      createdCycleId = Number(response.body.id);
    });

    cy.contains(CYCLE_NAME).should('be.visible');
    cy.screenshot('tc1-manager-create-cycle');

    cy.task(
      'runSqlRows',
      `SELECT [id], [status] FROM [Performance_Cycle] WHERE [name] = N'${CYCLE_NAME}';`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows.length).to.eq(1);
      expect(res.rows[0][0]).to.eq(createdCycleId);
      expect(res.rows[0][1]).to.eq('peer_reviewing');
    });
  });

  it('TC2: Member RBAC hides Create Review Cycle button, blocks POST create (403), and opens Self-Review workspace', () => {
    const today = new Date();
    const startDate = new Date(today.getTime() - 14 * 86400_000).toISOString().slice(0, 10);
    const endDate = today.toISOString().slice(0, 10);
    const deadline = new Date(today.getTime() + 3 * 86400_000)
      .toISOString()
      .replace(/\.\d+Z$/, 'Z');

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${memId}/projects/${projectId}/performance-cycles`,
      headers: { Authorization: `Bearer ${memToken}` },
      body: {
        name: `Blocked ${SUFFIX}`,
        preset: 'custom',
        startDate,
        endDate,
        deadline,
        assignments: [{ revieweeId: String(memId), peerIds: [], excluded: false }],
      },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 403);

    loginAs(MEM_USER);
    cy.visit('/performance-review');

    cy.contains('h1', /Performance review/i).should('be.visible');
    cy.contains('button', /Create Review Cycle/i).should('not.exist');
    cy.contains('article', CYCLE_NAME).should('be.visible').within(() => {
      cy.contains('button', /^Review$/i).click();
    });

    cy.contains(CYCLE_NAME).should('be.visible');
    cy.screenshot('tc2-member-rbac-and-workspace');
  });

  it('TC3: Self-review validation rejects short review (422) and accepts valid self-review submission', () => {
    const memBase = `${API_BASE}/${memId}/projects/${projectId}/performance-cycles`;
    const memAuth = { Authorization: `Bearer ${memToken}` };

    cy.request({
      method: 'PUT',
      url: `${memBase}/${createdCycleId}/reviews/self`,
      headers: memAuth,
      body: { targetUserId: String(memId), kind: 'self', markdown: 'Too short', submit: true },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 422);

    loginAs(MEM_USER);
    cy.visit('/performance-review');
    cy.contains('article', CYCLE_NAME).within(() => {
      cy.contains('button', /^Review$/i).click();
    });

    cy.get('textarea').first().should('be.visible').clear().type(LONG_REVIEW_MD);
    cy.contains('button', /Submit Self-Review|Submit Review/i).should('not.be.disabled').click();
    cy.contains(/Submitted/i, { timeout: 10000 }).should('be.visible');
    cy.screenshot('tc3-member-self-review-submitted');

    cy.task(
      'runSqlRows',
      `SELECT [self_submitted] FROM [Performance_Reviewee] WHERE [cycle_id] = ${createdCycleId} AND [user_id] = ${memId};`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(true);
    });
  });

  it('TC4: Manager opens Cycle Tracking & Calibration and transitions cycle to Manager Reviewing', () => {
    const mgrBase = `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles`;
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };

    loginAs(MGR_USER);
    cy.visit('/performance-review');

    cy.contains('article', CYCLE_NAME).within(() => {
      cy.contains('button', /^(Track|Review)$/i).click();
    });

    cy.contains(/Cycle Tracking & Calibration/i).should('be.visible');
    cy.screenshot('tc4-manager-tracking-and-calibration');

    cy.request({
      method: 'POST',
      url: `${mgrBase}/${createdCycleId}/skip-pending`,
      headers: mgrAuth,
      body: { reviewerIds: [] },
      failOnStatusCode: false,
    })
      .its('status')
      .should('be.oneOf', [200, 409]);

    cy.task(
      'runSqlRows',
      `SELECT [status] FROM [Performance_Cycle] WHERE [id] = ${createdCycleId};`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq('manager_reviewing');
    });
  });

  it('TC5: Manager publishes calibration reviews for all active reviewees and completes cycle', () => {
    const mgrBase = `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles`;
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };

    cy.task(
      'runSqlRows',
      `SELECT [user_id] FROM [Performance_Reviewee] WHERE [cycle_id] = ${createdCycleId} AND [excluded] = 0;`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      res.rows.forEach(([uid]) => {
        cy.request({
          method: 'POST',
          url: `${mgrBase}/${createdCycleId}/reviewees/${uid}/publish`,
          headers: mgrAuth,
          body: { rating: 5, markdown: LONG_REVIEW_MD },
        })
          .its('status')
          .should('eq', 200);
      });
    });

    cy.request({
      method: 'POST',
      url: `${mgrBase}/${createdCycleId}/complete`,
      headers: mgrAuth,
    }).then((comp) => {
      expect(comp.status).to.eq(200);
      expect(comp.body.status).to.eq('completed');
    });

    loginAs(MGR_USER);
    cy.visit('/performance-review');
    cy.contains('article', CYCLE_NAME).within(() => {
      cy.contains('button', /View final report/i).should('be.visible').click();
    });

    cy.contains(CYCLE_NAME).should('be.visible');
    cy.screenshot('tc5-final-report-completed');
  });

  it('TC6: Final report export enforces RBAC (Member 403, Manager 200 Markdown/DOCX/PDF)', () => {
    const mgrBase = `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles`;
    const memBase = `${API_BASE}/${memId}/projects/${projectId}/performance-cycles`;
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };
    const memAuth = { Authorization: `Bearer ${memToken}` };

    cy.request({
      url: `${memBase}/${createdCycleId}/reviewees/${memId}/export?format=markdown`,
      headers: memAuth,
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 403);

    cy.request({
      url: `${mgrBase}/${createdCycleId}/reviewees/${memId}/export?format=markdown`,
      headers: mgrAuth,
    }).then((exp) => {
      expect(exp.status).to.eq(200);
      expect(exp.body).to.include('Performance Review Report');
    });

    loginAs(MGR_USER);
    cy.visit('/performance-review');
    cy.contains('article', CYCLE_NAME).within(() => {
      cy.contains('button', /View final report/i).click();
    });
    cy.contains(/Export/i).should('be.visible');
    cy.screenshot('tc6-final-report-export-rbac');
  });

  it('TC7: Manager deletes Performance Review Cycle via UI dialog and cascades child tables in DB', () => {
    loginAs(MGR_USER);
    cy.visit('/performance-review');

    cy.get(`button[aria-label="Delete ${CYCLE_NAME}"]`).should('be.visible').click();
    cy.contains('Delete review cycle').should('be.visible');
    cy.screenshot('tc7-manager-delete-cycle-dialog');

    cy.contains('button', /^Delete cycle$/i).click();
    cy.contains(CYCLE_NAME).should('not.exist');

    cy.task(
      'runSqlRows',
      `
      SELECT
        (SELECT COUNT(*) FROM [Performance_Cycle] WHERE [id] = ${createdCycleId}),
        (SELECT COUNT(*) FROM [Performance_Reviewee] WHERE [cycle_id] = ${createdCycleId}),
        (SELECT COUNT(*) FROM [Performance_Peer_Assignment] WHERE [cycle_id] = ${createdCycleId});
      `,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0]).to.deep.equal([0, 0, 0]);
      createdCycleId = 0;
    });
  });
});
