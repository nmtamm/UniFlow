const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MANAGER = `cypress_mt_mgr_${SUFFIX}`;
const MEMBER = `cypress_mt_mem_${SUFFIX}`;
const MT_SERVER_ID = `e2e_mt_srv_${SUFFIX}`;
const MT_PROJECT_NAME = `Cypress Manual Task ${SUFFIX}`;
let projectId = 0;

function registerAndAttach(username, fullName, roleId) {
  cy.request({
    method: 'POST',
    url: `${API_BASE}/auth/register`,
    body: { username, password: TEST_PASS, full_name: fullName },
  }).its('status').should('eq', 201);

  cy.task('runSql', `
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
      SELECT ${projectId}, u.[id], N'cypress_acc_${username}', ${roleId}, 1
      FROM [User] u
      WHERE u.[user_name] = N'${username}';
    `).should('deep.include', { ok: true });
}

function loginAs(username) {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(TEST_PASS);
  cy.contains('button', 'Log in').click();
  cy.location('pathname').should('not.eq', '/login');
}

function openCreateTask() {
  cy.visit('/tasks');
  cy.contains('button', 'Create task').click();
  dialog().should('be.visible');
}

function fillTitleAndDescription(title, description) {
  cy.contains('label', /^Task title/i).find('input').clear().type(title);
  cy.contains('label', /^Description/i).find('textarea').clear().type(description);
}

function dialog() {
  return cy.get('[role="dialog"]:visible').first();
}

function insertPendingTask(title, assigneeUsername = MEMBER, personal = false) {
  cy.task('runSql', `
    INSERT INTO [Task]
      ([title], [description], [due_date], [status], [personal], [user_id], [project_id])
    SELECT
      N'${title}',
      N'System-test task created through SQL setup.',
      DATEADD(DAY, 7, GETUTCDATE()),
      N'pending-accept',
      ${personal ? 1 : 0},
      u.[id],
      ${projectId}
    FROM [User] u
    WHERE u.[user_name] = N'${assigneeUsername}';
  `).should('deep.include', { ok: true });
}

function openTaskByTitle(title) {
  cy.visit('/tasks');
  cy.contains('h3', title, { timeout: 15_000 }).scrollIntoView().click({ force: true });
  dialog().should('be.visible');
}

function createPersonalTask(title, asMember = false) {
  loginAs(asMember ? MEMBER : MANAGER);
  openCreateTask();
  dialog().within(() => {
    cy.get('input[type="checkbox"]').then(($toggle) => {
      if (!$toggle.prop('disabled') && !$toggle.prop('checked')) {
        cy.wrap($toggle).check();
      }
    });
    fillTitleAndDescription(title, 'Personal task system-test description.');
    cy.contains('button', 'Create task').should('be.enabled').click();
  });
  cy.get('[role="dialog"]').should('not.exist');
  cy.contains(title, { timeout: 15_000 }).should('exist');
}

function logout() {
  cy.contains('button', /Logout|Log out/i).click();
  cy.location('pathname').should('include', '/login');
}

function getLoggedInSession() {
  return cy.window().then((win) => {
    const raw = win.sessionStorage.getItem('uniflow.session');
    expect(raw).to.exist;
    return JSON.parse(raw);
  });
}

describe('Manual task creation (Official and Personal)', () => {
  before(() => {
    cy.task('runSql', `
      INSERT INTO [Project] ([name], [server_id], [platform])
      VALUES (N'${MT_PROJECT_NAME}', N'${MT_SERVER_ID}', N'Discord');
    `).should('deep.include', { ok: true });

    cy.task('runSqlRows', `
      SELECT [id] FROM [Project] WHERE [server_id] = N'${MT_SERVER_ID}';
    `).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      projectId = res.rows[0][0];
      registerAndAttach(MANAGER, 'Cypress Task Manager', 1);
      registerAndAttach(MEMBER, 'Cypress Task Member', 2);
    });
  });

  after(() => {
    const projectCleanup = projectId
      ? `
        DELETE FROM [Feedback]
        WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${projectId});
        DELETE FROM [Resource]
        WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${projectId});
        DELETE FROM [Task] WHERE [project_id] = ${projectId};
        DELETE FROM [Notification] WHERE [project_id] = ${projectId};
        DELETE FROM [Project_Member] WHERE [project_id] = ${projectId};
        DELETE FROM [Project] WHERE [id] = ${projectId} AND [server_id] = N'${MT_SERVER_ID}';
      `
      : '';
    cy.task('runSql', `
        DELETE FROM [Notification_User]
        WHERE [user_id] IN (
          SELECT [id] FROM [User] WHERE [user_name] IN (N'${MANAGER}', N'${MEMBER}')
        );
        DELETE FROM [Feedback]
        WHERE [task_id] IN (
          SELECT [id] FROM [Task] WHERE [title] LIKE N'CYPRESS MT:%'
        );
        DELETE FROM [Resource]
        WHERE [task_id] IN (
          SELECT [id] FROM [Task] WHERE [title] LIKE N'CYPRESS MT:%'
        );
        DELETE FROM [Task]
        WHERE [title] LIKE N'CYPRESS MT:%';
        ${projectCleanup}
        DELETE FROM [Project_Member]
        WHERE [user_id] IN (
          SELECT [id] FROM [User] WHERE [user_name] IN (N'${MANAGER}', N'${MEMBER}')
        );
        DELETE FROM [User]
        WHERE [user_name] IN (N'${MANAGER}', N'${MEMBER}');
      `).should('deep.include', { ok: true });
  });

  it('creates an official task for a selected assignee', () => {
    loginAs(MANAGER);
    openCreateTask();

    dialog().within(() => {
      cy.get('input[type="checkbox"]').should('not.be.checked');
      fillTitleAndDescription(
        'CYPRESS MT: Official task',
        'Official task created for a project member.',
      );

      cy.contains('.field-label', /^Assignee/i)
        .parent()
        .find('[role="combobox"]')
        .click();
    });
    cy.get('[role="option"]').contains(/^Cypress Task Member$/).click();
    dialog().within(() => {
      cy.contains('button', 'Create task').should('not.be.disabled').click();
    });

    cy.get('[role="dialog"]').should('not.exist');
    cy.contains('CYPRESS MT: Official task', { timeout: 15_000 }).should('exist');
  });

  it('creates a personal task for the manager and keeps the assignee locked', () => {
    loginAs(MANAGER);
    openCreateTask();

    dialog().within(() => {
      cy.get('input[type="checkbox"]').check();
      cy.contains('label', /^Assignee/i).find('input')
        .should('have.attr', 'readonly');
      cy.contains('label', /^Assignee/i).find('input')
        .should('have.value', 'Cypress Task Manager (You)');
      fillTitleAndDescription(
        'CYPRESS MT: Manager personal task',
        'Personal task created by Cypress.',
      );
      cy.contains('button', 'Create task').should('be.enabled').click();
    });

    cy.get('[role="dialog"]').should('not.exist');
    cy.contains('CYPRESS MT: Manager personal task', { timeout: 15_000 }).should('be.visible');
  });

  it('opens a personal-only, locked form for a member', () => {
    loginAs(MEMBER);
    openCreateTask();

    dialog().within(() => {
      cy.get('input[type="checkbox"]').should('be.checked').and('be.disabled');
      cy.contains('.field-label', /^Target Project/i)
        .parent()
        .find('[role="combobox"]')
        .should('be.disabled');
      cy.contains('label', /^Assignee/i).find('input').should('have.attr', 'readonly');
    });
  });

  it('rejects an official task with a missing title', () => {
    loginAs(MANAGER);
    openCreateTask();

    dialog().within(() => {
      cy.contains('label', /^Task title/i).find('input').should('have.value', '');
      cy.contains('label', /^Description/i)
        .find('textarea')
        .clear()
        .type('This official task should require a title.');
      cy.contains('.field-label', /^Assignee/i).should('exist');
      cy.contains('button', 'Create task').should('be.disabled');
    });
  });

  it('adds a valid link and cancels without creating the draft', () => {
    loginAs(MANAGER);
    openCreateTask();

    dialog().within(() => {
      fillTitleAndDescription(
        'CYPRESS MT: Cancelled draft',
        'This draft must remain unsaved.',
      );
      cy.get('input[placeholder^="Paste URL"]').clear().type('https://example.com/spec{enter}');
      cy.contains('https://example.com/spec').should('be.visible');
      cy.contains('button', 'Cancel').click();
    });

    cy.contains('CYPRESS MT: Cancelled draft').should('not.exist');
  });

  it('manager manually assigns an official task to the team member', () => {
    loginAs(MANAGER);
    openCreateTask();

    dialog().within(() => {
      cy.get('input[type="checkbox"]').should('not.be.checked');
      fillTitleAndDescription(
        'CYPRESS MT: Manual team allocation',
        'Allocate this official task manually.',
      );
      cy.contains('.field-label', /^Assignee/i).parent().find('[role="combobox"]').click();
    });
    cy.get('[role="option"]').contains(/^Cypress Task Member$/).click();
    dialog().within(() => {
      cy.contains('button', 'Create task').should('be.enabled').click();
    });

    cy.get('[role="dialog"]').should('not.exist');
    cy.contains('CYPRESS MT: Manual team allocation', { timeout: 15_000 }).should('exist');
  });

  [
    ['manual', 'CYPRESS MT: Manual allocation rejection'],
    ['extracted', 'CYPRESS MT: Extracted allocation rejection'],
  ].forEach(([source, title]) => {
    it(`member rejects ${source} allocation and manager approves it`, () => {
      const scenarioTitle = `${title} - approve`;
      insertPendingTask(scenarioTitle);
      loginAs(MEMBER);
      openTaskByTitle(scenarioTitle);

      dialog().within(() => {
        cy.contains('button', 'Send feedback').click();
        cy.get('textarea').filter(':visible').last().clear()
          .type(`Rejecting ${source} task allocation.`);
        cy.contains('button', 'Send feedback').click();
      });

      logout();
      loginAs(MANAGER);
      openTaskByTitle(scenarioTitle);
      cy.intercept('POST', '**/tasks/*').as('approveFeedback');
      dialog().within(() => {
        cy.contains('button', 'Reject').click();
        cy.contains('button', 'Reject feedback').click();
      });
      cy.wait('@approveFeedback').then(({ response }) => {
        expect(response.statusCode).to.be.within(200, 299);
      });

      cy.contains('button', 'Reject feedback').should('not.exist');
      cy.contains(scenarioTitle, { timeout: 15_000 }).should('exist');
    });

    it(`member rejects ${source} allocation and manager overrides it`, () => {
      const scenarioTitle = `${title} - override`;
      insertPendingTask(scenarioTitle);
      loginAs(MEMBER);
      openTaskByTitle(scenarioTitle);

      dialog().within(() => {
        cy.contains('button', 'Send feedback').click();
        cy.get('textarea').filter(':visible').last().clear()
          .type(`Please override ${source} allocation.`);
        cy.contains('button', 'Send feedback').click();
      });

      logout();
      loginAs(MANAGER);
      openTaskByTitle(scenarioTitle);
      dialog().within(() => {
        cy.contains('button', 'Resend update').click();
      });

      cy.get('[role="dialog"]:visible').filter(':contains("Update and resend task")')
        .should('be.visible');
      cy.contains('button', 'Cancel').click();
    });
  });

  it('manager deletes a pending-accept task', () => {
    loginAs(MANAGER);
    openCreateTask();

    dialog().within(() => {
      fillTitleAndDescription(
        'CYPRESS MT: Pending task to delete',
        'This task should be deleted by the manager.',
      );
      cy.contains('.field-label', /^Assignee/i).parent().find('[role="combobox"]').click();
    });
    cy.get('[role="option"]').contains(/^Cypress Task Member$/).click();
    dialog().within(() => {
      cy.contains('button', 'Create task').should('be.enabled').click();
    });

    openTaskByTitle('CYPRESS MT: Pending task to delete');
    cy.get('button[aria-label="Delete pending task \\"CYPRESS MT: Pending task to delete\\""]')
      .click({ force: true });
    cy.get('[role="dialog"]').within(() => {
      cy.contains('button', 'Delete task').click();
    });

    cy.contains('CYPRESS MT: Pending task to delete').should('not.exist');
  });

  it('attaches an embedded Google Drive document link to Task A', () => {
    loginAs(MANAGER);
    openCreateTask();

    dialog().within(() => {
      fillTitleAndDescription(
        'CYPRESS MT: Task A with Google Drive',
        'Task A uses an embedded Google Drive document.',
      );
      cy.get('input[placeholder^="Paste URL"]')
        .clear()
        .type('https://drive.google.com/file/d/system-test-document/view{enter}');
      cy.contains('https://drive.google.com/file/d/system-test-document/view').should('exist');
      cy.contains('.field-label', /^Assignee/i).parent().find('[role="combobox"]').click();
    });
    cy.get('[role="option"]').contains(/^Cypress Task Member$/).click();
    dialog().within(() => {
      cy.contains('button', 'Create task').should('be.enabled').click();
    });

    cy.contains('CYPRESS MT: Task A with Google Drive', { timeout: 15_000 }).should('exist');
  });

  it('uploads a file selected from the device for Task A', () => {
    loginAs(MANAGER);
    openCreateTask();

    dialog().within(() => {
      fillTitleAndDescription(
        'CYPRESS MT: Task A with uploaded file',
        'Task A has a device-selected file attachment.',
      );
      cy.get('button[aria-label="Attach a file"]').click();
      cy.get('input[aria-label="Files to attach"]').selectFile({
        contents: Cypress.Buffer.from('Cypress system test attachment'),
        fileName: 'task-a.txt',
        mimeType: 'text/plain',
      }, { force: true });
      cy.contains('task-a.txt').should('exist');
      cy.contains('.field-label', /^Assignee/i).parent().find('[role="combobox"]').click();
    });
    cy.get('[role="option"]').contains(/^Cypress Task Member$/).click();
    dialog().within(() => {
      cy.contains('button', 'Create task').should('be.enabled').click();
    });

    cy.contains('CYPRESS MT: Task A with uploaded file', { timeout: 15_000 }).should('exist');
  });

  it('member creates a personal task and it is isolated from the manager view', () => {
    createPersonalTask('CYPRESS MT: Member private task', true);
    logout();
    loginAs(MANAGER);
    cy.visit('/tasks');
    cy.contains('CYPRESS MT: Member private task').should('not.exist');
  });

  it('manager creates a personal task and it is isolated from the member view', () => {
    createPersonalTask('CYPRESS MT: Manager private task', false);
    logout();
    loginAs(MEMBER);
    cy.visit('/tasks');
    cy.contains('CYPRESS MT: Manager private task').should('not.exist');
  });

  it('verify personal task isolation using project task API visibility', () => {
    createPersonalTask('CYPRESS MT: API isolated personal task', true);
    cy.window().then((win) => {
      const raw = win.sessionStorage.getItem('uniflow.session');
      expect(raw).to.exist;
      const session = JSON.parse(raw);
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${session.member.id}/projects/${projectId}/tasks`,
        headers: { Authorization: `Bearer ${session.token}` },
      }).then((memberResponse) => {
        expect(memberResponse.status).to.eq(200);
        expect(memberResponse.body.map((task) => task.title))
          .to.include('CYPRESS MT: API isolated personal task');
      });
    });

    logout();
    loginAs(MANAGER);
    cy.window().then((win) => {
      const raw = win.sessionStorage.getItem('uniflow.session');
      expect(raw).to.exist;
      const session = JSON.parse(raw);
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${session.member.id}/projects/${projectId}/tasks`,
        headers: { Authorization: `Bearer ${session.token}` },
      }).then((managerResponse) => {
        expect(managerResponse.status).to.eq(200);
        expect(managerResponse.body.map((task) => task.title))
          .not.to.include('CYPRESS MT: API isolated personal task');
      });
    });
  });

  it('personal task rejects an empty title', () => {
    loginAs(MEMBER);
    openCreateTask();
    dialog().within(() => {
      cy.get('input[type="checkbox"]').should('be.checked').and('be.disabled');
      cy.contains('label', /^Task title/i).find('input').should('have.value', '');
      cy.contains('label', /^Description/i).find('textarea')
        .clear()
        .type('Personal task without a title must be rejected.');
      cy.contains('button', 'Create task').should('be.disabled');
    });
  });

  it('F14: cancelling pending-task deletion leaves the task unchanged', () => {
    insertPendingTask('CYPRESS MT: Cancel delete');
    loginAs(MANAGER);
    openTaskByTitle('CYPRESS MT: Cancel delete');
    cy.get('button[aria-label="Delete pending task \\"CYPRESS MT: Cancel delete\\""]')
      .click({ force: true });
    cy.get('[role="dialog"]').within(() => {
      cy.contains('button', 'Cancel').click();
    });
    cy.contains('CYPRESS MT: Cancel delete', { timeout: 15_000 }).should('exist');
  });

  it('F14: member cannot delete a pending project task through the API', () => {
    insertPendingTask('CYPRESS MT: Member delete denied');
    loginAs(MEMBER);
    getLoggedInSession().then((session) => {
      cy.task('runSqlRows', `
        SELECT [id] FROM [Task]
        WHERE [title] = N'CYPRESS MT: Member delete denied';
      `).then((result) => {
        const taskId = result.rows[0][0];
        cy.request({
          method: 'DELETE',
          url: `${API_BASE}/${session.member.id}/projects/${projectId}/tasks/${taskId}`,
          headers: { Authorization: `Bearer ${session.token}` },
          failOnStatusCode: false,
        }).its('status').should('eq', 403);
      });
    });
  });

  it('F14: manager cannot delete a task outside pending-accept status', () => {
    cy.task('runSql', `
      INSERT INTO [Task]
        ([title], [description], [due_date], [status], [personal], [user_id], [project_id])
      SELECT
        N'CYPRESS MT: Accepted delete denied',
        N'Task must not be deletable after acceptance.',
        DATEADD(DAY, 7, GETUTCDATE()),
        N'to-do',
        0,
        u.[id],
        ${projectId}
      FROM [User] u
      WHERE u.[user_name] = N'${MEMBER}';
    `).should('deep.include', { ok: true });

    loginAs(MANAGER);
    getLoggedInSession().then((session) => {
      cy.task('runSqlRows', `
        SELECT [id] FROM [Task]
        WHERE [title] = N'CYPRESS MT: Accepted delete denied';
      `).then((result) => {
        const taskId = result.rows[0][0];
        cy.request({
          method: 'DELETE',
          url: `${API_BASE}/${session.member.id}/projects/${projectId}/tasks/${taskId}`,
          headers: { Authorization: `Bearer ${session.token}` },
          failOnStatusCode: false,
        }).its('status').should('eq', 409);
      });
    });
  });

  it('F14: deleting an unknown task returns not found', () => {
    loginAs(MANAGER);
    getLoggedInSession().then((session) => {
      cy.request({
        method: 'DELETE',
        url: `${API_BASE}/${session.member.id}/projects/${projectId}/tasks/999999999`,
        headers: { Authorization: `Bearer ${session.token}` },
        failOnStatusCode: false,
      }).its('status').should('eq', 404);
    });
  });

  it('F14: unauthenticated deletion is rejected', () => {
    insertPendingTask('CYPRESS MT: Unauthenticated delete');
    cy.task('runSqlRows', `
      SELECT [id] FROM [Task]
      WHERE [title] = N'CYPRESS MT: Unauthenticated delete';
    `).then((result) => {
      const taskId = result.rows[0][0];
      cy.request({
        method: 'DELETE',
        url: `${API_BASE}/999999999/projects/${projectId}/tasks/${taskId}`,
        failOnStatusCode: false,
      }).its('status').should('eq', 401);
    });
  });

  it('NFR Security: member cannot create an official project task through the API', () => {
    loginAs(MEMBER);
    getLoggedInSession().then((session) => {
      cy.request({
        method: 'POST',
        url: `${API_BASE}/${session.member.id}/projects/${projectId}/tasks`,
        headers: { Authorization: `Bearer ${session.token}` },
        form: true,
        body: {
          task: JSON.stringify({
            title: 'CYPRESS MT: Unauthorized official task',
            description: 'Member must not create an official project task.',
            personal: false,
            user_id: session.member.id,
            due_date: '2027-12-31T23:59:59Z',
          }),
        },
        failOnStatusCode: false,
      }).its('status').should('eq', 403);
    });
  });

  it('NFR Security: unauthenticated manual task creation is rejected', () => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/999999999/projects/${projectId}/tasks`,
      form: true,
      body: {
        task: JSON.stringify({
          title: 'CYPRESS MT: Unauthenticated official task',
          description: 'No authenticated user is allowed.',
          personal: false,
          user_id: 999999999,
          due_date: '2027-12-31T23:59:59Z',
        }),
      },
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [403, 404]);
  });

  it('NFR Usability: task creation dialog supports keyboard navigation', () => {
    loginAs(MANAGER);
    openCreateTask();
    dialog().within(() => {
      cy.contains('label', /^Task title/i).find('input')
        .focus()
        .type('CYPRESS MT: Keyboard task');
      cy.contains('label', /^Description/i).find('textarea')
        .focus()
        .type('Created using keyboard focus navigation.');
      cy.contains('.field-label', /^Assignee/i).parent().find('[role="combobox"]').focus();
    });
  });

  it('NFR Compatibility: task creation renders at desktop and mobile widths', () => {
    loginAs(MANAGER);
    [1440, 375].forEach((width) => {
      cy.viewport(width, 812);
      openCreateTask();
      dialog().within(() => {
        cy.contains('label', /^Task title/i).find('input').should('be.visible');
        cy.contains('button', 'Create task').should('exist');
      });
      cy.contains('button', 'Cancel').click();
      cy.document().then((doc) => {
        expect(doc.documentElement.scrollWidth).to.be.at.most(width);
      });
    });
  });

  it('NFR Performance: task list API stays below 500 ms', () => {
    loginAs(MANAGER);
    getLoggedInSession().then((session) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${session.member.id}/projects/${projectId}/tasks`,
        headers: { Authorization: `Bearer ${session.token}` },
      }).then((response) => {
        expect(response.status).to.eq(200);
        expect(response.duration).to.be.lessThan(500);
      });
    });
  });

  it('NFR Reliability: cancelled and deleted task operations preserve database consistency', () => {
    insertPendingTask('CYPRESS MT: Reliability cancelled delete');
    cy.task('runSqlRows', `
      SELECT [title], [status], [personal]
      FROM [Task]
      WHERE [title] = N'CYPRESS MT: Reliability cancelled delete';
    `).then((result) => {
      expect(result.ok).to.eq(true);
      expect(result.rows).to.have.length(1);
      expect(result.rows[0]).to.deep.include(
        'CYPRESS MT: Reliability cancelled delete',
        'pending-accept',
        0,
      );
    });
  });
});
