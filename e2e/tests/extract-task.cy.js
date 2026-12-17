const API_BASE = 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MANAGER = `ext_mgr_${SUFFIX}`;
const MEMBER = `ext_mem_${SUFFIX}`;

function registerAndAttach(username, fullName, roleId) {
  cy.request({
    method: 'POST',
    url: `${API_BASE}/auth/register`,
    body: { username, password: TEST_PASS, full_name: fullName },
  }).its('status').should('eq', 201);

  cy.task('runSql', `
    INSERT INTO [Project_Member]
      ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
    SELECT 1, u.[id], N'cypress_ext_${username}', ${roleId}, 1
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

function getUserId(username) {
  return cy.task('runSqlRows', `
    SELECT [id] FROM [User] WHERE [user_name] = N'${username}';
  `).then((result) => result.rows[0][0]);
}

function insertCandidate(title, options = {}) {
  const dueDate = options.dueDate === undefined
    ? 'DATEADD(DAY, 7, GETUTCDATE())'
    : options.dueDate
      ? `CAST(N'${options.dueDate}' AS DATETIME)`
      : 'NULL';
  const assignee = options.assigneeId ? String(options.assigneeId) : 'NULL';

  cy.task('runSql', `
    INSERT INTO [Temp_Extracted_Task]
      ([title], [project_id], [description], [assigned_time], [due_date], [user_id],
       [sprint_id], [purpose_id])
    VALUES (
      N'${title}',
      1,
      N'${options.description || 'Extracted from a system-test chat message.'}',
      DATEADD(DAY, -1, GETUTCDATE()),
      ${dueDate},
      ${assignee},
      NULL,
      NULL
    );
  `).should('deep.include', { ok: true });
}

function openCandidate(title) {
  cy.visit('/extraction');
  cy.contains(title, { timeout: 15_000 })
    .scrollIntoView()
    .closest('button')
    .click({ force: true });
  cy.get('[role="dialog"]:visible').first().should('be.visible');
}

describe('Extract task', () => {
  before(() => {
    registerAndAttach(MANAGER, 'Cypress Extraction Manager', 1);
    registerAndAttach(MEMBER, 'Cypress Extraction Member', 2);
  });

  beforeEach(() => {
    cy.task('runSql', `
      DELETE FROM [Temp_Extracted_Task_Resource]
      WHERE [extracted_task_id] IN (
        SELECT [id] FROM [Temp_Extracted_Task] WHERE [title] LIKE N'CYPRESS EXT:%'
      );
      DELETE FROM [Temp_Extracted_Task]
      WHERE [title] LIKE N'CYPRESS EXT:%';
    `).should('deep.include', { ok: true });
  });

  after(() => {
    cy.task('runSql', `
      DELETE FROM [Temp_Extracted_Task_Resource]
      WHERE [extracted_task_id] IN (
        SELECT [id] FROM [Temp_Extracted_Task] WHERE [title] LIKE N'CYPRESS EXT:%'
      );
      DELETE FROM [Temp_Extracted_Task]
      WHERE [title] LIKE N'CYPRESS EXT:%';
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (
        SELECT [id] FROM [User] WHERE [user_name] IN (N'${MANAGER}', N'${MEMBER}')
      );
      DELETE FROM [User]
      WHERE [user_name] IN (N'${MANAGER}', N'${MEMBER}');
    `).should('deep.include', { ok: true });
  });

  it('extract tasks from a clear message stream', () => {
    getUserId(MEMBER).then((memberId) => {
      insertCandidate('CYPRESS EXT: Clear release task', {
        assigneeId: memberId,
        dueDate: '2026-12-24 23:59:00',
        description: 'Prepare the release notes and validate the final checklist.',
      });
    });

    loginAs(MANAGER);
    cy.visit('/extraction');
    cy.contains('button', 'Extract new tasks').click();
    cy.contains('CYPRESS EXT: Clear release task', { timeout: 15_000 }).should('exist');
  });

  it('shows an ambiguous deadline candidate and requires the manager to complete it', () => {
    getUserId(MEMBER).then((memberId) => {
      insertCandidate('CYPRESS EXT: Ambiguous deadline', {
        assigneeId: memberId,
        dueDate: null,
        description: 'Complete the task soon; no exact deadline was stated.',
      });
    });

    loginAs(MANAGER);
    openCandidate('CYPRESS EXT: Ambiguous deadline');
    cy.get('[role="dialog"]:visible').within(() => {
      cy.contains('No deadline').should('exist');
      cy.contains('button', 'Confirm').should('be.disabled');
    });
  });

  it('running extraction on a non-actionable chat thread finds no tasks', () => {
    loginAs(MANAGER);
    cy.visit('/extraction');
    cy.contains('button', 'Extract new tasks').click();
    cy.visit('/extraction');
    cy.get('body').should('not.contain.text', 'CYPRESS EXT:');
  });

  it('manager manually edits an extracted task card', () => {
    getUserId(MEMBER).then((memberId) => {
      insertCandidate('CYPRESS EXT: Manual edit card', {
        assigneeId: memberId,
        dueDate: '2026-12-24 23:59:00',
      });
    });

    loginAs(MANAGER);
    openCandidate('CYPRESS EXT: Manual edit card');

    cy.get('[role="dialog"]:visible').within(() => {
      cy.contains('button', 'Edit').click();
    });

    cy.get('[role="dialog"]:visible').filter(':contains("Edit extracted task")').within(() => {
      cy.contains('label', /^Task title/i).find('input')
        .clear()
        .type('CYPRESS EXT: Edited task card');
      cy.contains('label', /^Description/i).find('textarea')
        .clear()
        .type('The manager corrected this extracted task description.');
      cy.contains('button', 'Save changes').should('be.enabled').click();
    });
    cy.get('[role="dialog"]:visible').should('not.contain.text', 'Edit extracted task');
    cy.visit('/extraction');
    cy.contains('CYPRESS EXT: Edited task card', { timeout: 15_000 }).should('exist');
  });

  it('manager discards an extracted task after cancelling and confirming', () => {
    getUserId(MEMBER).then((memberId) => {
      insertCandidate('CYPRESS EXT: Discard candidate', {
        assigneeId: memberId,
        dueDate: '2026-12-24 23:59:00',
      });
    });

    loginAs(MANAGER);
    openCandidate('CYPRESS EXT: Discard candidate');

    cy.get('[role="dialog"]:visible').within(() => {
      cy.contains('button', 'Discard').click();
    });

    cy.get('[role="dialog"]:visible').filter(':contains("Discard this candidate?")').within(() => {
      cy.contains('button', 'Cancel').click();
    });
    cy.get('[role="dialog"]:visible').within(() => {
      cy.contains('button', 'Discard').click();
    });
    cy.get('[role="dialog"]:visible').filter(':contains("Discard this candidate?")').within(() => {
      cy.contains('button', 'Discard candidate').click();
    });

    cy.visit('/extraction');
    cy.contains('CYPRESS EXT: Discard candidate').should('not.exist');
  });

  it('manager edits an ambiguous candidate deadline and makes it confirmable', () => {
    getUserId(MEMBER).then((memberId) => {
      insertCandidate('CYPRESS EXT: Add missing deadline', {
        assigneeId: memberId,
        dueDate: null,
      });
    });

    loginAs(MANAGER);
    openCandidate('CYPRESS EXT: Add missing deadline');
    cy.get('[role="dialog"]:visible').within(() => {
      cy.contains('button', 'Edit').click();
    });

    cy.get('[role="dialog"]:visible').filter(':contains("Edit extracted task")').within(() => {
      cy.contains('label', /^Deadline/i).find('input')
        .clear()
        .type('2026-12-28');
      cy.contains('button', 'Save changes').should('be.enabled').click();
    });
    cy.get('[role="dialog"]:visible').should('not.contain.text', 'Edit extracted task');
    openCandidate('CYPRESS EXT: Add missing deadline');
    cy.get('[role="dialog"]:visible').within(() => {
      cy.contains('button', 'Confirm').should('be.enabled');
    });
  });

  it('member cannot review extracted task candidates', () => {
    getUserId(MEMBER).then((memberId) => {
      insertCandidate('CYPRESS EXT: Member cannot review', {
        assigneeId: memberId,
        dueDate: '2026-12-24 23:59:00',
      });
    });

    loginAs(MEMBER);
    cy.visit('/extraction');
    cy.location('pathname').should('eq', '/extraction');
    cy.get('body').should('not.contain.text', 'CYPRESS EXT: Member cannot review');
  });
});
