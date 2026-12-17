const API_BASE = 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MGR_USER = `e2e_pr_mgr_${SUFFIX}`;
const MEM_USER = `e2e_pr_mem_${SUFFIX}`;
const LONG_REVIEW_MD =
  '## Summary\nDelivered all sprint deliverables cleanly on schedule with thorough unit and integration test coverage.';

function loginAs(username) {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(TEST_PASS, { log: false });
  cy.contains('button', /^Log in$/).click();
  cy.location('pathname', { timeout: 15000 }).should('not.eq', '/login');
}

describe('System Test (Cypress): Performance Review', () => {
  let mgrToken = '';
  let mgrId = 0;
  let memToken = '';
  let memId = 0;
  let createdCycleId = '';

  before(() => {
    cy.request('POST', `${API_BASE}/auth/register`, {
      username: MGR_USER,
      password: TEST_PASS,
      full_name: 'Review Manager',
    });
    cy.request('POST', `${API_BASE}/auth/register`, {
      username: MEM_USER,
      password: TEST_PASS,
      full_name: 'Review Member',
    });

    cy.task(
      'runSql',
      `
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
      SELECT 1, u.[id], N'e2e_pr_mgr_acc_${SUFFIX}', 1, 1 FROM [User] u WHERE u.[user_name] = N'${MGR_USER}';
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
      SELECT 1, u.[id], N'e2e_pr_mem_acc_${SUFFIX}', 2, 1 FROM [User] u WHERE u.[user_name] = N'${MEM_USER}';
      `,
    ).should('deep.include', { ok: true });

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
    cy.task(
      'runSql',
      `
      IF '${createdCycleId}' <> ''
      BEGIN
        DELETE FROM [Performance_Cycle_Reminder] WHERE [cycle_id] = '${createdCycleId}';
        DELETE FROM [Performance_Cycle] WHERE [id] = '${createdCycleId}';
      END
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}'));
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}'));
      DELETE FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}');
      `,
    );
  });

  it('UI E2E: Manager views cycles, opens Tracking/Calibration, and opens Create Review Cycle modal', () => {
    loginAs(MGR_USER);
    cy.visit('/performance-review');

    cy.contains('button', /Create Review Cycle/i).should('be.visible');
    cy.contains(/Q3 2026 Performance Review|Test Cycle/i).should('be.visible');
    cy.screenshot('pr-01-manager-overview');

    cy.contains('button', /^(Track|Review|Calibrate)$/i).first().click();
    cy.contains(/Cycle Tracking & Calibration/i).should('be.visible');
    cy.screenshot('pr-02-manager-tracking');

    cy.contains('button', /Return to cycle overview/i).click();
    cy.contains('button', /Create Review Cycle/i).click();

    cy.get('[role="dialog"]')
      .should('be.visible')
      .within(() => {
        cy.get('input[type="text"]').first().clear().type(`Cypress Cycle ${SUFFIX}`);
      });
    cy.screenshot('pr-03-create-cycle-modal');
    cy.get('body').type('{esc}');
  });

  it('UI E2E: Member does NOT see Manager-only Create Review Cycle button (RBAC)', () => {
    loginAs(MEM_USER);
    cy.visit('/performance-review');

    cy.contains('h1', /Performance review/i).should('be.visible');
    cy.contains('button', /Create Review Cycle/i).should('not.exist');
    cy.screenshot('pr-04-member-rbac');
  });

  it('E2E API + SQL: Full cycle lifecycle (create -> review -> calibrate -> complete -> export RBAC -> delete)', () => {
    const today = new Date();
    const startDate = new Date(today.getTime() - 14 * 86400_000).toISOString().slice(0, 10);
    const endDate = today.toISOString().slice(0, 10);
    const deadline = new Date(today.getTime() + 3 * 86400_000)
      .toISOString()
      .replace(/\.\d+Z$/, 'Z');
    const mgrBase = `${API_BASE}/${mgrId}/projects/1/performance-cycles`;
    const memBase = `${API_BASE}/${memId}/projects/1/performance-cycles`;
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };
    const memAuth = { Authorization: `Bearer ${memToken}` };

    cy.request({
      method: 'POST',
      url: memBase,
      headers: memAuth,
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

    cy.request({
      method: 'POST',
      url: mgrBase,
      headers: mgrAuth,
      body: {
        name: `Cypress E2E Cycle ${SUFFIX}`,
        preset: 'custom',
        startDate,
        endDate,
        deadline,
        assignments: [{ revieweeId: String(memId), peerIds: [], excluded: false }],
      },
    }).then((res) => {
      expect(res.status).to.eq(201);
      expect(res.body.status).to.eq('peer_reviewing');
      createdCycleId = res.body.id;

      cy.request({
        method: 'PUT',
        url: `${memBase}/${createdCycleId}/reviews/self`,
        headers: memAuth,
        body: { targetUserId: String(memId), kind: 'self', markdown: 'Too short', submit: true },
        failOnStatusCode: false,
      })
        .its('status')
        .should('eq', 422);

      cy.request({
        method: 'PUT',
        url: `${memBase}/${createdCycleId}/reviews/self`,
        headers: memAuth,
        body: { targetUserId: String(memId), kind: 'self', markdown: LONG_REVIEW_MD, submit: true },
      })
        .its('status')
        .should('eq', 200);

      cy.request({
        method: 'POST',
        url: `${mgrBase}/${createdCycleId}/skip-pending`,
        headers: mgrAuth,
        body: { reviewerIds: [] },
        failOnStatusCode: false,
      })
        .its('status')
        .should('be.oneOf', [200, 409]);

      cy.request({
        method: 'POST',
        url: `${mgrBase}/${createdCycleId}/reviewees/${memId}/publish`,
        headers: mgrAuth,
        body: { rating: 5, markdown: LONG_REVIEW_MD },
      })
        .its('status')
        .should('eq', 200);

      cy.request({
        method: 'POST',
        url: `${mgrBase}/${createdCycleId}/complete`,
        headers: mgrAuth,
      }).then((comp) => {
        expect(comp.status).to.eq(200);
        expect(comp.body.status).to.eq('completed');
      });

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

      cy.request({
        method: 'DELETE',
        url: `${mgrBase}/${createdCycleId}`,
        headers: mgrAuth,
      })
        .its('status')
        .should('eq', 200);

      cy.task(
        'runSqlRows',
        `SELECT COUNT(*) FROM [Performance_Cycle] WHERE [id] = '${createdCycleId}';`,
      ).then((result) => {
        expect(result.ok).to.eq(true);
        expect(result.rows[0][0]).to.eq(0);
        createdCycleId = '';
      });
    });
  });
});
