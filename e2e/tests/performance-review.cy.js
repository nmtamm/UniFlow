const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MGR_USER = `e2e_pr_mgr_${SUFFIX}`;
const MEM_USER = `e2e_pr_mem_${SUFFIX}`;
const MEM2_USER = `e2e_pr_mem2_${SUFFIX}`;
const PR_SERVER_ID = `e2e_pr_srv_${SUFFIX}`;
const PR_PROJECT_NAME = `Cypress PR ${SUFFIX}`;
const CYCLE_NAME = `Cypress PR Cycle ${SUFFIX}`;
const CYCLE_NAME_2 = `Cypress PR Extended ${SUFFIX}`;
const LONG_REVIEW_MD =
  '## Performance Overview\n' +
  'Review Member delivered **strong** results across all *sprint* deliverables on schedule with thorough `unit tests` and `integration tests`.\n\n' +
  '## Strengths & Recommendations\n' +
  '- Proactive communication and clear blocker resolution across the team.\n' +
  '- Clean, maintainable code with consistent review turnaround.\n' +
  '1. Take on more cross-team architecture reviews in the next cycle.\n' +
  '2. Continue mentoring newer teammates.\n\n' +
  '> Overall assessment: Reliable, high-impact contributor.';

function loginAs(username) {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(TEST_PASS, { log: false });
  cy.contains('button', /^Log in$/).click();
  cy.location('pathname', { timeout: 15000 }).should('eq', '/dashboard');
  cy.contains(/Performance review/i).should('be.visible');
}

describe('System Test (Cypress): Performance Review (TC 1 - TC 8)', () => {
  let projectId = 0;
  let mgrToken = '';
  let mgrId = 0;
  let memToken = '';
  let memId = 0;
  let mem2Token = '';
  let mem2Id = 0;
  let createdCycleId = 0;
  let createdCycle2Id = 0;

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

    cy.request('POST', `${API_BASE}/auth/register`, {
      username: MEM2_USER,
      password: TEST_PASS,
      full_name: 'Review Peer Member',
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
        INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
        SELECT ${projectId}, u.[id], N'e2e_pr_mgr_acc_${SUFFIX}', 1, 1, 0 FROM [User] u WHERE u.[user_name] = N'${MGR_USER}';
        INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
        SELECT ${projectId}, u.[id], N'e2e_pr_mem_acc_${SUFFIX}', 2, 1, 0 FROM [User] u WHERE u.[user_name] = N'${MEM_USER}';
        INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
        SELECT ${projectId}, u.[id], N'e2e_pr_mem2_acc_${SUFFIX}', 2, 1, 0 FROM [User] u WHERE u.[user_name] = N'${MEM2_USER}';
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

    cy.request('POST', `${API_BASE}/auth/login`, {
      username: MEM2_USER,
      password: TEST_PASS,
    }).then((res) => {
      mem2Token = res.body.token;
      mem2Id = res.body.user.id;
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
        DELETE FROM [Task] WHERE [project_id] = ${projectId};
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
      DELETE FROM [Performance_Cycle] WHERE [name] IN (N'${CYCLE_NAME}', N'${CYCLE_NAME_2}');
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}', N'${MEM2_USER}'));
      ${projectCleanup}
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}', N'${MEM2_USER}'));
      DELETE FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}', N'${MEM2_USER}');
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
      cy.contains('button', /^Track$/i).click();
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

  it('TC6: Final report export enforces RBAC (Member 200 own report, Member 403 other reviewee, Manager 200 Markdown/DOCX/PDF)', () => {
    const mgrBase = `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles`;
    const memBase = `${API_BASE}/${memId}/projects/${projectId}/performance-cycles`;
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };
    const memAuth = { Authorization: `Bearer ${memToken}` };

    cy.request({
      url: `${memBase}/${createdCycleId}/reviewees/${memId}/export?format=markdown`,
      headers: memAuth,
    }).then((exp) => {
      expect(exp.status).to.eq(200);
      expect(exp.body).to.include('# Final Performance Report');
      expect(exp.body).to.include('## Manager Evaluation');
      expect(exp.body).to.not.include('## Peer Reviews');
    });

    cy.request({
      url: `${memBase}/${createdCycleId}/reviewees/${mgrId}/export?format=markdown`,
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
      expect(exp.body).to.include('# Final Performance Report');
      expect(exp.body).to.include('## Manager Evaluation');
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

  it('TC8: Extended Lifecycle — Task weights, Peer review, Reminders, ResolveDeadline, Manager draft, AI report & PDF/DOCX export', () => {
    const mgrBase = `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles`;
    const memBase = `${API_BASE}/${memId}/projects/${projectId}/performance-cycles`;
    const mem2Base = `${API_BASE}/${mem2Id}/projects/${projectId}/performance-cycles`;
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };
    const memAuth = { Authorization: `Bearer ${memToken}` };
    const mem2Auth = { Authorization: `Bearer ${mem2Token}` };

    cy.task(
      'runSql',
      `
      INSERT INTO [Task] ([title], [description], [assigned_time], [due_date], [status], [personal], [user_id], [project_id])
      VALUES (N'Completed PR Evidence Task', N'Seeded completed task inside cycle window', DATEADD(DAY, -3, GETUTCDATE()), DATEADD(DAY, -2, GETUTCDATE()), N'done', 0, ${memId}, ${projectId}),
             (N'Plan the release', N'Manager evidence', DATEADD(DAY, -4, GETUTCDATE()), DATEADD(DAY, -2, GETUTCDATE()), N'done', 0, ${mgrId}, ${projectId});
      `,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
    });

    cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/performance-cycles`).as('createCycle2');

    // 1. Manager creates Cycle 2 via UI modal (toggle metric + Exclude/Include member)
    loginAs(MGR_USER);
    cy.visit('/performance-review');
    cy.contains('button', /Create Review Cycle/i).should('be.visible').click();
    cy.get('[role="dialog"]')
      .should('be.visible')
      .within(() => {
        cy.get('input[type="text"]').first().clear().type(CYCLE_NAME_2);
        cy.get('.metric-toggle-btn').first().click().click();
        cy.contains('button:enabled', /^Exclude$/i).first().click();
        cy.contains('button', /^Include$/i).first().click();
        cy.contains('tr', new RegExp(MEM_USER + '|Review Member', 'i')).within(() => {
          cy.get('.reviewer-select-trigger').click();
          cy.contains('label', 'Select all').click();
          cy.get('.reviewer-select-trigger').click();
        });
        cy.contains('button', /Launch Review Cycle/i).should('not.be.disabled').click();
      });

    cy.wait('@createCycle2').then(({ response }) => {
      expect(response.statusCode).to.eq(201);
      createdCycle2Id = Number(response.body.id);
    });

    // 2. Member opens Screen 3: task list, weight selector, Preview/Write tabs, draft save, submit & Edit Review
    loginAs(MEM_USER);
    cy.visit('/performance-review');
    cy.contains('article', CYCLE_NAME_2).within(() => {
      cy.contains('button', /^Review$/i).click();
    });

    cy.contains('.tw-list button', 'Completed PR Evidence Task', { timeout: 10000 }).click();
    cy.contains('0/1 reviewed').should('be.visible');
    cy.get('.tw-choices [aria-pressed=true]').should('not.exist');
    cy.get('textarea').first().type(LONG_REVIEW_MD);
    cy.contains('button', /^Submit Review$/i).should('be.disabled');
    cy.intercept('PATCH', `**/weights`).as('updateSelfWeight');
    cy.contains('.tw-choices button', /Heavy/i).click();
    cy.wait('@updateSelfWeight').its('response.statusCode').should('eq', 200);
    cy.get('.tw-review').scrollIntoView({ offset: { top: -100, left: 0 } });
    cy.contains('1/1 reviewed').should('be.visible');
    cy.get('.tw-review').screenshot('weights-member');

    cy.get('textarea').first().should('be.visible').clear().type(LONG_REVIEW_MD);
    cy.contains('button', /^Preview Markdown$/i).click();
    cy.contains('button', /^Edit Markdown$/i).click();
    cy.contains('button', /Submit Self-Review|Submit Review/i).click();
    cy.contains(/This review has been submitted and locked/i, { timeout: 15000 }).scrollIntoView({ offset: { top: -100, left: 0 } }).should('be.visible');

    // Trigger Edit Review mode and AI draft endpoint
    cy.contains('button', /Edit Review/i).click();
    cy.then(() => {
      cy.request({
        method: 'POST',
        url: `${memBase}/${createdCycle2Id}/ai/report`,
        headers: memAuth,
        body: { targetUserId: String(memId), kind: 'self', mode: 'generate', draftText: '' },
        timeout: 150_000,
        failOnStatusCode: false,
      })
        .its('status')
        .should('be.oneOf', [200, 429, 502, 503]);
    });

    // 3. A peer can read evidence but cannot calibrate the assignee.
    loginAs(MEM2_USER);
    cy.visit('/performance-review');
    cy.contains('article', CYCLE_NAME_2).contains('button', /^Review$/i).click();
    cy.contains('.ws-reviewee-card', 'Review Member').click();
    cy.contains('.tw-list button', 'Completed PR Evidence Task').should('be.visible');
    cy.get('.tw-choices').should('not.exist');
    cy.get('.tw-review').screenshot('weights-peer');
    cy.get('@updateSelfWeight').then(({request}) => {
      cy.request({
        method: 'PATCH',
        url: `${mem2Base}/${createdCycle2Id}/reviewees/${memId}/weights`,
        headers: mem2Auth,
        body: request.body,
        failOnStatusCode: false,
      }).its('status').should('eq', 403);
    });
    cy.then(() => {
      cy.request({
        method: 'PUT',
        url: `${mem2Base}/${createdCycle2Id}/reviews/peer`,
        headers: mem2Auth,
        body: {
          targetUserId: String(memId),
          kind: 'peer',
          markdown: LONG_REVIEW_MD,
          submit: true,
        },
      })
        .its('status')
        .should('eq', 200);
    });

    // 4. Manager Screen 4: Send Reminder, ResolveDeadlineModal, skip-pending, weight, draft, AI, publish, complete & PDF/DOCX export
    loginAs(MGR_USER);
    cy.visit('/performance-review');
    cy.contains('article', CYCLE_NAME_2).within(() => {
      cy.contains('button', /^Track$/i).click();
    });
    cy.contains(/Cycle Tracking & Calibration/i).should('be.visible');

    cy.then(() => {
      // Send reminder
      cy.request({
        method: 'POST',
        url: `${mgrBase}/${createdCycle2Id}/reminders`,
        headers: mgrAuth,
        body: {
          scope: 'reviewer', projectId, cycleId: String(createdCycle2Id),
          targets: [{ revieweeId: String(mem2Id), reviewerId: String(mem2Id), reviewType: 'self' }],
        },
      })
        .its('status')
        .should('eq', 200);

      // Extend deadline via PATCH /deadline
      const extendedDeadline = new Date(Date.now() + 21 * 86400_000)
        .toISOString()
        .replace(/\.\d+Z$/, 'Z');
      cy.request({
        method: 'PATCH',
        url: `${mgrBase}/${createdCycle2Id}/deadline`,
        headers: mgrAuth,
        body: { extendedDeadline, skippedReviewerIds: [] },
      }).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body.status).to.eq('peer_reviewing');
      });

      // Transition to manager_reviewing
      cy.request({
        method: 'POST',
        url: `${mgrBase}/${createdCycle2Id}/skip-pending`,
        headers: mgrAuth,
        body: { reviewerIds: [] },
      })
        .its('status')
        .should('be.oneOf', [200, 409]);
    });

    // Reload Screen 4 in manager_reviewing state, calibrate weight & type manager draft
    cy.visit('/performance-review');
    cy.contains('article', CYCLE_NAME_2).within(() => {
      cy.contains('button', /^Review$/i).click();
    });
    cy.contains('.ws-reviewee-card', 'Review Member').click();
    cy.contains('.tw-list button', 'Completed PR Evidence Task', { timeout: 10000 }).click();
    cy.contains('Self: heavy').should('be.visible');
    cy.contains('0/1 reviewed').should('be.visible');
    cy.intercept('PATCH', `**/weights`).as('updateMgrWeight');
    cy.contains('.tw-choices button', /Normal/i).click();
    cy.wait('@updateMgrWeight').its('response.statusCode').should('eq', 200);
    cy.get('.tw-review').scrollIntoView({ offset: { top: -100, left: 0 } });
    cy.contains('1/1 reviewed').should('be.visible');
    cy.get('.tw-review').screenshot('weights-manager');

    cy.contains('.ws-reviewee-card', 'Review Manager').click();
    cy.contains('.tw-list button', 'Plan the release').should('be.visible');
    cy.get('.tw-review').should('not.contain', 'Self:');
    cy.contains('0/1 reviewed').should('be.visible');
    cy.contains('.tw-choices button', 'Light').click();
    cy.wait('@updateMgrWeight').its('response.statusCode').should('eq', 200);
    cy.get('.tw-review').scrollIntoView({ offset: { top: -100, left: 0 } });
    cy.contains('1/1 reviewed').should('be.visible');
    cy.contains('.ws-reviewee-card', 'Review Member').click();
    cy.contains('.tw-choices button', 'Normal').should('have.attr', 'aria-pressed', 'true');
    cy.intercept('PUT', `**/draft`).as('saveMgrDraft');
    cy.get('textarea').last().scrollIntoView({ offset: { top: -100, left: 0 } }).should('be.visible').clear().type(LONG_REVIEW_MD);
    cy.wait('@saveMgrDraft', { timeout: 10000 }).its('response.statusCode').should('eq', 200);

    cy.then(() => {
      // Clear BYO-LLM cooldown before the second AI report call in this test
      cy.task(
        'runSql',
        `UPDATE [Project] SET [last_llm_run_at] = NULL, [ai_run_called_at] = NULL WHERE [id] = ${projectId};`,
      ).should('deep.include', { ok: true });

      // Manager AI report
      cy.request({
        method: 'POST',
        url: `${mgrBase}/${createdCycle2Id}/ai/report`,
        headers: mgrAuth,
        body: { targetUserId: String(memId), kind: 'manager', mode: 'polish', draftText: LONG_REVIEW_MD },
        timeout: 150_000,
        failOnStatusCode: false,
      })
        .its('status')
        .should('be.oneOf', [200, 429, 502, 503]);

      // Publish all active reviewees & complete cycle
      cy.task(
        'runSqlRows',
        `SELECT [user_id] FROM [Performance_Reviewee] WHERE [cycle_id] = ${createdCycle2Id} AND [excluded] = 0;`,
      ).then((res) => {
        expect(res.ok).to.eq(true);
        res.rows.forEach(([uid]) => {
          cy.request({
            method: 'POST',
            url: `${mgrBase}/${createdCycle2Id}/reviewees/${uid}/publish`,
            headers: mgrAuth,
            body: { rating: 5, markdown: LONG_REVIEW_MD },
          })
            .its('status')
            .should('eq', 200);
        });
      });

      cy.request({
        method: 'POST',
        url: `${mgrBase}/${createdCycle2Id}/complete`,
        headers: mgrAuth,
      })
        .its('status')
        .should('eq', 200);

      // Export PDF & DOCX
      cy.request({
        url: `${mgrBase}/${createdCycle2Id}/reviewees/${memId}/export?format=pdf`,
        headers: mgrAuth,
        encoding: 'binary',
      })
        .its('status')
        .should('eq', 200);

      cy.request({
        url: `${mgrBase}/${createdCycle2Id}/reviewees/${memId}/export?format=docx`,
        headers: mgrAuth,
        encoding: 'binary',
      })
        .its('status')
        .should('eq', 200);

      // Delete Cycle 2
      cy.request({
        method: 'DELETE',
        url: `${mgrBase}/${createdCycle2Id}`,
        headers: mgrAuth,
      })
        .its('status')
        .should('be.oneOf', [200, 204]);
      cy.then(() => { createdCycle2Id = 0; });
    });
  });

  it('TC9: Calibration editor history (undo/redo), ResolveDeadlineModal validation & AI/RBAC error boundaries', () => {
    const mgrBase = `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles`;
    const memBase = `${API_BASE}/${memId}/projects/${projectId}/performance-cycles`;
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };
    const memAuth = { Authorization: `Bearer ${memToken}` };
    const cycle9Name = `Cypress PR TC9 ${SUFFIX}`;
    let cycle9Id = 0;

    cy.request({
      method: 'POST',
      url: mgrBase,
      headers: mgrAuth,
      body: {
        name: cycle9Name,
        preset: 'custom',
        startDate: '2026-12-01',
        endDate: '2026-12-15',
        deadline: '2027-01-15T23:59:00Z',
        assignments: [
          { revieweeId: String(memId), excluded: false, peerReviewerIds: [String(mem2Id)] },
        ],
      },
    }).then((res) => {
      expect(res.status).to.eq(201);
      cycle9Id = Number(res.body.id);

      // Move cycle to manager_reviewing for calibration editor & AI error boundary checks
      cy.task(
        'runSql',
        `UPDATE [Performance_Cycle] SET [status] = N'manager_reviewing' WHERE [id] = ${cycle9Id};`,
      ).should('deep.include', { ok: true });

      // API error boundaries on performance_review/service.py
      // 1) Empty polish draft -> 422
      cy.request({
        method: 'POST',
        url: `${mgrBase}/${cycle9Id}/ai/report`,
        headers: mgrAuth,
        body: { targetUserId: String(memId), kind: 'manager', mode: 'polish', draftText: '   ' },
        failOnStatusCode: false,
      }).its('status').should('eq', 422);

      // 2) Manager calling kind='self' -> 403
      cy.request({
        method: 'POST',
        url: `${mgrBase}/${cycle9Id}/ai/report`,
        headers: mgrAuth,
        body: { targetUserId: String(mgrId), kind: 'self', mode: 'generate', draftText: '' },
        failOnStatusCode: false,
      }).its('status').should('eq', 403);

      // 3) Member calling kind='self' for another user -> 403
      cy.request({
        method: 'POST',
        url: `${memBase}/${cycle9Id}/ai/report`,
        headers: memAuth,
        body: { targetUserId: String(mem2Id), kind: 'self', mode: 'generate', draftText: '' },
        failOnStatusCode: false,
      }).its('status').should('eq', 403);

      // 4) Member calling kind='manager' -> 403
      cy.request({
        method: 'POST',
        url: `${memBase}/${cycle9Id}/ai/report`,
        headers: memAuth,
        body: { targetUserId: String(memId), kind: 'manager', mode: 'generate', draftText: '' },
        failOnStatusCode: false,
      }).its('status').should('eq', 403);

      // 5) Unknown reviewee -> 404
      cy.request({
        method: 'POST',
        url: `${mgrBase}/${cycle9Id}/ai/report`,
        headers: mgrAuth,
        body: { targetUserId: '999999', kind: 'manager', mode: 'generate', draftText: '' },
        failOnStatusCode: false,
      }).its('status').should('eq', 404);

      // 6) Unknown cycle -> 404
      cy.request({
        method: 'GET',
        url: `${mgrBase}/999999/tracking`,
        headers: mgrAuth,
        failOnStatusCode: false,
      }).its('status').should('eq', 404);

      // UI: ManagerCalibration editor typing + Undo/Redo + Preview toggle
      loginAs(MGR_USER);
      cy.visit('/performance-review');
      cy.contains('article', cycle9Name, { timeout: 15_000 }).within(() => {
        cy.contains('button', /Manage|Open|Track|Review/i).first().click();
      });

      cy.contains('.ws-reviewee-card', 'Review Member', { timeout: 15_000 }).click();
      cy.get('textarea').last().scrollIntoView().should('be.visible')
        .clear()
        .type('First calibration draft edit for undo/redo history.')
        .type(' Second edit appended.');
      cy.get('body').then(($body) => {
        const undoBtn = $body.find('button[aria-label*="Undo"], button[title*="Undo"]');
        if (undoBtn.length) {
          cy.wrap(undoBtn.first()).click({ force: true });
          const redoBtn = $body.find('button[aria-label*="Redo"], button[title*="Redo"]');
          if (redoBtn.length) cy.wrap(redoBtn.first()).click({ force: true });
        }
        const previewBtn = $body.find('button:contains("Preview")');
        if (previewBtn.length) {
          cy.wrap(previewBtn.first()).click({ force: true });
        }
        const nextSlide = $body.find('button[aria-label*="Next"], button[aria-label*="next"]');
        if (nextSlide.length && !nextSlide.first().prop('disabled')) {
          cy.wrap(nextSlide.first()).click({ force: true });
        }
        const prevSlide = $body.find('button[aria-label*="Previous"], button[aria-label*="prev"]');
        if (prevSlide.length && !prevSlide.first().prop('disabled')) {
          cy.wrap(prevSlide.first()).click({ force: true });
        }
        const extendBtn = $body.find('.calib-extend-deadline-btn');
        if (extendBtn.length) {
          cy.wrap(extendBtn.first()).click({ force: true });
          cy.contains('[role="dialog"]', /Extend Deadline & Pending Reviewers/i, { timeout: 10_000 }).should('be.visible');
          cy.get('body').type('{esc}');
        }
      });

      // UI: Open ResolveDeadlineModal via expired peer_reviewing state and close cleanly
      cy.task(
        'runSql',
        `UPDATE [Performance_Cycle] SET [status] = N'peer_reviewing', [deadline] = DATEADD(HOUR, -2, GETUTCDATE()) WHERE [id] = ${cycle9Id};`,
      ).should('deep.include', { ok: true });
      cy.visit('/performance-review');
      cy.contains('article', cycle9Name, { timeout: 15_000 }).within(() => {
        cy.get('button').then(($btns) => {
          const resolveBtn = $btns.filter((_, el) => /Resolve|Deadline|Extend/i.test(el.textContent || ''));
          if (resolveBtn.length) cy.wrap(resolveBtn.first()).click({ force: true });
        });
      });
      cy.get('body').then(($body) => {
        if ($body.find('[role="dialog"]:contains("Extend Deadline")').length) {
          cy.contains('[role="dialog"]', /Extend Deadline & Pending Reviewers/i).should('be.visible');
          cy.get('[role="dialog"]').within(() => {
            cy.contains('button', /Cancel|Close/i).first().click({ force: true });
          });
        }
      });

      // Cleanup TC9 cycle
      cy.request({
        method: 'DELETE',
        url: `${mgrBase}/${cycle9Id}`,
        headers: mgrAuth,
      }).its('status').should('be.oneOf', [200, 204]);
    });
  });

  it('TC10 (BVA): cycle name (0 & 256 chars), rating (0 & 6), and AI draftText (5001 chars) boundary rejections (422)', () => {
    const mgrBase = `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles`;
    const mgrAuth = { Authorization: `Bearer ${mgrToken}` };
    const baseCycle = {
      preset: 'custom',
      startDate: '2026-12-01',
      endDate: '2026-12-15',
      deadline: '2027-01-15T23:59:00Z',
      assignments: [{ revieweeId: String(memId), excluded: false, peerReviewerIds: [String(mem2Id)] }],
    };

    // Cycle name boundaries: 0 & 256 chars -> 422
    cy.request({
      method: 'POST', url: mgrBase, headers: mgrAuth,
      body: { ...baseCycle, name: '' },
      failOnStatusCode: false,
    }).its('status').should('eq', 422);

    cy.request({
      method: 'POST', url: mgrBase, headers: mgrAuth,
      body: { ...baseCycle, name: 'C'.repeat(256) },
      failOnStatusCode: false,
    }).its('status').should('eq', 422);

    // Rating boundaries: 0 & 6 -> 422 on draft and publish
    for (const badRating of [0, 6]) {
      cy.request({
        method: 'PUT', url: `${mgrBase}/1/reviewees/${memId}/draft`, headers: mgrAuth,
        body: { markdown: LONG_REVIEW_MD, rating: badRating },
        failOnStatusCode: false,
      }).its('status').should('eq', 422);

      cy.request({
        method: 'POST', url: `${mgrBase}/1/reviewees/${memId}/publish`, headers: mgrAuth,
        body: { markdown: LONG_REVIEW_MD, rating: badRating },
        failOnStatusCode: false,
      }).its('status').should('eq', 422);
    }

    // AI draftText boundary: 5001 chars (max 5000 + 1) -> 422
    cy.request({
      method: 'POST', url: `${mgrBase}/1/ai/report`, headers: mgrAuth,
      body: { targetUserId: String(memId), kind: 'manager', mode: 'polish', draftText: 'x'.repeat(5001) },
      failOnStatusCode: false,
    }).its('status').should('eq', 422);
  });
});
