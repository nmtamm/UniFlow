const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MGR_USER = `e2e_tb_mgr_${SUFFIX}`;
const MEM_USER = `e2e_tb_mem_${SUFFIX}`;
const SERVER_ID = `e2e_tb_srv_${SUFFIX}`;
const PROJECT_NAME = `Cypress Task Board ${SUFFIX}`;

function loginAs(username) {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(TEST_PASS, { log: false });
  cy.contains('button', /^Log in$/).click();
  cy.location('pathname', { timeout: 15_000 }).should('not.eq', '/login');
  cy.get('nav, aside, main', { timeout: 15_000 }).should('exist');
}

function selectProjectInSidebar() {
  cy.get('body').then(($body) => {
    if ($body.find(`button:contains("${PROJECT_NAME}")`).length > 0) {
      cy.contains('button', PROJECT_NAME).click({ force: true });
    }
  });
}

function visitTaskBoard() {
  cy.visit('/tasks');
  cy.contains('h1', /Task board/i, { timeout: 15_000 }).should('be.visible');
  selectProjectInSidebar();
}

function dialog() {
  return cy.get('[role="dialog"]:visible').last();
}

function insertSprint(projectId, name, startDate, endDate, isProposed = 0) {
  const escName = name.replace(/'/g, "''");
  cy.task(
    'runSql',
    `
    INSERT INTO [Sprint] ([project_id], [name], [description], [start_date], [end_date], [is_proposed])
    VALUES (${projectId}, N'${escName}', N'Cypress sprint', '${startDate}', '${endDate}', ${isProposed});
    `,
  ).should('deep.include', { ok: true });

  return cy
    .task(
      'runSqlRows',
      `SELECT TOP 1 [id] FROM [Sprint] WHERE [project_id] = ${projectId} AND [name] = N'${escName}' ORDER BY [id] DESC;`,
    )
    .then((res) => {
      expect(res.ok, res.error).to.eq(true);
      return res.rows[0][0];
    });
}

function insertPurpose(projectId, description, isProposed = 0) {
  const escDesc = description.replace(/'/g, "''");
  cy.task(
    'runSql',
    `
    INSERT INTO [Purpose] ([project_id], [description], [is_proposed])
    VALUES (${projectId}, N'${escDesc}', ${isProposed});
    `,
  ).should('deep.include', { ok: true });

  return cy
    .task(
      'runSqlRows',
      `SELECT TOP 1 [id] FROM [Purpose] WHERE [project_id] = ${projectId} AND [description] = N'${escDesc}' ORDER BY [id] DESC;`,
    )
    .then((res) => {
      expect(res.ok, res.error).to.eq(true);
      return res.rows[0][0];
    });
}

function insertTask(projectId, userId, title, status = 'to-do', options = {}) {
  const escTitle = title.replace(/'/g, "''");
  const escDesc = (options.description || 'Cypress Task Board test task').replace(/'/g, "''");
  const personal = options.personal ? 1 : 0;
  const sprintId = options.sprintId ?? 'NULL';
  const purposeId = options.purposeId ?? 'NULL';
  const dueOffset = options.dueDays ?? 5;

  cy.task(
    'runSql',
    `
    INSERT INTO [Task]
      ([title], [description], [due_date], [status], [personal], [user_id], [project_id], [sprint_id], [purpose_id])
    VALUES
      (N'${escTitle}', N'${escDesc}', DATEADD(DAY, ${dueOffset}, GETUTCDATE()), N'${status}', ${personal}, ${userId}, ${projectId}, ${sprintId}, ${purposeId});
    `,
  ).should('deep.include', { ok: true });

  return cy
    .task(
      'runSqlRows',
      `SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'${escTitle}' ORDER BY [id] DESC;`,
    )
    .then((res) => {
      expect(res.ok, res.error).to.eq(true);
      return res.rows[0][0];
    });
}

function queryTaskRow(taskId) {
  return cy
    .task(
      'runSqlRows',
      `SELECT [status], [sprint_id], [purpose_id] FROM [Task] WHERE [id] = ${taskId};`,
    )
    .then((res) => {
      expect(res.ok, res.error).to.eq(true);
      return res.rows[0] || null;
    });
}

function keyboardDrag(taskId, directionKey) {
  const keyCode = directionKey === 'ArrowRight' ? 39 : 37;
  cy.get(`[aria-label="Drag handle for task ${taskId}"]`)
    .scrollIntoView()
    .focus()
    .trigger('keydown', { keyCode: 32, which: 32, key: ' ', force: true })
    .wait(120)
    .trigger('keydown', { keyCode, which: keyCode, key: directionKey, force: true })
    .wait(120)
    .trigger('keydown', { keyCode: 32, which: 32, key: ' ', force: true });
}

describe('System Test (Cypress): Task Board Features', () => {
  let mgrId = 0;
  let memId = 0;
  let projectId = 0;

  before(() => {
    cy.request('POST', `${API_BASE}/auth/register`, {
      username: MGR_USER,
      password: TEST_PASS,
      full_name: 'TaskBoard Manager',
    })
      .its('body.user.id')
      .then((id) => {
        mgrId = id;
      });

    cy.request('POST', `${API_BASE}/auth/register`, {
      username: MEM_USER,
      password: TEST_PASS,
      full_name: 'TaskBoard Member',
    })
      .its('body.user.id')
      .then((id) => {
        memId = id;
      });

    cy.task(
      'runSql',
      `
      INSERT INTO [Project] (
        [name], [server_id], [platform],
        [auto_summary_interval_minutes], [auto_extract_interval_minutes],
        [llm_cooldown_minutes], [max_messages_per_llm_run],
        [latest_reminder_time], [reminder_interval_minutes],
        [auto_summary_enabled], [auto_extract_enabled],
        [summarization_status], [extraction_status],
        [ai_limits_unlocked], [ai_key_revision]
      )
      VALUES (
        N'${PROJECT_NAME}', N'${SERVER_ID}', N'Discord',
        60, 60, 5, 50,
        GETUTCDATE(), 60,
        0, 0,
        N'idle', N'idle',
        0, 0
      );
      `,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
    });

    cy.task(
      'runSqlRows',
      `SELECT [id] FROM [Project] WHERE [server_id] = N'${SERVER_ID}';`,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      projectId = res.rows[0][0];

      cy.task(
        'runSql',
        `
        INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
        VALUES
          (${projectId}, ${mgrId}, N'tb_mgr_${SUFFIX}', 1, 1),
          (${projectId}, ${memId}, N'tb_mem_${SUFFIX}', 2, 1);
        `,
      ).then((mRes) => {
        expect(mRes.ok, mRes.error).to.eq(true);
      });
    });
  });

  beforeEach(() => {
    cy.task(
      'runSql',
      `
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (${mgrId}, ${memId});
      DELETE FROM [Feedback]
      WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${projectId});
      DELETE FROM [Resource]
      WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${projectId});
      DELETE FROM [Task] WHERE [project_id] = ${projectId};
      DELETE FROM [Sprint] WHERE [project_id] = ${projectId};
      DELETE FROM [Purpose] WHERE [project_id] = ${projectId};
      `,
    ).should('deep.include', { ok: true });
  });

  after(() => {
    if (!projectId) return;
    cy.task('runSql', `
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (${mgrId}, ${memId});
      DELETE FROM [Notification]
      WHERE [project_id] = ${projectId};
      DELETE FROM [Feedback]
      WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${projectId});
      DELETE FROM [Resource]
      WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${projectId});
      DELETE FROM [Task] WHERE [project_id] = ${projectId};
      DELETE FROM [Sprint] WHERE [project_id] = ${projectId};
      DELETE FROM [Purpose] WHERE [project_id] = ${projectId};
      DELETE FROM [Project_Member] WHERE [project_id] = ${projectId};
      DELETE FROM [Project] WHERE [id] = ${projectId};
      DELETE FROM [User] WHERE [id] IN (${mgrId}, ${memId});
    `);
  });

  // =========================================================================
  // 1. Edit Task Details and Delete Task (TC-ET-01 .. TC-ET-08)
  // =========================================================================
  describe('Edit Task Details and Delete Task', () => {
    it('TC-ET-01: Manager updates assigned task sprint, purpose, and resource link', () => {
      insertSprint(projectId, 'Sprint Alpha', '2026-12-20', '2026-12-30').then((sprintId) => {
        insertPurpose(projectId, 'Backend API').then((purposeId) => {
          insertTask(projectId, memId, 'TB_ET01: API Spec Update', 'to-do').then((taskId) => {
            loginAs(MGR_USER);
            visitTaskBoard();

            cy.contains('h3', 'TB_ET01: API Spec Update', { timeout: 15_000 })
              .scrollIntoView()
              .click({ force: true });
            dialog().within(() => {
              cy.contains('button', /^Edit$/).click();
            });

            cy.intercept('PATCH', `**/api/*/projects/${projectId}/tasks/${taskId}`).as('patchTask');
            cy.intercept('POST', `**/api/*/projects/${projectId}/tasks/${taskId}/resources`).as('addRes');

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
            cy.task(
              'runSqlRows',
              `SELECT [url] FROM [Resource] WHERE [task_id] = ${taskId};`,
            ).then((res) => {
              expect(res.ok, res.error).to.eq(true);
              expect(res.rows.map((r) => r[0])).to.include('https://example.com/spec-doc');
            });
          });
        });
      });
    });

    it('TC-ET-02: Member sees core task sprint and purpose fields locked (disabled) on assigned task', () => {
      insertSprint(projectId, 'Sprint Lock', '2026-12-20', '2026-12-30').then((sprintId) => {
        insertPurpose(projectId, 'Core Lock').then((purposeId) => {
          insertTask(projectId, memId, 'TB_ET02: Locked Metadata', 'to-do', {
            sprintId,
            purposeId,
          });
          loginAs(MEM_USER);
          visitTaskBoard();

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
      insertSprint(projectId, 'Sprint Keep', '2026-12-20', '2026-12-30').then((sprintId) => {
        insertPurpose(projectId, 'Docs').then((purposeId) => {
          insertTask(projectId, memId, 'TB_ET03: Member Links', 'to-do', {
            sprintId,
            purposeId,
          }).then((taskId) => {
            cy.task(
              'runSql',
              `INSERT INTO [Resource] ([task_id], [url]) VALUES (${taskId}, N'https://example.com/old-link');`,
            ).should('deep.include', { ok: true });

            loginAs(MEM_USER);
            visitTaskBoard();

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
            cy.task(
              'runSqlRows',
              `SELECT [url] FROM [Resource] WHERE [task_id] = ${taskId};`,
            ).then((res) => {
              expect(res.ok, res.error).to.eq(true);
              expect(res.rows.map((r) => r[0])).to.deep.equal(['https://example.com/new-link']);
            });
          });
        });
      });
    });

    it('TC-ET-04: Member sees personal task core fields locked and edits resource link', () => {
      insertSprint(projectId, 'Personal Sprint', '2026-12-20', '2026-12-30').then((sprintId) => {
        insertPurpose(projectId, 'Personal Goal').then((purposeId) => {
          insertTask(projectId, memId, 'TB_ET04: Personal Edit', 'to-do', {
            personal: true,
            sprintId,
            purposeId,
          }).then((taskId) => {
            loginAs(MEM_USER);
            visitTaskBoard();

            cy.contains('h3', 'TB_ET04: Personal Edit', { timeout: 15_000 })
              .scrollIntoView()
              .click({ force: true });
            dialog().within(() => {
              cy.contains('button', /^Edit$/).click();
            });

            dialog().within(() => {
              cy.contains('label', 'Purpose').find('select').should('be.disabled');
              cy.contains('label', 'Sprint').find('select').should('be.disabled');
              cy.get('input[type="url"]').type('https://example.com/personal-note');
              cy.contains('button', 'Add link').click();
              cy.contains('button', 'Save changes').should('be.enabled').click();
            });

            cy.contains('Edit task', { timeout: 15_000 }).should('not.exist');
            cy.contains('personal-note', { timeout: 10_000 }).should('exist');
            queryTaskRow(taskId).should('deep.equal', ['to-do', sprintId, purposeId]);
            cy.task(
              'runSqlRows',
              `SELECT [url] FROM [Resource] WHERE [task_id] = ${taskId};`,
            ).then((res) => {
              expect(res.ok, res.error).to.eq(true);
              expect(res.rows.map((r) => r[0])).to.include('https://example.com/personal-note');
            });
          });
        });
      });
    });

    it('TC-ET-05: Manager deletes a pending-accept project task via confirmation modal', () => {
      insertTask(projectId, memId, 'TB_ET05: Delete Pending', 'pending-accept').then((taskId) => {
        loginAs(MGR_USER);
        visitTaskBoard();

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
      insertTask(projectId, memId, 'TB_ET06: Delete Personal', 'to-do', {
        personal: true,
      }).then((taskId) => {
        loginAs(MEM_USER);
        visitTaskBoard();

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

    it('TC-ET-07: Member PATCH metadata on assigned project task returns 403 (Turn 1 Bug Probe)', () => {
      insertSprint(projectId, 'Sprint Forbidden', '2026-12-20', '2026-12-30').then((sprintId) => {
        insertTask(projectId, memId, 'TB_ET07: Member Patch Probe', 'to-do').then((taskId) => {
          cy.request('POST', `${API_BASE}/auth/login`, {
            username: MEM_USER,
            password: TEST_PASS,
          })
            .its('body.token')
            .then((token) => {
              cy.request({
                method: 'PATCH',
                url: `${API_BASE}/${memId}/projects/${projectId}/tasks/${taskId}`,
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

    it('TC-ET-08: Manager DELETE on-going project task returns 409/403 instead of 500 (Turn 1 Bug Probe)', () => {
      insertTask(projectId, memId, 'TB_ET08: Delete Ongoing Probe', 'on-going').then((taskId) => {
        cy.request('POST', `${API_BASE}/auth/login`, {
          username: MGR_USER,
          password: TEST_PASS,
        })
          .its('body.token')
          .then((token) => {
            cy.request({
              method: 'DELETE',
              url: `${API_BASE}/${mgrId}/projects/${projectId}/tasks/${taskId}`,
              headers: { Authorization: `Bearer ${token}` },
              failOnStatusCode: false,
            })
              .its('status')
              .should('be.oneOf', [403, 409]);
          });
      });
    });
  });

  // =========================================================================
  // 2. Add Project Sprints & Purpose (TC-SP-01 .. TC-SP-06)
  // =========================================================================
  describe('Add Project Sprints & Purpose', () => {
    it('TC-SP-01: Manager creates a new project sprint via New sprint modal', () => {
      loginAs(MGR_USER);
      visitTaskBoard();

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
        `SELECT [name] FROM [Sprint] WHERE [project_id] = ${projectId} AND [name] = N'Sprint 1';`,
      ).then((res) => {
        expect(res.rows.length).to.eq(1);
      });
    });

    it('TC-SP-02: Manager creates a new project purpose via Organize tasks modal', () => {
      loginAs(MGR_USER);
      visitTaskBoard();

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
        `SELECT [description] FROM [Purpose] WHERE [project_id] = ${projectId} AND [description] = N'Backend API';`,
      ).then((res) => {
        expect(res.rows.length).to.eq(1);
      });
    });

    it('TC-SP-03: Rejects sprint creation when end date is before start date', () => {
      loginAs(MGR_USER);
      visitTaskBoard();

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
        url: `${API_BASE}/${mgrId}/projects/${projectId}/sprints`,
        body: { name: 'Bad Dates', start_date: '2026-12-25', end_date: '2026-12-10' },
        failOnStatusCode: false,
      })
        .its('status')
        .should('be.oneOf', [400, 422]);
    });

    it('TC-SP-04: Allows creating duplicate sprint name in the same project', () => {
      insertSprint(projectId, 'Sprint 1', '2026-12-10', '2026-12-15');
      loginAs(MGR_USER);
      visitTaskBoard();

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
        `SELECT COUNT(*) FROM [Sprint] WHERE [project_id] = ${projectId} AND [name] = N'Sprint 1';`,
      ).then((res) => {
        expect(res.rows[0][0]).to.eq(2);
      });
    });

    it('TC-SP-05: Allows creating duplicate purpose description in the same project', () => {
      insertPurpose(projectId, 'Backend API');
      loginAs(MGR_USER);
      visitTaskBoard();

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
        `SELECT COUNT(*) FROM [Purpose] WHERE [project_id] = ${projectId} AND [description] = N'Backend API';`,
      ).then((res) => {
        expect(res.rows[0][0]).to.eq(2);
      });
    });

    it('TC-SP-06: Member cannot access Organize tasks or create sprints/purposes (403)', () => {
      loginAs(MEM_USER);
      visitTaskBoard();

      cy.contains('button', 'Organize tasks').should('not.exist');
      cy.request({
        method: 'POST',
        url: `${API_BASE}/${memId}/projects/${projectId}/sprints`,
        body: { name: 'Unauthorized', start_date: '2026-12-20', end_date: '2026-12-30' },
        failOnStatusCode: false,
      })
        .its('status')
        .should('eq', 403);

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${memId}/projects/${projectId}/purposes`,
        body: { description: 'Unauthorized' },
        failOnStatusCode: false,
      })
        .its('status')
        .should('eq', 403);
    });
  });

  // =========================================================================
  // 3. Auto Division (TC-AD-01 .. TC-AD-07)
  // =========================================================================
  describe('Auto Division', () => {
    it('TC-AD-01: First-time Sprint Auto Division generates and applies new sprints via live Gemini', () => {
      insertTask(projectId, memId, 'TB_AD01: Auth Setup', 'to-do').then((t1) => {
        insertTask(projectId, memId, 'TB_AD01: Dashboard UI', 'to-do').then((t2) => {
          cy.intercept('GET', `**/api/${mgrId}/projects/${projectId}/sprint-proposals`).as('loadSprint');
          cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/sprint-proposals`).as('genSprint');
          cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/sprint-proposals/*/apply`).as('applySprint');

          loginAs(MGR_USER);
          visitTaskBoard();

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
      insertSprint(projectId, 'Existing Sprint', '2026-12-20', '2026-12-27').then((existingSprintId) => {
        insertTask(projectId, memId, 'TB_AD02: Locked Task', 'to-do', {
          sprintId: existingSprintId,
        }).then((lockedId) => {
          insertTask(projectId, memId, 'TB_AD02: New Backlog Task', 'to-do').then((newId) => {
            cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/sprint-proposals`).as('genSprint');
            cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/sprint-proposals/*/apply`).as('applySprint');

            loginAs(MGR_USER);
            visitTaskBoard();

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
      insertSprint(projectId, 'Manual Sprint', '2026-12-20', '2026-12-30').then((sprintId) => {
        insertTask(projectId, memId, 'TB_AD03: Manual Assign', 'to-do').then((taskId) => {
          loginAs(MGR_USER);
          visitTaskBoard();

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
      insertSprint(projectId, 'Full Sprint', '2026-12-20', '2026-12-30').then((sprintId) => {
        insertTask(projectId, memId, 'TB_AD04: Already Sprinted', 'to-do', { sprintId });

        loginAs(MGR_USER);
        visitTaskBoard();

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
      insertTask(projectId, memId, 'TB_AD05: Build REST Endpoint', 'to-do').then((t1) => {
        insertTask(projectId, memId, 'TB_AD05: Write Unit Tests', 'to-do').then((t2) => {
          cy.intercept('GET', `**/api/${mgrId}/projects/${projectId}/purpose-proposals`).as('loadPurpose');
          cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/purpose-proposals`).as('genPurpose');
          cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/purpose-proposals/*/apply`).as('applyPurpose');

          loginAs(MGR_USER);
          visitTaskBoard();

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
      insertPurpose(projectId, 'Existing Purpose').then((existingPurposeId) => {
        insertTask(projectId, memId, 'TB_AD06: Locked Purpose Task', 'to-do', {
          purposeId: existingPurposeId,
        }).then((lockedId) => {
          insertTask(projectId, memId, 'TB_AD06: New Unpurposed Task', 'to-do').then((newId) => {
            cy.intercept('GET', `**/api/${mgrId}/projects/${projectId}/purpose-proposals`).as('loadPurpose');
            cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/purpose-proposals`).as('genPurpose');
            cy.intercept('POST', `**/api/${mgrId}/projects/${projectId}/purpose-proposals/*/apply`).as('applyPurpose');

            loginAs(MGR_USER);
            visitTaskBoard();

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
      insertPurpose(projectId, 'Manual Purpose').then((purposeId) => {
        insertTask(projectId, memId, 'TB_AD07: Manual Purpose Task', 'to-do').then((taskId) => {
          loginAs(MGR_USER);
          visitTaskBoard();

          cy.contains('button', 'Organize tasks').click();
          dialog().within(() => {
            cy.get('[data-axis="purpose"]').click();
            cy.contains('label', 'TB_AD07: Manual Purpose Task').find('input[type="checkbox"]').check({ force: true });
            cy.get('[role="radiogroup"]').contains('label', 'Manual Purpose').find('input[type="radio"]').check({ force: true });
            cy.contains('button', 'Tag with purpose').should('be.enabled').click();
          });

          cy.contains('Purpose assignments saved.', { timeout: 10_000 }).should('exist');
          queryTaskRow(taskId).then((row) => expect(row[2]).to.eq(purposeId));

          cy.request({
            method: 'POST',
            url: `${API_BASE}/${memId}/projects/${projectId}/sprint-proposals`,
            body: {},
            failOnStatusCode: false,
          })
            .its('status')
            .should('eq', 403);
        });
      });
    });
  });

  // =========================================================================
  // 4. Progress Tracking & Task Status Update (TC-PT-01 .. TC-PT-08)
  // =========================================================================
  describe('Progress Tracking & Task Status Update', () => {
    it('TC-PT-01: Groups task board by None, Purpose, and Sprint', () => {
      insertSprint(projectId, 'Sprint G1', '2026-12-20', '2026-12-30').then((sprintId) => {
        insertPurpose(projectId, 'Frontend UI').then((purposeId) => {
          insertTask(projectId, memId, 'TB_PT01: Grouped Task', 'to-do', {
            sprintId,
            purposeId,
          });

          loginAs(MGR_USER);
          visitTaskBoard();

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
      insertSprint(projectId, 'Sprint F1', '2026-12-20', '2026-12-30').then((sprintId) => {
        insertTask(projectId, memId, 'TB_PT02: Matching Task', 'on-going', { sprintId });
        insertTask(projectId, memId, 'TB_PT02: Other Task', 'to-do');

        loginAs(MGR_USER);
        visitTaskBoard();

        cy.get('[aria-label="Filter by sprint"]').click();
        cy.get('[role="option"]').contains('Sprint F1').click();

        cy.get('[aria-label="Filter by status"]').click();
        cy.get('[role="option"]').contains('On Going').click();

        cy.contains('h3', 'TB_PT02: Matching Task').should('be.visible');
        cy.contains('h3', 'TB_PT02: Other Task').should('not.exist');
      });
    });

    it('TC-PT-03: Default assignee filter is All project members for Manager and own name for Member', () => {
      insertTask(projectId, mgrId, 'TB_PT03: Manager Task', 'to-do');
      insertTask(projectId, memId, 'TB_PT03: Member Task', 'to-do');

      loginAs(MGR_USER);
      visitTaskBoard();
      cy.get('[aria-label="Filter by member"]').should('contain.text', 'All project members');
      cy.contains('h3', 'TB_PT03: Manager Task').should('be.visible');
      cy.contains('h3', 'TB_PT03: Member Task').should('be.visible');

      loginAs(MEM_USER);
      visitTaskBoard();
      cy.get('[aria-label="Filter by member"]').should('contain.text', '(you)');
      cy.contains('h3', 'TB_PT03: Member Task').should('be.visible');
      cy.contains('h3', 'TB_PT03: Manager Task').should('not.exist');
    });

    it('TC-PT-04: Transitions task forward from Pending Accept -> To Do -> On Going -> In Review', () => {
      insertTask(projectId, memId, 'TB_PT04: Forward Flow', 'pending-accept').then((taskId) => {
        loginAs(MEM_USER);
        visitTaskBoard();

        // Pending Accept -> To Do
        keyboardDrag(taskId, 'ArrowRight');
        dialog().within(() => {
          cy.contains('button', 'Accept task').click();
        });
        queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('to-do'));

        // To Do -> On Going
        keyboardDrag(taskId, 'ArrowRight');
        dialog().within(() => {
          cy.contains('button', 'Move to On Going').click();
        });
        queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('on-going'));

        // On Going -> In Review
        keyboardDrag(taskId, 'ArrowRight');
        dialog().within(() => {
          cy.contains('button', 'Move to In Review').click();
        });
        queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('in-review'));
      });
    });

    it('TC-PT-05: Canceling status transition confirmation keeps task in original column', () => {
      insertTask(projectId, memId, 'TB_PT05: Cancel Move', 'to-do').then((taskId) => {
        loginAs(MEM_USER);
        visitTaskBoard();

        keyboardDrag(taskId, 'ArrowRight');
        dialog().within(() => {
          cy.contains('button', 'Cancel').click();
        });

        queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('to-do'));
      });
    });

    it('TC-PT-06: Blocks backward status transition in UI and API', () => {
      insertTask(projectId, memId, 'TB_PT06: Block Backward', 'on-going').then((taskId) => {
        loginAs(MEM_USER);
        visitTaskBoard();

        keyboardDrag(taskId, 'ArrowLeft');
        queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('on-going'));

        cy.request('POST', `${API_BASE}/auth/login`, {
          username: MEM_USER,
          password: TEST_PASS,
        })
          .its('body.token')
          .then((token) => {
            cy.request({
              method: 'PATCH',
              url: `${API_BASE}/${memId}/projects/${projectId}/tasks/${taskId}/status`,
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
      insertTask(projectId, memId, 'TB_PT07: Manager Accept', 'in-review').then((taskId) => {
        loginAs(MGR_USER);
        visitTaskBoard();

        keyboardDrag(taskId, 'ArrowRight');
        dialog().within(() => {
          cy.get('textarea[aria-label="Review"]').type('Looks great, accepted.');
          cy.contains('button', 'Submit review').should('be.enabled').click();
        });

        cy.contains('Accepted', { timeout: 10_000 }).should('exist');
        queryTaskRow(taskId).then((r) => expect(r[0]).to.eq('done'));
      });
    });

    it('TC-PT-08: Manager triggers rework on In Review task; unauthenticated /accept returns 401 (Turn 1 Bug Probe)', () => {
      insertTask(projectId, memId, 'TB_PT08: Rework Flow', 'in-review').then((reviewTaskId) => {
        insertTask(projectId, memId, 'TB_PT08: Unauth Accept Probe', 'pending-accept').then((pendingId) => {
          loginAs(MGR_USER);
          visitTaskBoard();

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
            cy.contains('button', 'Create task').should('be.enabled').click();
          });
          cy.wait('@createRework', { timeout: 15_000 }).its('response.statusCode').should('be.within', 200, 299);

          queryTaskRow(reviewTaskId).then((r) => expect(r[0]).to.eq('rework-requested'));

          // Turn 1 Real Bug Probe: task_router.py:497-505 lacks get_current_user_id dependency
          cy.request({
            method: 'POST',
            url: `${API_BASE}/${memId}/projects/${projectId}/tasks/${pendingId}/accept`,
            failOnStatusCode: false,
          })
            .its('status')
            .should('eq', 401);
        });
      });
    });

    it('TC-AD-08: Save, update, delete proposed sprint/purpose & apply sprint/purpose proposals', () => {
      cy.request('POST', `${API_BASE}/auth/login`, {
        username: MGR_USER,
        password: TEST_PASS,
      })
        .its('body.token')
        .then((mgrToken) => {
          insertSprint(projectId, 'Proposed Sprint Keep', '2026-12-20', '2026-12-27', 1).then((keepSprintId) => {
        insertSprint(projectId, 'Proposed Sprint Drop', '2026-12-28', '2027-01-04', 1).then((dropSprintId) => {
          insertPurpose(projectId, 'Proposed Purpose Keep', 1).then((keepPurposeId) => {
            insertPurpose(projectId, 'Proposed Purpose Drop', 1).then((dropPurposeId) => {
              insertTask(projectId, memId, 'TB_AD08: Proposal Save Task', 'to-do').then((taskId) => {
                cy.request({
                  method: 'PUT',
                  url: `${API_BASE}/${mgrId}/projects/${projectId}/sprint-proposals`,
                  headers: { Authorization: `Bearer ${mgrToken}` },
                  body: {
                    assignments: [{ task_id: taskId, sprint_id: keepSprintId }],
                    sprints: [
                      {
                        id: keepSprintId,
                        name: 'Proposed Sprint Updated',
                        description: 'Updated description',
                        start_date: '2026-12-21',
                        end_date: '2026-12-28',
                      },
                    ],
                    removed_sprint_ids: [dropSprintId],
                  },
                })
                  .its('status')
                  .should('eq', 200);

                cy.request({
                  method: 'PUT',
                  url: `${API_BASE}/${mgrId}/projects/${projectId}/purpose-proposals`,
                  headers: { Authorization: `Bearer ${mgrToken}` },
                  body: {
                    assignments: [{ task_id: taskId, purpose_id: keepPurposeId }],
                    purposes: [{ id: keepPurposeId, description: 'Proposed Purpose Updated' }],
                    removed_purpose_ids: [dropPurposeId],
                  },
                })
                  .its('status')
                  .should('eq', 200);

                cy.request({
                  method: 'POST',
                  url: `${API_BASE}/${mgrId}/projects/${projectId}/sprint-proposals/current/apply`,
                  headers: { Authorization: `Bearer ${mgrToken}` },
                  body: {},
                })
                  .its('status')
                  .should('eq', 200);

                cy.request({
                  method: 'POST',
                  url: `${API_BASE}/${mgrId}/projects/${projectId}/purpose-proposals/current/apply`,
                  headers: { Authorization: `Bearer ${mgrToken}` },
                  body: {},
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
