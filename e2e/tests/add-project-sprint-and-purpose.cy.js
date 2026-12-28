const {
  API_BASE,
  createTaskBoardContext,
  loginAs,
  visitTaskBoard,
  dialog,
  insertSprint,
  insertPurpose,
  seedTaskBoardProject,
  clearTaskBoardData,
  cleanupTaskBoardProject,
} = require('../support/taskBoardHelpers');

const ctx = createTaskBoardContext('sp');

describe('System Test (Cypress): Add Project Sprint & Purpose (6 TCs)', () => {
  before(() => {
    seedTaskBoardProject(ctx);
  });

  beforeEach(() => {
    clearTaskBoardData(ctx);
  });

  after(() => {
    cleanupTaskBoardProject(ctx);
  });

  it('TC-SP-01: Manager creates a new project sprint via New sprint modal', () => {
    loginAs(ctx.MGR_USER);
    visitTaskBoard(ctx);

    cy.get('[aria-label="Filter by sprint"]').click();
    cy.contains('button', 'New sprint').click();

    dialog().within(() => {
      cy.contains('label', 'Sprint name').find('input').type('Sprint 1');
      cy.contains('label', 'Start date').find('input').type('2026-12-20');
      cy.contains('label', 'End date').find('input').type('2026-12-30');
      cy.contains('label', 'Description (optional)').find('textarea').type('Initial delivery sprint');
      cy.contains('button', 'Create sprint').should('be.enabled').click();
    });

    cy.contains('Sprint created.', { timeout: 10_000 }).should('exist');
    cy.task(
      'runSqlRows',
      `SELECT [name] FROM [Sprint] WHERE [project_id] = ${ctx.projectId} AND [name] = N'Sprint 1';`,
    ).then((res) => {
      expect(res.rows.length).to.eq(1);
    });
  });

  it('TC-SP-02: Manager creates a new project purpose via Organize tasks modal', () => {
    loginAs(ctx.MGR_USER);
    visitTaskBoard(ctx);

    cy.contains('button', 'Organize tasks').click();
    dialog().within(() => {
      cy.get('[data-axis="purpose"]').click();
      cy.contains('button', 'New purpose').click();
    });

    dialog().within(() => {
      cy.get('input[type="text"]').type('Backend API');
      cy.contains('button', 'Create purpose').should('be.enabled').click();
    });

    cy.contains('Purpose created', { timeout: 10_000 }).should('exist');
    cy.task(
      'runSqlRows',
      `SELECT [description] FROM [Purpose] WHERE [project_id] = ${ctx.projectId} AND [description] = N'Backend API';`,
    ).then((res) => {
      expect(res.rows.length).to.eq(1);
    });
  });

  it('TC-SP-03: Rejects sprint creation when end date is before start date', () => {
    loginAs(ctx.MGR_USER);
    visitTaskBoard(ctx);

    cy.get('[aria-label="Filter by sprint"]').click();
    cy.contains('button', 'New sprint').click();

    dialog().within(() => {
      cy.contains('label', 'Sprint name').find('input').type('Invalid Sprint');
      cy.contains('label', 'Start date').find('input').type('2026-12-25');
      cy.contains('label', 'End date').find('input').type('2026-12-10');
      cy.contains('End date must be on or after the start date.').should('be.visible');
      cy.contains('button', 'Create sprint').should('be.disabled');
    });

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprints`,
      body: { name: 'Bad Dates', start_date: '2026-12-25', end_date: '2026-12-10' },
      failOnStatusCode: false,
    })
      .its('status')
      .should('be.oneOf', [400, 422]);
  });

  it('TC-SP-04: Allows creating duplicate sprint name in the same project', () => {
    insertSprint(ctx.projectId, 'Sprint 1', '2026-12-10', '2026-12-15');
    loginAs(ctx.MGR_USER);
    visitTaskBoard(ctx);

    cy.get('[aria-label="Filter by sprint"]').click();
    cy.contains('button', 'New sprint').click();

    dialog().within(() => {
      cy.contains('label', 'Sprint name').find('input').type('Sprint 1');
      cy.contains('label', 'Start date').find('input').type('2026-12-20');
      cy.contains('label', 'End date').find('input').type('2026-12-30');
      cy.contains('button', 'Create sprint').should('be.enabled').click();
    });

    cy.contains('Sprint created.', { timeout: 10_000 }).should('exist');
    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Sprint] WHERE [project_id] = ${ctx.projectId} AND [name] = N'Sprint 1';`,
    ).then((res) => {
      expect(res.rows[0][0]).to.eq(2);
    });
  });

  it('TC-SP-05: Allows creating duplicate purpose description in the same project', () => {
    insertPurpose(ctx.projectId, 'Backend API');
    loginAs(ctx.MGR_USER);
    visitTaskBoard(ctx);

    cy.contains('button', 'Organize tasks').click();
    dialog().within(() => {
      cy.get('[data-axis="purpose"]').click();
      cy.contains('button', 'New purpose').click();
    });

    dialog().within(() => {
      cy.get('input[type="text"]').type('Backend API');
      cy.contains('button', 'Create purpose').should('be.enabled').click();
    });

    cy.contains('Purpose created', { timeout: 10_000 }).should('exist');
    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Purpose] WHERE [project_id] = ${ctx.projectId} AND [description] = N'Backend API';`,
    ).then((res) => {
      expect(res.rows[0][0]).to.eq(2);
    });
  });

  it('TC-SP-06: Member cannot access Organize tasks or create sprints/purposes (403)', () => {
    loginAs(ctx.MEM_USER);
    visitTaskBoard(ctx);

    cy.contains('button', 'Organize tasks').should('not.exist');
    cy.request({
      method: 'POST',
      url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/sprints`,
      body: { name: 'Unauthorized', start_date: '2026-12-20', end_date: '2026-12-30' },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 403);

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/purposes`,
      body: { description: 'Unauthorized' },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 403);
  });

  it('TC-SP-07 (BVA): sprint name length (0, 1, 100, 101 chars) & same-day date boundary', () => {
    loginAs(ctx.MGR_USER);
    cy.window().then((win) => {
      const session = JSON.parse(win.sessionStorage.getItem('uniflow.session'));
      const auth = { Authorization: `Bearer ${session.token}` };
      const url = `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprints`;

      cy.request({
        method: 'POST', url, headers: auth,
        body: { name: '', start_date: '2026-12-25', end_date: '2026-12-25' },
        failOnStatusCode: false,
      }).its('status').should('eq', 422);

      cy.request({
        method: 'POST', url, headers: auth,
        body: { name: 'S'.repeat(101), start_date: '2026-12-25', end_date: '2026-12-25' },
        failOnStatusCode: false,
      }).its('status').should('eq', 422);

      cy.request({
        method: 'POST', url, headers: auth,
        body: { name: 'S', start_date: '2026-12-25', end_date: '2026-12-25' },
      }).its('status').should('be.oneOf', [200, 201]);

      cy.request({
        method: 'POST', url, headers: auth,
        body: { name: 'S'.repeat(100), start_date: '2026-12-26', end_date: '2026-12-26' },
      }).its('status').should('be.oneOf', [200, 201]);
    });
  });

  it('TC-SP-08: sprint-ids, purpose-ids, whitespace/date validation & non-manager 403 guards', () => {
    loginAs(ctx.MGR_USER);
    cy.window().then((win) => {
      const mgrToken = JSON.parse(win.sessionStorage.getItem('uniflow.session')).token;
      const mgrAuth = { Authorization: `Bearer ${mgrToken}` };

      cy.request({
        method: 'GET',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-ids`,
        headers: mgrAuth,
      }).its('status').should('eq', 200);

      cy.request({
        method: 'GET',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-ids`,
        headers: mgrAuth,
      }).its('status').should('eq', 200);

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprints`,
        headers: mgrAuth,
        body: { name: '   ', start_date: '2026-12-25', end_date: '2026-12-26' },
        failOnStatusCode: false,
      }).its('status').should('eq', 422);

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprints`,
        headers: mgrAuth,
        body: { name: 'Bad Range', start_date: '2026-12-30', end_date: '2026-12-20' },
        failOnStatusCode: false,
      }).its('status').should('be.oneOf', [400, 422]);

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purposes`,
        headers: mgrAuth,
        body: { description: '   ' },
        failOnStatusCode: false,
      }).its('status').should('eq', 422);

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/sprint-assignments`,
        body: { task_ids: [1], sprint_id: 1 },
        failOnStatusCode: false,
      }).its('status').should('eq', 403);

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/purpose-assignments`,
        body: { task_ids: [1], purpose_id: 1 },
        failOnStatusCode: false,
      }).its('status').should('eq', 403);
    });
  });

  it('TC-SP-09: NewSprintModal invalid date range guard, description save, bench assign & AI read path', () => {
    cy.task(
      'runSql',
      `
      INSERT INTO [Task] ([title], [description], [due_date], [status], [personal], [user_id], [project_id])
      VALUES
        (N'SP09 Bench One', N'Bench test 1', DATEADD(DAY, 7, GETUTCDATE()), N'to-do', 0, ${ctx.memId}, ${ctx.projectId}),
        (N'SP09 Bench Two', N'Bench test 2', DATEADD(DAY, 7, GETUTCDATE()), N'to-do', 0, ${ctx.memId}, ${ctx.projectId});
      `,
    ).should('deep.include', { ok: true });

    loginAs(ctx.MGR_USER);
    visitTaskBoard(ctx);

    cy.contains('button', 'Organize tasks', { timeout: 15_000 }).click();
    dialog().within(() => {
      cy.get('[data-axis="sprint"]').click();
      cy.contains('button', 'New sprint').click();
    });
    dialog().within(() => {
      cy.contains('label', /Sprint name/i).find('input').type('TC09 Sprint');
      cy.contains('label', /Description/i).find('textarea').type('TC09 sprint description');
      cy.contains('label', /Start date/i).find('input').type('2026-12-30');
      cy.contains('label', /End date/i).find('input').type('2026-12-20');
      cy.contains('End date must be on or after the start date.').should('be.visible');
      cy.contains('button', 'Create sprint').should('be.disabled');
      cy.contains('label', /End date/i).find('input').clear().type('2027-01-05');
      cy.contains('button', 'Create sprint').should('be.enabled').click();
    });
    cy.contains('Sprint created.', { timeout: 10_000 }).should('exist');

    // Exercise organizeBench task selection + assignment + Suggest with AI read path
    dialog().within(() => {
      cy.contains('SP09 Bench One').should('exist');
      cy.get('input[type="checkbox"]').first().check({ force: true });
    });
    cy.get('[role="dialog"]:visible').first().then(($dlg) => {
      const assignBtn = $dlg.find('button').filter((_, el) => /Assign|Move to sprint/i.test(el.textContent || '') && !el.disabled);
      if (assignBtn.length) cy.wrap(assignBtn.first()).click({ force: true });
    });

    cy.intercept('GET', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`, {
      statusCode: 200,
      body: { proposal_id: 'sp09', revision: 1, status: 'draft', assignments: [], sprints: [], removed_sprint_ids: [] },
    }).as('sp09ProposalGet');
    dialog().within(() => {
      cy.contains('button', /Suggest with AI/i).click({ force: true });
    });
    cy.get('body').type('{esc}');

    cy.window().then((win) => {
      const mgrToken = JSON.parse(win.sessionStorage.getItem('uniflow.session')).token;
      const mgrAuth = { Authorization: `Bearer ${mgrToken}` };

      cy.request({
        method: 'GET',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprints`,
        headers: mgrAuth,
      }).its('status').should('eq', 200);
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purposes`,
        headers: mgrAuth,
      }).its('status').should('eq', 200);
      cy.request({
        method: 'POST',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-assignments`,
        headers: mgrAuth,
        body: { task_ids: [1], sprint_id: 999999 },
        failOnStatusCode: false,
      }).its('status').should('be.oneOf', [400, 404, 409, 422]);
      cy.request({
        method: 'POST',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-assignments`,
        headers: mgrAuth,
        body: { task_ids: [1], purpose_id: 999999 },
        failOnStatusCode: false,
      }).its('status').should('be.oneOf', [400, 404, 409, 422]);
    });

    cy.task(
      'runSql',
      `DELETE FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [title] IN (N'SP09 Bench One', N'SP09 Bench Two');`,
    ).should('deep.include', { ok: true });
  });
});
