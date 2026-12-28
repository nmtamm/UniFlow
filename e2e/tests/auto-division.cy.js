const {
  API_BASE,
  TEST_PASS,
  createTaskBoardContext,
  loginAs,
  visitTaskBoard,
  dialog,
  insertSprint,
  insertPurpose,
  insertTask,
  queryTaskRow,
  seedTaskBoardProject,
  clearTaskBoardData,
  cleanupTaskBoardProject,
} = require('../support/taskBoardHelpers');

const ctx = createTaskBoardContext('ad');

describe('System Test (Cypress): Auto Division (8 TCs)', () => {
  before(() => {
    seedTaskBoardProject(ctx);
  });

  beforeEach(() => {
    clearTaskBoardData(ctx);
  });

  after(() => {
    cleanupTaskBoardProject(ctx);
  });

  it('TC-AD-01: First-time Sprint Auto Division generates and applies new sprints via live Gemini', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_AD01: Auth Setup', 'to-do').then((t1) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_AD01: Dashboard UI', 'to-do').then((t2) => {
        cy.intercept('GET', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`).as('loadSprint');
        cy.intercept('POST', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`).as('genSprint');
        cy.intercept('POST', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals/*/apply`).as('applySprint');

        loginAs(ctx.MGR_USER);
        visitTaskBoard(ctx);

        cy.contains('button', 'Organize tasks').click();
        dialog().within(() => {
          cy.contains('button', 'Suggest with AI').click();
        });
        cy.wait('@loadSprint', { timeout: 15_000 });
        dialog().within(() => {
          cy.contains('button', 'Get suggestions').should('be.enabled').click();
        });

        cy.wait('@genSprint', { timeout: 90_000 }).its('response.statusCode').should('eq', 200);

        dialog().within(() => {
          cy.contains('button', 'Apply sprint suggestions').should('be.enabled').click();
        });
        cy.wait('@applySprint', { timeout: 15_000 }).its('response.statusCode').should('eq', 200);

        queryTaskRow(t1).then((row) => expect(row[1]).to.not.eq(null));
        queryTaskRow(t2).then((row) => expect(row[1]).to.not.eq(null));
      });
    });
  });

  it('TC-AD-02: Incremental Sprint Auto Division preserves locked tasks and partitions unassigned tasks', () => {
    insertSprint(ctx.projectId, 'Existing Sprint', '2026-12-20', '2026-12-27').then((existingSprintId) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_AD02: Locked Task', 'to-do', {
        sprintId: existingSprintId,
      }).then((lockedId) => {
        insertTask(ctx.projectId, ctx.memId, 'TB_AD02: New Backlog Task', 'to-do').then((newId) => {
          cy.intercept('POST', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`).as('genSprint');
          cy.intercept('POST', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals/*/apply`).as('applySprint');

          loginAs(ctx.MGR_USER);
          visitTaskBoard(ctx);

          cy.contains('button', 'Organize tasks').click();
          dialog().within(() => {
            cy.contains('button', 'Suggest with AI').click();
            cy.contains('button', 'Get suggestions').should('be.enabled').click();
          });

          cy.wait('@genSprint', { timeout: 90_000 }).its('response.statusCode').should('eq', 200);

          dialog().within(() => {
            cy.contains('button', 'Apply sprint suggestions').should('be.enabled').click();
          });
          cy.wait('@applySprint', { timeout: 15_000 }).its('response.statusCode').should('eq', 200);

          queryTaskRow(lockedId).then((row) => expect(row[1]).to.eq(existingSprintId));
          queryTaskRow(newId).then((row) => expect(row[1]).to.not.eq(null));
        });
      });
    });
  });

  it('TC-AD-03: Manager assigns tasks manually instead of AI division', () => {
    insertSprint(ctx.projectId, 'Manual Sprint', '2026-12-20', '2026-12-30').then((sprintId) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_AD03: Manual Assign', 'to-do').then((taskId) => {
        loginAs(ctx.MGR_USER);
        visitTaskBoard(ctx);

        cy.contains('button', 'Organize tasks').click();
        dialog().within(() => {
          cy.contains('label', 'TB_AD03: Manual Assign').find('input[type="checkbox"]').check({ force: true });
          cy.contains('label', 'Manual Sprint').find('input[type="radio"]').check({ force: true });
          cy.contains('button', 'Move to sprint').should('be.enabled').click();
        });

        cy.contains('Sprint assignments saved.', { timeout: 10_000 }).should('exist');
        queryTaskRow(taskId).then((row) => expect(row[1]).to.eq(sprintId));
      });
    });
  });

  it('TC-AD-04: Auto Division with empty backlog keeps Apply disabled and shows no tasks needing suggestion', () => {
    insertSprint(ctx.projectId, 'Full Sprint', '2026-12-20', '2026-12-30').then((sprintId) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_AD04: Already Sprinted', 'to-do', { sprintId });

      loginAs(ctx.MGR_USER);
      visitTaskBoard(ctx);

      cy.contains('button', 'Organize tasks').click();
      dialog().within(() => {
        cy.contains('button', 'Suggest with AI').click();
        cy.contains('No tasks need a suggestion.').should('be.visible');
        cy.contains('button', 'Get suggestions').should('be.disabled');
        cy.contains('button', 'Apply sprint suggestions').should('be.disabled');
      });
    });
  });

  it('TC-AD-05: First-time Purpose Auto Division generates and applies new purposes via live Gemini', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_AD05: Build REST Endpoint', 'to-do').then((t1) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_AD05: Write Unit Tests', 'to-do').then((t2) => {
        cy.intercept('GET', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals`).as('loadPurpose');
        cy.intercept('POST', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals`).as('genPurpose');
        cy.intercept('POST', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals/*/apply`).as('applyPurpose');

        loginAs(ctx.MGR_USER);
        visitTaskBoard(ctx);

        cy.contains('button', 'Organize tasks').click();
        dialog().within(() => {
          cy.get('[data-axis="purpose"]').click();
          cy.contains('button', 'Suggest with AI').click();
        });
        cy.wait('@loadPurpose', { timeout: 15_000 });
        dialog().within(() => {
          cy.contains('button', 'Get suggestions').should('be.enabled').click();
        });

        cy.wait('@genPurpose', { timeout: 120_000 }).its('response.statusCode').should('eq', 200);

        dialog().within(() => {
          cy.contains('button', 'Apply purpose suggestions').should('be.enabled').click();
        });
        cy.wait('@applyPurpose', { timeout: 15_000 }).its('response.body.status').should('eq', 'persisted');

        queryTaskRow(t1).then((row) => expect(row[2]).to.not.eq(null));
        queryTaskRow(t2).then((row) => expect(row[2]).to.not.eq(null));
      });
    });
  });

  it('TC-AD-06: Incremental Purpose Auto Division preserves existing purpose and assigns unassigned task', () => {
    insertPurpose(ctx.projectId, 'Existing Purpose').then((existingPurposeId) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_AD06: Locked Purpose Task', 'to-do', {
        purposeId: existingPurposeId,
      }).then((lockedId) => {
        insertTask(ctx.projectId, ctx.memId, 'TB_AD06: New Unpurposed Task', 'to-do').then((newId) => {
          cy.intercept('GET', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals`).as('loadPurpose');
          cy.intercept('POST', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals`).as('genPurpose');
          cy.intercept('POST', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals/*/apply`).as('applyPurpose');

          loginAs(ctx.MGR_USER);
          visitTaskBoard(ctx);

          cy.contains('button', 'Organize tasks').click();
          dialog().within(() => {
            cy.get('[data-axis="purpose"]').click();
            cy.contains('button', 'Suggest with AI').click();
          });
          cy.wait('@loadPurpose', { timeout: 15_000 });
          dialog().within(() => {
            cy.contains('button', 'Get suggestions').should('be.enabled').click();
          });

          cy.wait('@genPurpose', { timeout: 120_000 }).its('response.statusCode').should('eq', 200);

          dialog().within(() => {
            cy.contains('button', 'Apply purpose suggestions').should('be.enabled').click();
          });
          cy.wait('@applyPurpose', { timeout: 15_000 }).its('response.body.status').should('eq', 'persisted');

          queryTaskRow(lockedId).then((row) => expect(row[2]).to.eq(existingPurposeId));
          queryTaskRow(newId).then((row) => expect(row[2]).to.not.eq(null));
        });
      });
    });
  });

  it('TC-AD-07: Manager tags purpose manually and Member calling AI proposal API receives 403', () => {
    insertPurpose(ctx.projectId, 'Manual Purpose').then((purposeId) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_AD07: Manual Purpose Task', 'to-do').then((taskId) => {
        loginAs(ctx.MGR_USER);
        visitTaskBoard(ctx);

        cy.contains('button', 'Organize tasks').click();
        dialog().within(() => {
          cy.get('[data-axis="purpose"]').click();
          cy.contains('label', 'TB_AD07: Manual Purpose Task').find('input[type="checkbox"]').check({ force: true });
          cy.get('[role="radiogroup"]').contains('label', 'Manual Purpose').find('input[type="radio"]').check({ force: true });
          cy.contains('button', 'Tag with purpose').should('be.enabled').click();
        });

        cy.contains('Purpose assignments saved.', { timeout: 10_000 }).should('exist');
        queryTaskRow(taskId).then((row) => expect(row[2]).to.eq(purposeId));

        cy.request('POST', `${API_BASE}/auth/login`, {
          username: ctx.MEM_USER,
          password: TEST_PASS,
        })
          .its('body.token')
          .then((memToken) => {
            cy.request({
              method: 'POST',
              url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/sprint-proposals`,
              headers: { Authorization: `Bearer ${memToken}` },
              body: {},
              failOnStatusCode: false,
            })
              .its('status')
              .should('eq', 403);
          });
      });
    });
  });

  it('TC-AD-08: Save, update, delete proposed sprint/purpose & apply sprint/purpose proposals', () => {
    cy.request('POST', `${API_BASE}/auth/login`, {
      username: ctx.MGR_USER,
      password: TEST_PASS,
    })
      .its('body.token')
      .then((mgrToken) => {
        insertSprint(ctx.projectId, 'Proposed Sprint Keep', '2026-12-20', '2026-12-27', 1).then((keepSprintId) => {
          insertSprint(ctx.projectId, 'Proposed Sprint Drop', '2026-12-28', '2027-01-04', 1).then((dropSprintId) => {
            insertPurpose(ctx.projectId, 'Proposed Purpose Keep', 1).then((keepPurposeId) => {
              insertPurpose(ctx.projectId, 'Proposed Purpose Drop', 1).then((dropPurposeId) => {
                insertTask(ctx.projectId, ctx.memId, 'TB_AD08: Proposal Save Task', 'to-do').then((taskId) => {
                  cy.request({
                    method: 'PUT',
                    url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`,
                    headers: { Authorization: `Bearer ${mgrToken}` },
                    body: {
                      assignments: [{ task_id: taskId, sprint_key: String(keepSprintId) }],
                      sprints: [
                        {
                          sprint_key: String(keepSprintId),
                          sprint_id: keepSprintId,
                          name: 'Proposed Sprint Updated',
                          description: 'Updated description',
                          start_date: '2026-12-21',
                          end_date: '2026-12-28',
                        },
                      ],
                      removed_sprint_ids: [],
                    },
                  }).then((sprintPutRes) => {
                    expect(sprintPutRes.status).to.eq(200);
                    const sprintRevision = sprintPutRes.body.proposal?.revision ?? 1;

                    cy.request({
                      method: 'PUT',
                      url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`,
                      headers: { Authorization: `Bearer ${mgrToken}` },
                      body: {
                        assignments: [{ task_id: taskId, sprint_key: String(keepSprintId) }],
                        sprints: [],
                        removed_sprint_ids: [dropSprintId],
                      },
                    })
                      .its('status')
                      .should('eq', 200);

                    cy.request({
                      method: 'PUT',
                      url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals`,
                      headers: { Authorization: `Bearer ${mgrToken}` },
                      body: {
                        assignments: [{ task_id: taskId, purpose_key: String(keepPurposeId) }],
                        purposes: [
                          {
                            purpose_key: String(keepPurposeId),
                            purpose_id: keepPurposeId,
                            description: 'Proposed Purpose Updated',
                          },
                        ],
                        removed_purpose_ids: [],
                      },
                    }).then((purposePutRes) => {
                      expect(purposePutRes.status).to.eq(200);
                      const purposeRevision = purposePutRes.body.proposal?.revision ?? 1;

                      cy.request({
                        method: 'PUT',
                        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals`,
                        headers: { Authorization: `Bearer ${mgrToken}` },
                        body: {
                          assignments: [{ task_id: taskId, purpose_key: String(keepPurposeId) }],
                          purposes: [],
                          removed_purpose_ids: [dropPurposeId],
                        },
                      })
                        .its('status')
                        .should('eq', 200);

                      cy.request({
                        method: 'POST',
                        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals/current/apply`,
                        headers: { Authorization: `Bearer ${mgrToken}` },
                        body: { expected_revision: sprintRevision },
                      })
                        .its('status')
                        .should('eq', 200);

                      cy.request({
                        method: 'POST',
                        url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals/current/apply`,
                        headers: { Authorization: `Bearer ${mgrToken}` },
                        body: { expected_revision: purposeRevision },
                      })
                        .its('status')
                        .should('eq', 200);

                      queryTaskRow(taskId).then((row) => {
                        expect(row[1]).to.eq(keepSprintId);
                        expect(row[2]).to.eq(keepPurposeId);
                      });
                    });
                  });
                });
              });
            });
          });
        });
      });
  });
});
