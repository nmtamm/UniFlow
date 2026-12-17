const API_BASE = 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MANAGER = `rr_mgr_${SUFFIX}`;
const MEMBER = `rr_mem_${SUFFIX}`;

function registerAndAttach(username, fullName, roleId) {
  cy.request({
    method: 'POST',
    url: `${API_BASE}/auth/register`,
    body: { username, password: TEST_PASS, full_name: fullName },
  }).its('status').should('eq', 201);

  cy.task('runSql', `
    INSERT INTO [Project_Member]
      ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
    SELECT 1, u.[id], N'cypress_rr_${username}', ${roleId}, 1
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
      1,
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

describe('Review and Rework management', () => {
  before(() => {
    registerAndAttach(MANAGER, 'Cypress Review Manager', 1);
    registerAndAttach(MEMBER, 'Cypress Review Member', 2);
  });

  after(() => {
    cy.task('runSql', `
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (
        SELECT [id] FROM [User] WHERE [user_name] IN (N'${MANAGER}', N'${MEMBER}')
      );
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (
        SELECT [id] FROM [User] WHERE [user_name] IN (N'${MANAGER}', N'${MEMBER}')
      );
      DELETE FROM [Feedback]
      WHERE [task_id] IN (
        SELECT [id] FROM [Task] WHERE [title] LIKE N'CYPRESS RR:%'
      );
      DELETE FROM [Task]
      WHERE [title] LIKE N'CYPRESS RR:%';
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
      cy.get('textarea').filter(':visible').last()
        .clear()
        .type('Address spacing and add the missing validation section.');
      cy.contains('button', 'Create task').should('be.enabled').click();
    });
    cy.wait('@createRework').its('response.statusCode').should('be.within', 200, 299);
    queryTaskStatus(title).should('eq', 'rework-requested');
  });

  it('manager accepts task submission and marks it done', () => {
    const title = 'CYPRESS RR: Manager accepts submission';
    insertTask(title, 'in-review');
    loginAs(MANAGER);
    openTaskByTitle(title);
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

  it('completion propagates from child task through all parent tasks', () => {
    const grandTitle = 'CYPRESS RR: Grandparent completion';
    const parentTitle = 'CYPRESS RR: Parent completion';
    const childTitle = 'CYPRESS RR: Deepest child completion';

    insertTask(grandTitle, 'rework-requested').then((grandId) => {
      insertTask(parentTitle, 'rework-requested', { parentTaskId: grandId }).then((parentId) => {
        insertTask(childTitle, 'in-review', { parentTaskId: parentId });
      });
    });

    loginAs(MANAGER);
    openTaskByTitle(childTitle);
    dialog().within(() => {
      cy.get('textarea[aria-label="Review"]')
        .clear()
        .type('Approved after all rework findings were resolved.');
      cy.contains('button', 'Submit review').should('be.enabled').click();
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
    insertTask(title, 'in-review');
    loginAs(MANAGER);
    openTaskByTitle(title);

    dialog().within(() => {
      cy.get('textarea[aria-label="Review"]').clear();
      cy.contains('button', 'Submit review').should('be.disabled');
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
});
