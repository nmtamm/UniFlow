const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MANAGER = `rr_mgr_${SUFFIX}`;
const MEMBER = `rr_mem_${SUFFIX}`;
const RR_SERVER_ID = `e2e_rr_srv_${SUFFIX}`;
const RR_PROJECT_NAME = `Cypress Review Rework ${SUFFIX}`;
let projectId = 0;

function registerAndAttach(username, fullName, roleId) {
  cy.request({
    method: 'POST',
    url: `${API_BASE}/auth/register`,
    body: { username, password: TEST_PASS, full_name: fullName },
  }).its('status').should('eq', 201);

  cy.task('runSql', `
    INSERT INTO [Project_Member]
      ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
    SELECT ${projectId}, u.[id], N'cypress_rr_${username}', ${roleId}, 1, 0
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

function dialog() {
  return cy.get('[role="dialog"]:visible').first();
}

function openTaskByTitle(title) {
  cy.visit('/tasks');
  cy.contains('h3', title, { timeout: 15_000 }).scrollIntoView().click({ force: true });
  dialog().should('be.visible');
}

function openApprovalByDraggingToDone(taskId) {
  cy.visit('/tasks');
  cy.get(`[aria-label="Drag handle for task ${taskId}"]`, { timeout: 15_000 })
    .scrollIntoView()
    .focus()
    .trigger('keydown', { keyCode: 32, which: 32, key: ' ', force: true })
    .wait(120)
    .trigger('keydown', { keyCode: 39, which: 39, key: 'ArrowRight', force: true })
    .wait(120)
    .trigger('keydown', { keyCode: 32, which: 32, key: ' ', force: true });
  dialog().should('be.visible');
}

function insertTask(title, status, options = {}) {
  const assignee = options.assignee || MEMBER;
  const parentTaskId = options.parentTaskId || 'NULL';
  cy.task('runSql', `
    INSERT INTO [Task]
      ([title], [description], [due_date], [status], [personal], [user_id], [project_id],
       [parent_task_id])
    SELECT
      N'${title}',
      N'Cypress Review and Rework system-test task.',
      DATEADD(DAY, 7, GETUTCDATE()),
      N'${status}',
      0,
      u.[id],
      ${projectId},
      ${parentTaskId}
    FROM [User] u
    WHERE u.[user_name] = N'${assignee}';
  `).should('deep.include', { ok: true });

  return cy.task('runSqlRows', `
    SELECT TOP 1 [id]
    FROM [Task]
    WHERE [title] = N'${title}'
    ORDER BY [id] DESC;
  `).then((result) => {
    if (!result.ok) throw new Error(result.error);
    return result.rows[0][0];
  });
}

function queryTaskStatus(title) {
  return cy.task('runSqlRows', `
    SELECT [status]
    FROM [Task]
    WHERE [title] = N'${title}';
  `).then((result) => {
    expect(result.ok).to.eq(true);
    return result.rows[0]?.[0];
  });
}

function getLoggedInSession() {
  return cy.window().then((win) => {
    const raw = win.sessionStorage.getItem('uniflow.session');
    expect(raw).to.exist;
    return JSON.parse(raw);
  });
}

describe('System Test (Cypress): UC 2.21 Review & Rework Management', () => {
  before(() => {
    cy.task('runSql', `
      INSERT INTO [Project] ([name], [server_id], [platform])
      VALUES (N'${RR_PROJECT_NAME}', N'${RR_SERVER_ID}', N'Discord');
    `).should('deep.include', { ok: true });

    cy.task('runSqlRows', `
      SELECT [id] FROM [Project] WHERE [server_id] = N'${RR_SERVER_ID}';
    `).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      projectId = res.rows[0][0];
      registerAndAttach(MANAGER, 'Cypress Review Manager', 1);
      registerAndAttach(MEMBER, 'Cypress Review Member', 2);
    });
  });

  after(() => {
    const projectCleanup = projectId
      ? `
        DELETE FROM [Notification_User]
        WHERE [notification_id] IN (SELECT [id] FROM [Notification] WHERE [project_id] = ${projectId});
        DELETE FROM [Feedback]
        WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${projectId});
        DELETE FROM [Resource]
        WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = ${projectId});
        UPDATE [Task] SET [parent_task_id] = NULL WHERE [project_id] = ${projectId};
        DELETE FROM [Task] WHERE [project_id] = ${projectId};
        DELETE FROM [Notification] WHERE [project_id] = ${projectId};
        DELETE FROM [Project_Member] WHERE [project_id] = ${projectId};
        DELETE FROM [Project] WHERE [id] = ${projectId} AND [server_id] = N'${RR_SERVER_ID}';
      `
      : '';
    cy.task('runSql', `
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (
        SELECT [id] FROM [User] WHERE [user_name] IN (N'${MANAGER}', N'${MEMBER}')
      );
      DELETE FROM [Feedback]
      WHERE [task_id] IN (
        SELECT [id] FROM [Task] WHERE [title] LIKE N'CYPRESS RR:%'
      );
      DELETE FROM [Resource]
      WHERE [task_id] IN (
        SELECT [id] FROM [Task] WHERE [title] LIKE N'CYPRESS RR:%'
      );
      UPDATE [Task] SET [parent_task_id] = NULL WHERE [title] LIKE N'CYPRESS RR:%';
      DELETE FROM [Task]
      WHERE [title] LIKE N'CYPRESS RR:%';
      ${projectCleanup}
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (
        SELECT [id] FROM [User] WHERE [user_name] IN (N'${MANAGER}', N'${MEMBER}')
      );
      DELETE FROM [User]
      WHERE [user_name] IN (N'${MANAGER}', N'${MEMBER}');
    `).should('deep.include', { ok: true });
  });

  it('rejected deliverable in review triggers rework', () => {
    const title = 'CYPRESS RR: Rejected deliverable';
    insertTask(title, 'in-review');
    loginAs(MANAGER);
    openTaskByTitle(title);
    cy.intercept('POST', '**/tasks').as('createRework');

    dialog().within(() => {
      cy.contains('button', 'Rework').click();
      cy.get('textarea[aria-label="Review"]')
        .clear()
        .type('Please correct the deliverable and resubmit.');
      cy.contains('button', 'Continue to rework').should('be.enabled').click();
    });

    cy.get('[role="dialog"]:visible').should('contain.text', 'Create a rework task');
    dialog().within(() => {
      cy.contains('button', 'Create rework task').should('be.disabled');
      cy.contains('label', 'Task title').find('input').should('have.value', '')
        .type('Correct spacing and validation');
      cy.get('textarea').filter(':visible').last()
        .clear()
        .type('Address spacing and add the missing validation section.');
      cy.contains('button', 'Create rework task').should('be.enabled').click();
    });
    cy.wait('@createRework').its('response.statusCode').should('be.within', 200, 299);
    queryTaskStatus(title).should('eq', 'rework-requested');
  });

  it('manager accepts task submission and marks it done', () => {
    const title = 'CYPRESS RR: Manager accepts submission';
    insertTask(title, 'in-review').then((taskId) => {
      loginAs(MANAGER);
      openApprovalByDraggingToDone(taskId);
      cy.intercept('PATCH', '**/tasks/*/status').as('approveTask');

    dialog().within(() => {
      cy.get('textarea[aria-label="Review"]')
        .clear()
        .type('Accepted. The deliverable meets the requirements.');
      cy.contains('button', 'Submit review').should('be.enabled').click();
    });
      cy.wait('@approveTask').its('response.statusCode').should('be.within', 200, 299);
      cy.get('[role="dialog"]').should('contain.text', 'Accepted');
      queryTaskStatus(title).should('eq', 'done');
    });
  });

  it('completion propagates from child task through all parent tasks', () => {
    const grandTitle = 'CYPRESS RR: Grandparent completion';
    const parentTitle = 'CYPRESS RR: Parent completion';
    const childTitle = 'CYPRESS RR: Deepest child completion';

    insertTask(grandTitle, 'rework-requested').then((grandId) => {
      insertTask(parentTitle, 'rework-requested', { parentTaskId: grandId }).then((parentId) => {
        insertTask(childTitle, 'in-review', { parentTaskId: parentId }).then((childId) => {
          loginAs(MANAGER);
          openApprovalByDraggingToDone(childId);
          dialog().within(() => {
            cy.get('textarea[aria-label="Review"]')
              .clear()
              .type('Approved after all rework findings were resolved.');
            cy.contains('button', 'Submit review').should('be.enabled').click();
          });
        });
      });
    });

    cy.get('[role="dialog"]').should('contain.text', 'Accepted');
    queryTaskStatus(childTitle).should('eq', 'done');
    queryTaskStatus(parentTitle).should('eq', 'done');
    queryTaskStatus(grandTitle).should('eq', 'done');
  });

  it('rework review text is required', () => {
    const title = 'CYPRESS RR: Rework requires review';
    insertTask(title, 'in-review');
    loginAs(MANAGER);
    openTaskByTitle(title);

    dialog().within(() => {
      cy.contains('button', 'Rework').click();
      cy.get('textarea[aria-label="Review"]').clear();
      cy.contains('button', 'Continue to rework').should('be.disabled');
    });
  });

  it('acceptance review text is required', () => {
    const title = 'CYPRESS RR: Acceptance requires review';
    insertTask(title, 'in-review').then((taskId) => {
      loginAs(MANAGER);
      openApprovalByDraggingToDone(taskId);

      dialog().within(() => {
        cy.get('textarea[aria-label="Review"]').clear();
        cy.contains('button', 'Submit review').should('be.disabled');
      });
    });
  });

  it('member cannot evaluate or approve a project task', () => {
    const title = 'CYPRESS RR: Member cannot evaluate';
    insertTask(title, 'in-review');
    loginAs(MEMBER);
    openTaskByTitle(title);

    dialog().within(() => {
      cy.contains('This task is currently in manager review').should('exist');
      cy.contains('button', 'Rework').should('not.exist');
      cy.contains('button', 'Submit review').should('not.exist');
    });
  });

  it('rework cannot be created when parent already has an open rework child', () => {
    const title = 'CYPRESS RR: Parent with open child';
    insertTask(title, 'in-review').then((parentId) => {
      insertTask('CYPRESS RR: Existing open rework child', 'to-do', { parentTaskId: parentId });
    });
    loginAs(MANAGER);
    openTaskByTitle(title);

    dialog().within(() => {
      cy.contains('button', 'Rework').should('not.exist');
      cy.contains('Rework requested').should('exist');
      cy.get('textarea[aria-label="Review"]').should('not.exist');
      cy.contains('button', 'Submit review').should('not.exist');
    });
  });

  it('manager cannot approve a task while an open rework child exists', () => {
    const title = 'CYPRESS RR: Cannot approve open child';
    insertTask(title, 'in-review').then((parentId) => {
      insertTask('CYPRESS RR: Blocking open child', 'to-do', { parentTaskId: parentId });
    });
    loginAs(MANAGER);
    openTaskByTitle(title);

    dialog().within(() => {
      cy.contains('Rework requested').should('exist');
      cy.get('textarea[aria-label="Review"]').should('not.exist');
      cy.contains('button', 'Submit review').should('not.exist');
      cy.contains('button', 'Rework').should('not.exist');
    });
  });

  it('personal task member can review their own in-review work', () => {
    const title = 'CYPRESS RR: Personal member self-review';
    cy.task('runSql', `
      INSERT INTO [Task]
        ([title], [description], [due_date], [status], [personal], [user_id], [project_id])
      SELECT
        N'${title}',
        N'Member personal work submitted for self-review.',
        DATEADD(DAY, 7, GETUTCDATE()),
        N'in-review',
        1,
        u.[id],
        ${projectId}
      FROM [User] u
      WHERE u.[user_name] = N'${MEMBER}';
    `).should('deep.include', { ok: true });

    cy.task('runSqlRows', `
      SELECT [id] FROM [Task] WHERE [title] = N'${title}';
    `).then((result) => {
      const taskId = result.rows[0][0];
      cy.request({
        method: 'POST',
        url: `${API_BASE}/auth/login`,
        body: { username: MEMBER, password: TEST_PASS },
      }).then((login) => {
        cy.request({
          method: 'PATCH',
          url: `${API_BASE}/${login.body.user.id}/projects/${projectId}/tasks/${taskId}/status`,
          headers: { Authorization: `Bearer ${login.body.token}` },
          body: {
            expected_status: 'in-review',
            status: 'done',
            review: 'Personal deliverable complete and self-reviewed.',
          },
        }).its('status').should('eq', 200);
      });
    });
    queryTaskStatus(title).should('eq', 'done');
  });

  it('NFR Security: member cannot approve through the status API', () => {
    const title = 'CYPRESS RR: API member approval denied';
    insertTask(title, 'in-review').then((taskId) => {
      loginAs(MEMBER);
      getLoggedInSession().then((session) => {
        cy.request({
          method: 'PATCH',
          url: `${API_BASE}/${session.member.id}/projects/${projectId}/tasks/${taskId}/status`,
          headers: { Authorization: `Bearer ${session.token}` },
          body: {
            expected_status: 'in-review',
            status: 'done',
            review: 'Unauthorized member approval.',
          },
          failOnStatusCode: false,
        }).its('status').should('eq', 403);
      });
    });
  });

  it('NFR Security: cross-account review request is rejected', () => {
    const title = 'CYPRESS RR: API cross-account denied';
    insertTask(title, 'in-review').then((taskId) => {
      loginAs(MANAGER);
      getLoggedInSession().then((managerSession) => {
        cy.request({
          method: 'POST',
          url: `${API_BASE}/auth/login`,
          body: { username: MEMBER, password: TEST_PASS },
        }).then((memberLogin) => {
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${managerSession.member.id}/projects/${projectId}/tasks/${taskId}/status`,
            headers: { Authorization: `Bearer ${memberLogin.body.token}` },
            body: {
              expected_status: 'in-review',
              status: 'done',
              review: 'Cross-account attempt.',
            },
            failOnStatusCode: false,
          }).its('status').should('eq', 403);
        });
      });
    });
  });

  it('NFR Security: unauthenticated status update is rejected', () => {
    const title = 'CYPRESS RR: API unauthenticated denied';
    insertTask(title, 'in-review').then((taskId) => {
      cy.request({
        method: 'PATCH',
        url: `${API_BASE}/999999999/projects/${projectId}/tasks/${taskId}/status`,
        body: {
          expected_status: 'in-review',
          status: 'done',
          review: 'Unauthenticated attempt.',
        },
        failOnStatusCode: false,
      }).its('status').should('eq', 401);
    });
  });

  it('NFR Reliability: optimistic-lock mismatch preserves the original status', () => {
    const title = 'CYPRESS RR: Optimistic lock mismatch';
    insertTask(title, 'in-review').then((taskId) => {
      loginAs(MANAGER);
      getLoggedInSession().then((session) => {
        cy.request({
          method: 'PATCH',
          url: `${API_BASE}/${session.member.id}/projects/${projectId}/tasks/${taskId}/status`,
          headers: { Authorization: `Bearer ${session.token}` },
          body: {
            expected_status: 'to-do',
            status: 'done',
            review: 'Stale expected status must not change the task.',
          },
          failOnStatusCode: false,
        }).its('status').should('be.within', 409, 409);
      });
      queryTaskStatus(title).should('eq', 'in-review');
    });
  });

  it('NFR Usability: review controls support keyboard focus', () => {
    const title = 'CYPRESS RR: Keyboard review';
    insertTask(title, 'in-review');
    loginAs(MANAGER);
    openTaskByTitle(title);
    dialog().within(() => {
      cy.get('textarea[aria-label="Review"]')
        .focus()
        .type('Keyboard review text.');
      cy.get('textarea[aria-label="Review"]').should('be.focused');
    });
  });

  it('NFR Compatibility: review dialog renders at desktop and mobile widths', () => {
    const title = 'CYPRESS RR: Responsive review';
    insertTask(title, 'in-review');
    loginAs(MANAGER);
    [1440, 375].forEach((width) => {
      cy.viewport(width, 812);
      openTaskByTitle(title);
      dialog().within(() => {
        cy.get('textarea[aria-label="Review"]').scrollIntoView().should('be.visible');
      });
      cy.document().then((doc) => {
        expect(doc.documentElement.scrollWidth).to.be.at.most(width);
      });
      cy.get('body').type('{esc}');
    });
  });

  it('NFR Performance: review status API stays below 500 ms', () => {
    const title = 'CYPRESS RR: API latency review';
    insertTask(title, 'in-review').then((taskId) => {
      loginAs(MANAGER);
      getLoggedInSession().then((session) => {
        cy.request({
          method: 'PATCH',
          url: `${API_BASE}/${session.member.id}/projects/${projectId}/tasks/${taskId}/status`,
          headers: { Authorization: `Bearer ${session.token}` },
          body: {
            expected_status: 'in-review',
            status: 'done',
            review: 'Latency review completed.',
          },
        }).then((response) => {
          expect(response.status).to.eq(200);
          expect(response.duration).to.be.lessThan(500);
        });
      });
    });
  });
});
