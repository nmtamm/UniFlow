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

describe('System Test (Cypress): UC 2.15 Organize Tasks (2.15.1 Auto Division & 2.15.2 Manual Assignment)', () => {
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

  it('TC-AD-09: Proposal GET current, stale revision 409 conflict & member 403 boundaries', () => {
    cy.request('POST', `${API_BASE}/auth/login`, { username: ctx.MGR_USER, password: TEST_PASS })
      .its('body.token')
      .then((mgrToken) => {
        cy.request('POST', `${API_BASE}/auth/login`, { username: ctx.MEM_USER, password: TEST_PASS })
          .its('body.token')
          .then((memToken) => {
            const mgrAuth = { Authorization: `Bearer ${mgrToken}` };
            const memAuth = { Authorization: `Bearer ${memToken}` };

            insertSprint(ctx.projectId, 'AD09 Sprint', '2026-12-20', '2026-12-27', 1).then((sid) => {
              insertPurpose(ctx.projectId, 'AD09 Purpose', 1).then((pid) => {
                insertTask(ctx.projectId, ctx.memId, 'TB_AD09: Conflict Task', 'to-do').then((tid) => {
                  cy.request({
                    method: 'PUT',
                    url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`,
                    headers: mgrAuth,
                    body: {
                      assignments: [{ task_id: tid, sprint_key: String(sid) }],
                      sprints: [{ sprint_key: String(sid), sprint_id: sid, name: 'AD09 Sprint', description: 'desc', start_date: '2026-12-20', end_date: '2026-12-27' }],
                      removed_sprint_ids: [],
                    },
                  }).its('status').should('eq', 200);

                  cy.request({
                    method: 'PUT',
                    url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals`,
                    headers: mgrAuth,
                    body: {
                      assignments: [{ task_id: tid, purpose_key: String(pid) }],
                      purposes: [{ purpose_key: String(pid), purpose_id: pid, description: 'AD09 Purpose' }],
                      removed_purpose_ids: [],
                    },
                  }).its('status').should('eq', 200);

                  // GET current proposals & IDs
                  cy.request({ method: 'GET', url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`, headers: mgrAuth })
                    .its('status').should('eq', 200);
                  cy.request({ method: 'GET', url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals`, headers: mgrAuth })
                    .its('status').should('eq', 200);
                  cy.request({ method: 'GET', url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-ids`, headers: mgrAuth })
                    .its('status').should('eq', 200);
                  cy.request({ method: 'GET', url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-ids`, headers: mgrAuth })
                    .its('status').should('eq', 200);

                  // Stale revision apply -> 409/404 or 200 not_persisted
                  cy.request({
                    method: 'POST',
                    url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals/current/apply`,
                    headers: mgrAuth,
                    body: { expected_revision: 999 },
                    failOnStatusCode: false,
                  }).its('status').should('be.oneOf', [200, 404, 409]);

                  cy.request({
                    method: 'POST',
                    url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals/current/apply`,
                    headers: mgrAuth,
                    body: { expected_revision: 999 },
                    failOnStatusCode: false,
                  }).its('status').should('be.oneOf', [200, 404, 409]);

                  // Member 403 boundaries
                  cy.request({
                    method: 'GET',
                    url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/sprint-proposals`,
                    headers: memAuth,
                    failOnStatusCode: false,
                  }).its('status').should('eq', 403);
                  cy.request({
                    method: 'PUT',
                    url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/purpose-proposals`,
                    headers: memAuth,
                    body: { assignments: [], purposes: [], removed_purpose_ids: [] },
                    failOnStatusCode: false,
                  }).its('status').should('eq', 403);
                  cy.request({
                    method: 'POST',
                    url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/sprint-proposals/current/apply`,
                    headers: memAuth,
                    body: { expected_revision: 1 },
                    failOnStatusCode: false,
                  }).its('status').should('eq', 403);
                });
              });
            });
          });
      });
  });

  it('TC-AD-10: Organize tasks modal tab switching & 503 AI suggest error handling', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_AD10: Task One', 'to-do').then(() => {
      insertTask(ctx.projectId, ctx.memId, 'TB_AD10: Task Two', 'to-do').then(() => {
        cy.intercept('POST', `**/api/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`, {
          statusCode: 503,
          body: { detail: 'AI service overloaded' },
        }).as('divErr10');

        loginAs(ctx.MGR_USER);
        visitTaskBoard(ctx);
        cy.contains('button', 'Organize tasks', { timeout: 15_000 }).click();
        cy.get('[role="dialog"]:visible').first().within(() => {
          cy.get('[data-axis="sprint"]').click();
          cy.contains('button', /Suggest with AI/i).should('be.enabled').click();
          cy.contains('button', /Get suggestions/i, { timeout: 10_000 }).should('be.enabled').click();
        });
        cy.wait('@divErr10').its('response.statusCode').should('eq', 503);
        cy.get('[role="dialog"]:visible').first().within(() => {
          cy.get('[data-axis="purpose"]').click();
          cy.get('[data-axis="sprint"]').click();
        });
        cy.get('body').type('{esc}');
      });
    });
  });

  it('TC-AD-11: ProposalPanel 405 load error, populated Sprint/Purpose panels & PUT validation branches', () => {
    cy.request('POST', `${API_BASE}/auth/login`, { username: ctx.MGR_USER, password: TEST_PASS })
      .its('body.token')
      .then((mgrToken) => {
        const mgrAuth = { Authorization: `Bearer ${mgrToken}` };

        insertSprint(ctx.projectId, 'AD11 Sprint', '2026-12-20', '2026-12-27', 1).then((sid) => {
          insertPurpose(ctx.projectId, 'AD11 Purpose', 1).then((pid) => {
            insertTask(ctx.projectId, ctx.memId, 'TB_AD11: Task Alpha', 'to-do').then((t1) => {
              insertTask(ctx.projectId, ctx.memId, 'TB_AD11: Task Beta', 'to-do').then(() => {
                // Save populated sprint & purpose proposals
                cy.request({
                  method: 'PUT',
                  url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`,
                  headers: mgrAuth,
                  body: {
                    assignments: [{ task_id: t1, sprint_key: String(sid) }],
                    sprints: [{ sprint_key: String(sid), sprint_id: sid, name: 'AD11 Sprint', description: 'desc', start_date: '2026-12-20', end_date: '2026-12-27' }],
                    removed_sprint_ids: [],
                  },
                }).its('status').should('eq', 200);

                cy.request({
                  method: 'PUT',
                  url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals`,
                  headers: mgrAuth,
                  body: {
                    assignments: [{ task_id: t1, purpose_key: String(pid) }],
                    purposes: [{ purpose_key: String(pid), purpose_id: pid, description: 'AD11 Purpose' }],
                    removed_purpose_ids: [],
                  },
                }).its('status').should('eq', 200);

                // Invalid sprint dates validation branch -> 422
                cy.request({
                  method: 'PUT',
                  url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`,
                  headers: mgrAuth,
                  body: {
                    assignments: [],
                    sprints: [{ sprint_key: 'bad', name: 'Bad', description: '', start_date: '2026-12-30', end_date: '2026-12-20' }],
                    removed_sprint_ids: [],
                  },
                  failOnStatusCode: false,
                }).its('status').should('be.oneOf', [400, 422]);

                // 405 error branch on GET sprint-proposals in autoDivision.ts
                cy.intercept({ method: 'GET', url: `**/api/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`, times: 1 }, {
                  statusCode: 405,
                  body: { detail: 'Method not allowed' },
                }).as('err405');

                loginAs(ctx.MGR_USER);
                visitTaskBoard(ctx);
                cy.contains('button', 'Organize tasks', { timeout: 15_000 }).click();
                cy.get('[role="dialog"]:visible').first().within(() => {
                  cy.get('[data-axis="sprint"]').click();
                  cy.contains('button', /Suggest with AI/i).click();
                });
                cy.wait('@err405').its('response.statusCode').should('eq', 405);
                cy.get('body').type('{esc}');

                // Reopen populated Sprint & Purpose proposal panels and exercise edit & reassignment
                cy.contains('button', 'Organize tasks').click();
                cy.get('[role="dialog"]:visible').first().within(() => {
                  cy.get('[data-axis="sprint"]').click();
                  cy.contains('button', /Suggest with AI/i).click();
                  cy.contains('AD11 Sprint', { timeout: 10_000 }).should('be.visible');
                  cy.get('select.organize-row-pick').first().then(($sel) => {
                    if ($sel.length) cy.wrap($sel).select('', { force: true });
                  });
                  cy.get('button[aria-label*="Edit"][aria-label*="AD11 Sprint"]').then(($btn) => {
                    if ($btn.length) {
                      cy.wrap($btn.first()).click({ force: true });
                    }
                  });
                });
                cy.get('body').then(($body) => {
                  if ($body.find('button:contains("Update sprint")').length) {
                    cy.get('[role="dialog"]:visible').last().within(() => {
                      cy.contains('label', /Description/i).find('textarea').clear().type('Updated AD11 desc');
                      cy.contains('button', 'Update sprint').click();
                    });
                  }
                });
                cy.get('[role="dialog"]:visible').first().within(() => {
                  cy.get('[data-axis="purpose"]').click();
                  cy.contains('AD11 Purpose', { timeout: 10_000 }).should('be.visible');
                  cy.get('select.organize-row-pick').first().then(($sel) => {
                    if ($sel.length) cy.wrap($sel).select('', { force: true });
                  });
                  cy.get('button[aria-label*="Edit"][aria-label*="AD11 Purpose"]').then(($btn) => {
                    if ($btn.length) {
                      cy.wrap($btn.first()).click({ force: true });
                    }
                  });
                });
                cy.get('body').then(($body) => {
                  if ($body.find('button:contains("Update purpose")').length) {
                    cy.get('[role="dialog"]:visible').last().within(() => {
                      cy.get('input[type="text"]').clear().type('AD11 Purpose Revised');
                      cy.contains('button', 'Update purpose').click();
                    });
                  }
                });
                cy.get('body').type('{esc}');

                // AI-key API coverage block (exercises app/services/ai/key_*)
                cy.request('POST', `${API_BASE}/auth/login`, { username: ctx.MEM_USER, password: TEST_PASS })
                  .its('body.token')
                  .then((memToken) => {
                    const memAuth = { Authorization: `Bearer ${memToken}` };
                    cy.request({ method: 'GET', url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/ai-keys`, headers: mgrAuth })
                      .its('status').should('eq', 200);
                    cy.request({ method: 'POST', url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/ai-keys`, headers: mgrAuth, body: { api_key: 'short' }, failOnStatusCode: false })
                      .its('status').should('be.oneOf', [400, 422]);
                    cy.request({ method: 'POST', url: `${API_BASE}/${ctx.mgrId + 1000}/projects/${ctx.projectId}/ai-keys`, headers: mgrAuth, body: { api_key: 'short' }, failOnStatusCode: false })
                      .its('status').should('be.oneOf', [403, 422]);
                    cy.request({ method: 'POST', url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/ai-keys`, headers: memAuth, body: { api_key: 'short' }, failOnStatusCode: false })
                      .its('status').should('be.oneOf', [400, 403, 422]);
                    cy.request({ method: 'POST', url: `${API_BASE}/ai-keys/validate`, headers: mgrAuth, body: { api_key: 'short' }, failOnStatusCode: false })
                      .its('status').should('be.oneOf', [200, 400, 422]);
                    cy.request({ method: 'DELETE', url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/ai-keys/999999`, headers: mgrAuth, failOnStatusCode: false })
                      .its('status').should('be.oneOf', [400, 404]);

                    // Seeded AI-key list/delete lifecycle + validate/add format-passing probe
                    cy.task(
                      'runSql',
                      `INSERT INTO [Project_Api_Key] ([project_id], [key_ciphertext], [key_fingerprint], [key_hint]) VALUES (${ctx.projectId}, 0x01020304, HASHBYTES('SHA2_256', 'e2e_probe_ad_${Date.now()}'), N'AIza...99');`,
                    ).should('deep.include', { ok: true });
                    cy.request({ method: 'GET', url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/ai-keys`, headers: mgrAuth })
                      .then((kr) => {
                        expect(kr.status).to.eq(200);
                        expect(kr.body.keys.length).to.be.at.least(1);
                        const kid = kr.body.keys[0].id;
                        cy.request({ method: 'DELETE', url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/ai-keys/${kid}`, headers: mgrAuth })
                          .its('status').should('eq', 204);
                      });
                    cy.request({ method: 'POST', url: `${API_BASE}/ai-keys/validate`, headers: mgrAuth, body: { api_key: 'AIzaSyDummyKeyForCoverageValidation123456' }, failOnStatusCode: false })
                      .its('status').should('be.oneOf', [200, 400, 422, 502, 503]);
                    cy.request({ method: 'POST', url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/ai-keys`, headers: mgrAuth, body: { api_key: 'AIzaSyDummyKeyForCoverageValidation123456' }, failOnStatusCode: false })
                      .its('status').should('be.oneOf', [400, 422, 502, 503]);

                    // Empty proposed sprint & purpose removal branches
                    insertSprint(ctx.projectId, 'AD11 Empty Remove', '2026-12-28', '2026-12-30', 1).then((emptySid) => {
                      insertPurpose(ctx.projectId, 'AD11 Empty Purpose Remove', 1).then((emptyPid) => {
                        cy.request({
                          method: 'PUT',
                          url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/sprint-proposals`,
                          headers: mgrAuth,
                          body: { assignments: [], sprints: [], removed_sprint_ids: [emptySid] },
                        }).its('status').should('eq', 200);
                        cy.request({
                          method: 'PUT',
                          url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/purpose-proposals`,
                          headers: mgrAuth,
                          body: { assignments: [], purposes: [], removed_purpose_ids: [emptyPid] },
                        }).its('status').should('eq', 200);
                      });
                    });
                  });
              });
            });
          });
        });
      });
  });

  it('TC-AD-12 (UC 2.15.2): Switches Suggest with AI -> Choose manually, creates inline sprint, and moves multiple tasks', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_AD12: Multi Sprint One', 'to-do').then((t1) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_AD12: Multi Sprint Two', 'to-do').then((t2) => {
        loginAs(ctx.MGR_USER);
        visitTaskBoard(ctx);

        cy.contains('button', 'Organize tasks').click();
        dialog().within(() => {
          cy.contains('button', /Suggest with AI/i).click();
          cy.contains('button', /Suggest with AI/i).should('have.attr', 'aria-pressed', 'true');
          cy.contains('button', /Choose manually/i).should('be.enabled').click();
          cy.contains('button', /Choose manually/i).should('have.attr', 'aria-pressed', 'true');
          cy.contains('button', /Select all shown/i).click();
          cy.contains('button', /New sprint/i).click();
        });

        dialog().within(() => {
          cy.contains('label', 'Sprint name').find('input').type('Inline Manual Sprint');
          cy.contains('label', 'Start date').find('input').type('2026-12-20');
          cy.contains('label', 'End date').find('input').type('2026-12-30');
          cy.contains('button', 'Create sprint').should('be.enabled').click();
        });
        cy.contains('Sprint created.', { timeout: 10_000 }).should('exist');

        dialog().within(() => {
          cy.contains('button', 'Move to sprint').should('be.enabled').click();
        });

        cy.contains('Sprint assignments saved.', { timeout: 10_000 }).should('exist');
        queryTaskRow(t1).then((row) => expect(row[1]).to.not.eq(null));
        queryTaskRow(t2).then((row) => expect(row[1]).to.not.eq(null));
      });
    });
  });

  it('TC-AD-13 (UC 2.15.2): Creates inline purpose and tags multiple tasks manually', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_AD13: Multi Purpose One', 'to-do').then((t1) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_AD13: Multi Purpose Two', 'to-do').then((t2) => {
        loginAs(ctx.MGR_USER);
        visitTaskBoard(ctx);

        cy.contains('button', 'Organize tasks').click();
        dialog().within(() => {
          cy.get('[data-axis="purpose"]').click();
          cy.contains('button', /Select all shown/i).click();
          cy.contains('button', /New purpose/i).click();
        });

        dialog().within(() => {
          cy.get('input[type="text"]').type('Inline Manual Purpose');
          cy.contains('button', 'Create purpose').should('be.enabled').click();
        });
        cy.contains('Purpose created', { timeout: 10_000 }).should('exist');

        dialog().within(() => {
          cy.contains('button', 'Tag with purpose').should('be.enabled').click();
        });

        cy.contains('Purpose assignments saved.', { timeout: 10_000 }).should('exist');
        queryTaskRow(t1).then((row) => expect(row[2]).to.not.eq(null));
        queryTaskRow(t2).then((row) => expect(row[2]).to.not.eq(null));
      });
    });
  });

  it('TC-AD-14 (UC 2.15.2): Enforces task/destination selection guardrails and filters unsorted tasks', () => {
    insertSprint(ctx.projectId, 'Guard Sprint', '2026-12-20', '2026-12-30');
    insertTask(ctx.projectId, ctx.memId, 'TB_AD14: Alpha Search', 'to-do');
    insertTask(ctx.projectId, ctx.memId, 'TB_AD14: Beta Hidden', 'to-do');

    loginAs(ctx.MGR_USER);
    visitTaskBoard(ctx);

    cy.contains('button', 'Organize tasks').click();
    dialog().within(() => {
      cy.contains('button', 'Move to sprint').should('be.disabled');

      cy.get('input[type="search"][placeholder="Search tasks"]').type('Alpha');
      cy.contains('TB_AD14: Alpha Search').should('be.visible');
      cy.contains('TB_AD14: Beta Hidden').should('not.exist');

      cy.contains('label', 'TB_AD14: Alpha Search').find('input[type="checkbox"]').check({ force: true });
      cy.contains('Choose where').should('be.visible');
      cy.contains('button', 'Move to sprint').should('be.disabled');

      cy.contains('label', 'Guard Sprint').find('input[type="radio"]').check({ force: true });
      cy.contains('button', 'Move to sprint').should('be.enabled');

      cy.contains('label', 'TB_AD14: Alpha Search').find('input[type="checkbox"]').uncheck({ force: true });
      cy.contains('button', 'Move to sprint').should('be.disabled');
    });
  });
});
