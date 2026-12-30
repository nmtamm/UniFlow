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

const ctx = createTaskBoardContext('et');

describe('System Test (Cypress): UC 2.18 Edit Task Detail & Delete Task (11 TCs)', () => {
  before(() => {
    seedTaskBoardProject(ctx);
  });

  beforeEach(() => {
    clearTaskBoardData(ctx);
  });

  after(() => {
    cleanupTaskBoardProject(ctx);
  });

  it('TC-ET-01: Manager updates assigned task sprint, purpose, and resource link', () => {
    insertSprint(ctx.projectId, 'Sprint Alpha', '2026-12-20', '2026-12-30').then((sprintId) => {
      insertPurpose(ctx.projectId, 'Backend API').then((purposeId) => {
        insertTask(ctx.projectId, ctx.memId, 'TB_ET01: API Spec Update', 'to-do').then((taskId) => {
          loginAs(ctx.MGR_USER);
          visitTaskBoard(ctx);

          cy.contains('h3', 'TB_ET01: API Spec Update', { timeout: 15_000 })
            .scrollIntoView()
            .click({ force: true });
          dialog().within(() => {
            cy.contains('button', /^Edit$/).click();
          });

          cy.intercept('PATCH', `**/api/*/projects/${ctx.projectId}/tasks/${taskId}`).as('patchTask');
          cy.intercept('POST', `**/api/*/projects/${ctx.projectId}/tasks/${taskId}/resources`).as('addRes');

          dialog().within(() => {
            cy.contains('label', 'Purpose').find('select').select(String(purposeId));
            cy.contains('label', 'Sprint').find('select').select(String(sprintId));
            cy.get('input[type="url"]').type('https://example.com/spec-doc');
            cy.contains('button', 'Add link').click();
            cy.contains('button', 'Save changes').should('be.enabled').click();
          });

          cy.wait('@patchTask').its('response.statusCode').should('eq', 200);
          cy.wait('@addRes').its('response.statusCode').should('be.oneOf', [200, 201]);
          cy.contains('Edit task', { timeout: 15_000 }).should('not.exist');
          cy.contains('spec-doc', { timeout: 10_000 }).should('exist');
          queryTaskRow(taskId).should('deep.equal', ['to-do', sprintId, purposeId]);
          cy.task('runSqlRows', `SELECT [url] FROM [Resource] WHERE [task_id] = ${taskId};`).then((res) => {
            expect(res.ok, res.error).to.eq(true);
            expect(res.rows.map((r) => r[0])).to.include('https://example.com/spec-doc');
          });
        });
      });
    });
  });

  it('TC-ET-02: Member sees core task sprint and purpose fields locked (disabled) on assigned task', () => {
    insertSprint(ctx.projectId, 'Sprint Lock', '2026-12-20', '2026-12-30').then((sprintId) => {
      insertPurpose(ctx.projectId, 'Core Lock').then((purposeId) => {
        insertTask(ctx.projectId, ctx.memId, 'TB_ET02: Locked Metadata', 'to-do', {
          sprintId,
          purposeId,
        });
        loginAs(ctx.MEM_USER);
        visitTaskBoard(ctx);

        cy.contains('h3', 'TB_ET02: Locked Metadata', { timeout: 15_000 })
          .scrollIntoView()
          .click({ force: true });
        dialog().within(() => {
          cy.contains('button', /^Edit$/).click();
        });

        dialog().within(() => {
          cy.contains('label', 'Purpose').find('select').should('be.disabled');
          cy.contains('label', 'Sprint').find('select').should('be.disabled');
          cy.get('input[type="url"]').should('be.enabled');
        });
      });
    });
  });

  it('TC-ET-03: Member adds and removes resource links on assigned task without altering sprint/purpose', () => {
    insertSprint(ctx.projectId, 'Sprint Keep', '2026-12-20', '2026-12-30').then((sprintId) => {
      insertPurpose(ctx.projectId, 'Docs').then((purposeId) => {
        insertTask(ctx.projectId, ctx.memId, 'TB_ET03: Member Links', 'to-do', {
          sprintId,
          purposeId,
        }).then((taskId) => {
          cy.task(
            'runSql',
            `INSERT INTO [Resource] ([task_id], [url]) VALUES (${taskId}, N'https://example.com/old-link');`,
          ).should('deep.include', { ok: true });

          loginAs(ctx.MEM_USER);
          visitTaskBoard(ctx);

          cy.contains('h3', 'TB_ET03: Member Links', { timeout: 15_000 })
            .scrollIntoView()
            .click({ force: true });
          dialog().within(() => {
            cy.contains('button', /^Edit$/).click();
          });

          dialog().within(() => {
            cy.get('button[aria-label^="Remove link"]').first().click();
            cy.get('input[type="url"]').type('https://example.com/new-link');
            cy.contains('button', 'Add link').click();
            cy.contains('button', 'Save changes').should('be.enabled').click();
          });

          cy.contains('Edit task', { timeout: 15_000 }).should('not.exist');
          cy.contains('new-link', { timeout: 10_000 }).should('exist');
          queryTaskRow(taskId).should('deep.equal', ['to-do', sprintId, purposeId]);
          cy.task('runSqlRows', `SELECT [url] FROM [Resource] WHERE [task_id] = ${taskId};`).then((res) => {
            expect(res.ok, res.error).to.eq(true);
            expect(res.rows.map((r) => r[0])).to.deep.equal(['https://example.com/new-link']);
          });
        });
      });
    });
  });

  it('TC-ET-04: Member can edit personal task sprint, purpose, and resource link', () => {
    insertSprint(ctx.projectId, 'Personal Sprint', '2026-12-20', '2026-12-30').then((sprintId) => {
      insertPurpose(ctx.projectId, 'Personal Goal').then((purposeId) => {
        insertTask(ctx.projectId, ctx.memId, 'TB_ET04: Personal Edit', 'to-do', {
          personal: true,
          sprintId,
          purposeId,
        }).then((taskId) => {
          loginAs(ctx.MEM_USER);
          visitTaskBoard(ctx);

          cy.contains('h3', 'TB_ET04: Personal Edit', { timeout: 15_000 })
            .scrollIntoView()
            .click({ force: true });
          dialog().within(() => {
            cy.contains('button', /^Edit$/).click();
          });

          dialog().within(() => {
            cy.contains('label', 'Purpose').find('select').should('be.enabled');
            cy.contains('label', 'Sprint').find('select').should('be.enabled');
            cy.get('input[type="url"]').type('https://example.com/personal-note');
            cy.contains('button', 'Add link').click();
            cy.contains('button', 'Save changes').should('be.enabled').click();
          });

          cy.contains('Edit task', { timeout: 15_000 }).should('not.exist');
          cy.contains('personal-note', { timeout: 10_000 }).should('exist');
          queryTaskRow(taskId).should('deep.equal', ['to-do', sprintId, purposeId]);
          cy.task('runSqlRows', `SELECT [url] FROM [Resource] WHERE [task_id] = ${taskId};`).then((res) => {
            expect(res.ok, res.error).to.eq(true);
            expect(res.rows.map((r) => r[0])).to.include('https://example.com/personal-note');
          });
        });
      });
    });
  });

  it('TC-ET-05: Manager deletes a pending-accept project task via confirmation modal', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_ET05: Delete Pending', 'pending-accept').then((taskId) => {
      loginAs(ctx.MGR_USER);
      visitTaskBoard(ctx);

      cy.contains('h3', 'TB_ET05: Delete Pending', { timeout: 15_000 })
        .scrollIntoView()
        .click({ force: true });
      dialog().within(() => {
        cy.contains('button', 'Delete task').click();
      });
      dialog().within(() => {
        cy.contains('button', 'Delete task').click();
      });

      cy.contains('h3', 'TB_ET05: Delete Pending').should('not.exist');
      queryTaskRow(taskId).should('eq', null);
    });
  });

  it('TC-ET-06: Member deletes their own personal task from task details', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_ET06: Delete Personal', 'to-do', {
      personal: true,
    }).then((taskId) => {
      loginAs(ctx.MEM_USER);
      visitTaskBoard(ctx);

      cy.contains('h3', 'TB_ET06: Delete Personal', { timeout: 15_000 })
        .scrollIntoView()
        .click({ force: true });
      dialog().within(() => {
        cy.contains('button', 'Delete task').click();
      });
      cy.contains('[role="dialog"]:visible', 'Delete personal task?').within(() => {
        cy.contains('button', 'Delete task').click();
      });

      cy.contains('h3', 'TB_ET06: Delete Personal').should('not.exist');
      queryTaskRow(taskId).should('eq', null);
    });
  });

  it('TC-ET-07: Member PATCH metadata on assigned project task returns 403', () => {
    insertSprint(ctx.projectId, 'Sprint Forbidden', '2026-12-20', '2026-12-30').then((sprintId) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_ET07: Member Patch Probe', 'to-do').then((taskId) => {
        cy.request('POST', `${API_BASE}/auth/login`, {
          username: ctx.MEM_USER,
          password: TEST_PASS,
        })
          .its('body.token')
          .then((token) => {
            cy.request({
              method: 'PATCH',
              url: `${API_BASE}/${ctx.memId}/projects/${ctx.projectId}/tasks/${taskId}`,
              headers: { Authorization: `Bearer ${token}` },
              body: { sprint_id: sprintId },
              failOnStatusCode: false,
            })
              .its('status')
              .should('eq', 403);
          });
      });
    });
  });

  it('TC-ET-08: Manager DELETE on-going project task returns 409/403 instead of 500', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_ET08: Delete Ongoing Probe', 'on-going').then((taskId) => {
      cy.request('POST', `${API_BASE}/auth/login`, {
        username: ctx.MGR_USER,
        password: TEST_PASS,
      })
        .its('body.token')
        .then((token) => {
          cy.request({
            method: 'DELETE',
            url: `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/tasks/${taskId}`,
            headers: { Authorization: `Bearer ${token}` },
            failOnStatusCode: false,
          })
            .its('status')
            .should('be.oneOf', [403, 409]);
        });
    });
  });

  it('TC-ET-09 (BVA): edit task title boundaries (empty & 101 chars rejected; 1 & 100 chars accepted)', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_ET09: BVA Edit Seed', 'to-do').then((taskId) => {
      cy.request('POST', `${API_BASE}/auth/login`, {
        username: ctx.MGR_USER,
        password: TEST_PASS,
      })
        .its('body.token')
        .then((token) => {
          const auth = { Authorization: `Bearer ${token}` };
          const url = `${API_BASE}/${ctx.mgrId}/projects/${ctx.projectId}/tasks/${taskId}`;

          cy.request({ method: 'PATCH', url, headers: auth, body: { title: '' }, failOnStatusCode: false })
            .its('status').should('be.oneOf', [400, 422]);
          cy.request({ method: 'PATCH', url, headers: auth, body: { title: '   ' }, failOnStatusCode: false })
            .its('status').should('be.oneOf', [400, 422]);
          cy.request({ method: 'PATCH', url, headers: auth, body: { title: 'Z'.repeat(101) }, failOnStatusCode: false })
            .its('status').should('eq', 422);
          cy.request({ method: 'PATCH', url, headers: auth, body: { title: 'Z' } })
            .its('status').should('eq', 200);
          cy.request({ method: 'PATCH', url, headers: auth, body: { title: 'Z'.repeat(100) } })
            .its('status').should('eq', 200);
        });
    });
  });

  it('TC-ET-10 (UC 2.18.2 Alt 1): Member deletes their own personal task across any status (on-going, in-review, done)', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_ET10: Personal Ongoing', 'on-going', { personal: true }).then((id1) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_ET10: Personal Review', 'in-review', { personal: true }).then((id2) => {
        insertTask(ctx.projectId, ctx.memId, 'TB_ET10: Personal Done', 'done', { personal: true }).then((id3) => {
          loginAs(ctx.MEM_USER);
          visitTaskBoard(ctx);

          for (const [title, tid] of [
            ['TB_ET10: Personal Ongoing', id1],
            ['TB_ET10: Personal Review', id2],
            ['TB_ET10: Personal Done', id3],
          ]) {
            cy.intercept('DELETE', `**/projects/${ctx.projectId}/tasks/${tid}`).as(`delPersonal_${tid}`);
            cy.contains('h3', title, { timeout: 15_000 }).scrollIntoView().click({ force: true });
            cy.contains('[role="dialog"]:visible', title).within(() => {
              cy.contains('button', 'Delete task').click();
            });
            cy.contains('[role="dialog"]:visible', 'Delete personal task?')
              .should('contain', title)
              .within(() => {
                cy.contains('button', 'Delete task').click();
              });
            cy.wait(`@delPersonal_${tid}`).its('response.statusCode').should('eq', 204);
            cy.get('[role="dialog"]').should('not.exist');
            cy.contains('h3', title).should('not.exist');
            queryTaskRow(tid).should('eq', null);
          }
        });
      });
    });
  });

  it('TC-ET-11 (UC 2.18.2 Alt 2): Cancelling delete task confirmation rolls back for Manager and Member', () => {
    insertTask(ctx.projectId, ctx.memId, 'TB_ET11: Cancel Official Delete', 'pending-accept').then((officialId) => {
      insertTask(ctx.projectId, ctx.memId, 'TB_ET11: Cancel Personal Delete', 'to-do', { personal: true }).then((personalId) => {
        loginAs(ctx.MGR_USER);
        visitTaskBoard(ctx);
        cy.contains('h3', 'TB_ET11: Cancel Official Delete', { timeout: 15_000 })
          .scrollIntoView()
          .click({ force: true });
        dialog().within(() => {
          cy.contains('button', 'Delete task').click();
        });
        dialog().within(() => {
          cy.contains('button', 'Cancel').click();
        });
        cy.get('body').type('{esc}');
        cy.contains('h3', 'TB_ET11: Cancel Official Delete').should('be.visible');
        queryTaskRow(officialId).should('not.eq', null);

        loginAs(ctx.MEM_USER);
        visitTaskBoard(ctx);
        cy.contains('h3', 'TB_ET11: Cancel Personal Delete', { timeout: 15_000 })
          .scrollIntoView()
          .click({ force: true });
        dialog().within(() => {
          cy.contains('button', 'Delete task').click();
        });
        cy.contains('[role="dialog"]:visible', 'Delete personal task?').within(() => {
          cy.contains('button', 'Cancel').click();
        });
        cy.get('body').type('{esc}');
        cy.contains('h3', 'TB_ET11: Cancel Personal Delete').should('be.visible');
        queryTaskRow(personalId).should('not.eq', null);
      });
    });
  });
});
