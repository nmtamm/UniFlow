const {
  API_BASE,
  TEST_PASS,
  createTaskBoardContext,
  loginAs,
  visitTaskBoard,
  dialog,
  insertTask,
  queryTaskRow,
  keyboardDrag,
  seedTaskBoardProject,
  clearTaskBoardData,
  cleanupTaskBoardProject,
} = require('../support/taskBoardHelpers');

const ctx = createTaskBoardContext('tsu');

describe('System Test (Cypress): UC 2.20 Task Status Update (5 TCs)', () => {
  before(() => {
    seedTaskBoardProject(ctx);
  });

  beforeEach(() => {
    clearTaskBoardData(ctx);
  });

  after(() => {
    cleanupTaskBoardProject(ctx);
  });

  it('TC-PT-04: Transitions task forward from Pending Accept -> To Do -> On Going -> In Review', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_PT04: Forward Flow', 'pending-accept').then((taskId) => {
      loginAs(ctx.MEM_USER);
      visitTaskBoard(ctx);

      // Pending Accept -> To Do
      keyboardDrag(taskId, 'ArrowRight');
      dialog().within(() => {
        cy.contains('button', 'Accept task').click();
      });
      cy.get('[role="dialog"]').should('not.exist');
      cy.contains(/Moved "TB_PT04: Forward Flow" to To Do/i, { timeout: 15_000 }).should('exist');
      queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('to-do'));

      // To Do -> On Going
      keyboardDrag(taskId, 'ArrowRight');
      dialog().within(() => {
        cy.contains('button', 'Move to On Going').click();
      });
      cy.get('[role="dialog"]').should('not.exist');
      cy.contains(/Moved "TB_PT04: Forward Flow" to On Going/i, { timeout: 15_000 }).should('exist');
      queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('on-going'));

      // On Going -> In Review
      keyboardDrag(taskId, 'ArrowRight');
      dialog().within(() => {
        cy.contains('button', 'Move to In Review').click();
      });
      cy.get('[role="dialog"]').should('not.exist');
      cy.contains(/Moved "TB_PT04: Forward Flow" to In Review/i, { timeout: 15_000 }).should('exist');
      queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('in-review'));
    });
  });

  it('TC-PT-05: Canceling status transition confirmation keeps task in original column', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_PT05: Cancel Move', 'to-do').then((taskId) => {
      loginAs(ctx.MEM_USER);
      visitTaskBoard(ctx);

      keyboardDrag(taskId, 'ArrowRight');
      dialog().within(() => {
        cy.contains('button', 'Cancel').click();
      });

      queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('to-do'));
    });
  });

  it('TC-PT-06: Blocks backward status transition in UI and API', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_PT06: Block Backward', 'on-going').then((taskId) => {
      loginAs(ctx.MEM_USER);
      visitTaskBoard(ctx);

      keyboardDrag(taskId, 'ArrowLeft');
      queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('on-going'));

      cy.request('POST', `${API_BASE}/auth/login`, {
        username: ctx.MEM_USER,
        password: TEST_PASS,
      })
        .its('body.token')
        .then((token) => {
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/tasks/${taskId}/status`,
            headers: { Authorization: `Bearer ${token}` },
            body: { status: 'to-do', current_status: 'on-going' },
            failOnStatusCode: false,
          })
            .its('status')
            .should('be.oneOf', [400, 409, 422]);
        });
    });
  });

  it('TC-PT-07: Manager drags In Review task to Done and submits evaluation review', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_PT07: Manager Accept', 'in-review').then((taskId) => {
      loginAs(ctx.MGR_USER);
      visitTaskBoard(ctx);

      keyboardDrag(taskId, 'ArrowRight');
      dialog().within(() => {
        cy.get('textarea[aria-label="Review"]').type('Looks great, accepted.');
        cy.contains('button', 'Submit review').should('be.enabled').click();
      });

      cy.contains('Accepted', { timeout: 10_000 }).should('exist');
      queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('done'));
    });
  });

  it('TC-PT-08: Manager triggers rework on In Review task; unauthenticated /accept returns 401', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_PT08: Rework Flow', 'in-review').then((reviewTaskId) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_PT08: Unauth Accept Probe', 'pending-accept').then((pendingId) => {
        loginAs(ctx.MGR_USER);
        visitTaskBoard(ctx);

        cy.contains('h3', 'TB_PT08: Rework Flow', { timeout: 15_000 })
          .scrollIntoView()
          .click({ force: true });
        dialog().within(() => {
          cy.contains('button', 'Rework').click();
          cy.get('textarea[aria-label="Review"]').type('Needs additional validation checks.');
          cy.contains('button', 'Continue to rework').should('be.enabled').click();
        });

        cy.intercept('POST', '**/tasks').as('createRework');
        dialog().within(() => {
          cy.contains('label', 'Task title').find('input').type('Add validation tests');
          cy.get('textarea').filter(':visible').last().type('Add validation tests and re-upload.');
          cy.contains('button', 'Create rework task').should('be.enabled').click();
        });
        cy.wait('@createRework', { timeout: 15_000 }).its('response.statusCode').should('be.within', 200, 299);

        queryTaskRow(reviewTaskId).then((r) => expect(r[0]).to.eq('rework-requested'));

        cy.request({
          method: 'POST',
          url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/tasks/${pendingId}/accept`,
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 401);
      });
    });
  });
});
