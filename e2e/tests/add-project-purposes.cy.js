const {
  API_BASE,
  createTaskBoardContext,
  loginAs,
  visitTaskBoard,
  dialog,
  insertPurpose,
  seedTaskBoardProject,
  clearTaskBoardData,
  cleanupTaskBoardProject,
} = require('../support/taskBoardHelpers');

const ctx = createTaskBoardContext('pp');

describe('System Test (Cypress): UC 2.14 Add Project Purposes (6 TCs)', () => {
  before(() => {
    seedTaskBoardProject(ctx);
  });

  beforeEach(() => {
    clearTaskBoardData(ctx);
  });

  after(() => {
    cleanupTaskBoardProject(ctx);
  });

  it('TC-PP-01 (Basic Flow): Manager creates a new project purpose via Organize tasks modal', () => {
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

  it('TC-PP-02 (Alt 1 — UI Empty Required Field): disables Create purpose for empty or whitespace name', () => {
    loginAs(ctx.MGR_USER);
    visitTaskBoard(ctx);

    cy.contains('button', 'Organize tasks').click();
    dialog().within(() => {
      cy.get('[data-axis="purpose"]').click();
      cy.contains('button', 'New purpose').click();
    });

    dialog().within(() => {
      cy.contains('button', 'Create purpose').should('be.disabled');
      cy.get('input[type="text"]').type('   ');
      cy.contains('button', 'Create purpose').should('be.disabled');
      cy.get('input[type="text"]').clear().type('Documentation');
      cy.contains('button', 'Create purpose').should('be.enabled');
      cy.contains('button', 'Back').click();
    });

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Purpose] WHERE [project_id] = ${ctx.projectId};`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(0);
    });
  });

  it('TC-PP-03: Allows creating duplicate purpose description in the same project', () => {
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

  it('TC-PP-04 (RBAC): Member cannot access Organize tasks or create/assign purposes (403)', () => {
    loginAs(ctx.MEM_USER);
    visitTaskBoard(ctx);

    cy.contains('button', 'Organize tasks').should('not.exist');
    cy.request({
      method: 'POST',
      url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/purposes`,
      body: { description: 'Unauthorized' },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 403);

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/purpose-assignments`,
      body: { task_ids: [1], purpose_id: 1 },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 403);
  });

  it('TC-PP-05: Cancel Back creates no DB row & API lists purposes, IDs, and rejects missing target', () => {
    loginAs(ctx.MGR_USER);
    visitTaskBoard(ctx);

    cy.contains('button', 'Organize tasks').click();
    dialog().within(() => {
      cy.get('[data-axis="purpose"]').click();
      cy.contains('button', 'New purpose').click();
    });
    dialog().within(() => {
      cy.get('input[type="text"]').type('Cancelled Purpose');
      cy.contains('button', 'Back').click();
    });

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Purpose] WHERE [project_id] = ${ctx.projectId} AND [description] = N'Cancelled Purpose';`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(0);
    });

    cy.window().then((win) => {
      const mgrToken = JSON.parse(win.sessionStorage.getItem('uniflow.session')).token;
      const mgrAuth = { Authorization: `Bearer ${mgrToken}` };

      cy.request({
        method: 'GET',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purposes`,
        headers: mgrAuth,
      })
        .its('status')
        .should('eq', 200);

      cy.request({
        method: 'GET',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-ids`,
        headers: mgrAuth,
      })
        .its('status')
        .should('eq', 200);

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-assignments`,
        headers: mgrAuth,
        body: { task_ids: [1], purpose_id: 999999 },
        failOnStatusCode: false,
      })
        .its('status')
        .should('be.oneOf', [400, 404, 409, 422]);
    });
  });

  it('TC-PP-06 (BVA): purpose description empty/whitespace rejected (422) and 1-char/100-char accepted', () => {
    loginAs(ctx.MGR_USER);
    cy.window().then((win) => {
      const mgrToken = JSON.parse(win.sessionStorage.getItem('uniflow.session')).token;
      const mgrAuth = { Authorization: `Bearer ${mgrToken}` };
      const url = `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purposes`;

      cy.request({
        method: 'POST',
        url,
        headers: mgrAuth,
        body: { description: '' },
        failOnStatusCode: false,
      })
        .its('status')
        .should('eq', 422);

      cy.request({
        method: 'POST',
        url,
        headers: mgrAuth,
        body: { description: '   ' },
        failOnStatusCode: false,
      })
        .its('status')
        .should('eq', 422);

      cy.request({
        method: 'POST',
        url,
        headers: mgrAuth,
        body: { description: 'P' },
      })
        .its('status')
        .should('be.oneOf', [200, 201]);

      cy.request({
        method: 'POST',
        url,
        headers: mgrAuth,
        body: { description: 'P'.repeat(100) },
      })
        .its('status')
        .should('be.oneOf', [200, 201]);
    });
  });
});
