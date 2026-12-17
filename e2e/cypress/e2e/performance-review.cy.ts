describe('System Test (Cypress): Performance Review', () => {
  const apiBase = 'http://localhost:8000/api';
  const suffix = Math.random().toString(36).slice(2, 8);
  const mgrUser = `e2e_pr_mgr_${suffix}`;
  const memUser = `e2e_pr_mem_${suffix}`;
  const testPass = 'E2eTestPass123!';
  const longReviewMd =
    '## Summary\nDelivered all sprint deliverables cleanly on schedule with thorough unit and integration test coverage.';

  let mgrToken = '';
  let memToken = '';
  let mgrId = 0;
  let memId = 0;
  let createdCycleId = '';

  before(() => {
    cy.request('POST', `${apiBase}/auth/register`, {
      username: mgrUser,
      password: testPass,
      full_name: 'Review Manager',
    });
    cy.request('POST', `${apiBase}/auth/register`, {
      username: memUser,
      password: testPass,
      full_name: 'Review Member',
    });

    cy.task(
      'runSql',
      `
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
      SELECT 1, u.[id], N'e2e_pr_mgr_acc_${suffix}', 1, 1 FROM [User] u WHERE u.[user_name] = N'${mgrUser}';
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
      SELECT 1, u.[id], N'e2e_pr_mem_acc_${suffix}', 2, 1 FROM [User] u WHERE u.[user_name] = N'${memUser}';
      `,
    );

    cy.request('POST', `${apiBase}/auth/login`, {
      username: mgrUser,
      password: testPass,
    }).then((res) => {
      mgrToken = res.body.token;
      mgrId = res.body.user.id;
    });

    cy.request('POST', `${apiBase}/auth/login`, {
      username: memUser,
      password: testPass,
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
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${mgrUser}', N'${memUser}'));
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${mgrUser}', N'${memUser}'));
      DELETE FROM [User] WHERE [user_name] IN (N'${mgrUser}', N'${memUser}');
      `,
    );
  });

  it('UI E2E: Manager views cycles, opens Tracking/Calibration, and opens Create Review Cycle modal', () => {
    cy.loginAs(mgrUser, testPass);
    cy.visit('/performance-review');

    cy.contains('button', /Create Review Cycle/i).should('be.visible');
    cy.contains(/Q3 2026 Performance Review|Test Cycle/i).should('be.visible');
    cy.screenshot('pr-01-manager-overview');

    cy.contains('button', /^(Track|Review|Calibrate)$/i).first().click();
    cy.contains(/Cycle Tracking & Calibration/i).should('be.visible');
    cy.screenshot('pr-02-manager-tracking');

    cy.contains('button', /Return to cycle overview/i).click();
    cy.contains('button', /Create Review Cycle/i).click();

    cy.get('[role="dialog"]').should('be.visible').within(() => {
      cy.get('input[type="text"]').first().clear().type(`Cypress Cycle ${suffix}`);
    });
    cy.screenshot('pr-03-create-cycle-modal');
    cy.get('body').type('{esc}');
  });

  it('UI E2E: Member does NOT see Manager-only Create Review Cycle button (RBAC)', () => {
    cy.loginAs(memUser, testPass);
    cy.visit('/performance-review');

    cy.contains('h1', /Performance review/i).should('be.visible');
    cy.contains('button', /Create Review Cycle/i).should('not.exist');
    cy.screenshot('pr-04-member-rbac');
  });

  it('E2E API + SQL: Full cycle lifecycle (create -> review -> calibrate -> complete -> export RBAC -> delete)', () => {
    const today = new Date();
    const startDate = new Date(today.getTime() - 14 * 86400_000).toISOString().slice(0, 10);
    const endDate = today.toISOString().slice(0, 10);
    const deadline = new Date(today.getTime() + 3 * 86400_000).toISOString().replace(/\.\d+Z$/, 'Z');
    const base = `${apiBase}/projects/1/performance-cycles`;
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };
    const memAuth = { Authorization: `Bearer ${memToken}` };

    // Non-manager create rejected with 403
    cy.request({
      method: 'POST',
      url: base,
      headers: memAuth,
      body: {
        name: `Blocked ${suffix}`,
        preset: 'custom',
        startDate,
        endDate,
        deadline,
        assignments: [{ revieweeId: String(memId), peerIds: [], excluded: false }],
      },
      failOnStatusCode: false,
    }).its('status').should('eq', 403);

    // Manager creates cycle -> 201
    cy.request({
      method: 'POST',
      url: base,
      headers: mgrAuth,
      body: {
        name: `Cypress E2E Cycle ${suffix}`,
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

      // Short review (< 50 non-ws chars) rejected with 422
      cy.request({
        method: 'PUT',
        url: `${base}/${createdCycleId}/reviews/self`,
        headers: memAuth,
        body: { targetUserId: String(memId), kind: 'self', markdown: 'Too short', submit: true },
        failOnStatusCode: false,
      }).its('status').should('eq', 422);

      // Member submits valid self-review -> 200
      cy.request({
        method: 'PUT',
        url: `${base}/${createdCycleId}/reviews/self`,
        headers: memAuth,
        body: { targetUserId: String(memId), kind: 'self', markdown: longReviewMd, submit: true },
      }).its('status').should('eq', 200);

      // Transition to manager_reviewing via skip-pending
      cy.request({
        method: 'POST',
        url: `${base}/${createdCycleId}/skip-pending`,
        headers: mgrAuth,
        body: { reviewerIds: [] },
        failOnStatusCode: false,
      }).its('status').should('be.oneOf', [200, 409]);

      // Manager publishes final review & completes cycle
      cy.request({
        method: 'POST',
        url: `${base}/${createdCycleId}/reviewees/${memId}/publish`,
        headers: mgrAuth,
        body: { rating: 5, markdown: longReviewMd },
      }).its('status').should('eq', 200);

      cy.request({
        method: 'POST',
        url: `${base}/${createdCycleId}/complete`,
        headers: mgrAuth,
      }).then((comp) => {
        expect(comp.status).to.eq(200);
        expect(comp.body.status).to.eq('completed');
      });

      // Export RBAC: Member 403, Manager 200 (Markdown)
      cy.request({
        url: `${base}/${createdCycleId}/reviewees/${memId}/export?format=markdown`,
        headers: memAuth,
        failOnStatusCode: false,
      }).its('status').should('eq', 403);

      cy.request({
        url: `${base}/${createdCycleId}/reviewees/${memId}/export?format=markdown`,
        headers: mgrAuth,
      }).then((exp) => {
        expect(exp.status).to.eq(200);
        expect(exp.body).to.include('Performance Review Report');
      });

      // Manager deletes cycle -> 200 & cascades in SQL
      cy.request({
        method: 'DELETE',
        url: `${base}/${createdCycleId}`,
        headers: mgrAuth,
      }).its('status').should('eq', 200);

      cy.task(
        'runSql',
        `SELECT COUNT(*) FROM [Performance_Cycle] WHERE [id] = '${createdCycleId}';`,
      ).then((out) => {
        expect((out as string).split('\n')[0].trim()).to.eq('0');
        createdCycleId = '';
      });
    });
  });
});
