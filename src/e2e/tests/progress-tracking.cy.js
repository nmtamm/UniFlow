const {
  createTaskBoardContext,
  loginAs,
  visitTaskBoard,
  insertSprint,
  insertPurpose,
  insertTask,
  seedTaskBoardProject,
  clearTaskBoardData,
  cleanupTaskBoardProject,
} = require('../support/taskBoardHelpers');

const ctx = createTaskBoardContext('pt');

describe('System Test (Cypress): UC 2.19 Progress Tracking (5 TCs)', () => {
  before(() => {
    seedTaskBoardProject(ctx);
  });

  beforeEach(() => {
    clearTaskBoardData(ctx);
  });

  after(() => {
    cleanupTaskBoardProject(ctx);
  });

  it('TC-PT-01: Groups task board by None, Purpose, and Sprint', () => {
    insertSprint(ctx.projectId, 'Sprint G1', '2026-12-20', '2026-12-30').then((sprintId) => {
      insertPurpose(ctx.projectId, 'Frontend UI').then((purposeId) => {
        insertTask(ctx.projectId, ctx.memId, 'TB_PT01: Grouped Task', 'to-do', {
          sprintId,
          purposeId,
        });

        loginAs(ctx.MGR_USER);
        visitTaskBoard(ctx);

        cy.contains('button', /^Purpose$/).click();
        cy.contains('Frontend UI').should('be.visible');

        cy.contains('button', /^Sprint$/).click();
        cy.contains('Sprint G1').should('be.visible');

        cy.contains('button', /^None$/).click();
        cy.contains('h3', 'TB_PT01: Grouped Task').should('be.visible');
      });
    });
  });

  it('TC-PT-02: Filters task board by Sprint and Status', () => {
    insertSprint(ctx.projectId, 'Sprint F1', '2026-12-20', '2026-12-30').then((sprintId) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_PT02: Matching Task', 'on-going', { sprintId });
      insertTask(ctx.projectId, ctx.memId, 'TB_PT02: Other Task', 'to-do');

      loginAs(ctx.MGR_USER);
      visitTaskBoard(ctx);

      cy.get('[aria-label="Filter by sprint"]').click();
      cy.get('[role="option"]').contains('Sprint F1').click();

      cy.get('[aria-label="Filter by status"]').click();
      cy.get('[role="option"]').contains('On Going').click();

      cy.contains('h3', 'TB_PT02: Matching Task').should('be.visible');
      cy.contains('h3', 'TB_PT02: Other Task').should('not.exist');
    });
  });

  it('TC-PT-03: Default assignee filter is All project members for Manager and own name for Member', () => {
    insertTask(ctx.projectId, ctx.mgrId, 'TB_PT03: Manager Task', 'to-do');
    insertTask(ctx.projectId, ctx.memId, 'TB_PT03: Member Task', 'to-do');

    loginAs(ctx.MGR_USER);
    visitTaskBoard(ctx);
    cy.get('[aria-label="Filter by member"]').should('contain.text', 'All project members');
    cy.contains('h3', 'TB_PT03: Manager Task').should('be.visible');
    cy.contains('h3', 'TB_PT03: Member Task').should('be.visible');

    loginAs(ctx.MEM_USER);
    visitTaskBoard(ctx);
    cy.get('[aria-label="Filter by member"]').should('contain.text', '(you)');
    cy.contains('h3', 'TB_PT03: Member Task').should('be.visible');
    cy.contains('h3', 'TB_PT03: Manager Task').should('not.exist');
  });

  it('TC-PT-09: Manager filters task board by specific member and resets to All project members', () => {
    insertTask(ctx.projectId, ctx.mgrId, 'TB_PT09: Manager Owned Task', 'to-do');
    insertTask(ctx.projectId, ctx.memId, 'TB_PT09: Member Owned Task', 'on-going');

    loginAs(ctx.MGR_USER);
    visitTaskBoard(ctx);

    cy.contains('h3', 'TB_PT09: Manager Owned Task').should('be.visible');
    cy.contains('h3', 'TB_PT09: Member Owned Task').should('be.visible');

    cy.get('[aria-label="Filter by member"]').click();
    cy.get('[role="option"]').contains('TaskBoard Member').click();

    cy.contains('h3', 'TB_PT09: Member Owned Task').should('be.visible');
    cy.contains('h3', 'TB_PT09: Manager Owned Task').should('not.exist');

    cy.get('[aria-label="Filter by member"]').click();
    cy.get('[role="option"]').contains('All project members').click();

    cy.contains('h3', 'TB_PT09: Manager Owned Task').should('be.visible');
    cy.contains('h3', 'TB_PT09: Member Owned Task').should('be.visible');
  });

  it('TC-PT-10: Combining Sprint and Status filters with zero matches hides unmatched tasks and restores on clear', () => {
    insertSprint(ctx.projectId, 'Sprint EmptyCheck', '2026-12-20', '2026-12-30').then((sprintId) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_PT10: Todo In Sprint', 'to-do', { sprintId });
      insertTask(ctx.projectId, ctx.mgrId, 'TB_PT10: Done Outside Sprint', 'done');

      loginAs(ctx.MGR_USER);
      visitTaskBoard(ctx);

      cy.get('[aria-label="Filter by sprint"]').click();
      cy.get('[role="option"]').contains('Sprint EmptyCheck').click();

      cy.get('[aria-label="Filter by status"]').click();
      cy.get('[role="option"]').contains('Done').click();

      cy.contains('h3', 'TB_PT10: Todo In Sprint').should('not.exist');
      cy.contains('h3', 'TB_PT10: Done Outside Sprint').should('not.exist');

      cy.get('[aria-label="Filter by status"]').click();
      cy.get('[role="option"]').contains(/All statuses/i).click();

      cy.contains('h3', 'TB_PT10: Todo In Sprint').should('be.visible');
      cy.contains('h3', 'TB_PT10: Done Outside Sprint').should('not.exist');
    });
  });
});
