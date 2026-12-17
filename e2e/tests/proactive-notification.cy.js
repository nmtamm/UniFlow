const API_BASE = 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MEMBER = `pn_mem_${SUFFIX}`;
const MANAGER = `pn_mgr_${SUFFIX}`;

function registerAndAttach(username, fullName, roleId) {
  cy.request({
    method: 'POST',
    url: `${API_BASE}/auth/register`,
    body: { username, password: TEST_PASS, full_name: fullName },
  }).its('status').should('eq', 201);

  cy.task('runSql', `
    INSERT INTO [Project_Member]
      ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
    SELECT 1, u.[id], N'cypress_pn_${username}', ${roleId}, 1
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

function insertTask(title, status, assigneeUsername, personal = false) {
  cy.task('runSql', `
    INSERT INTO [Task]
      ([title], [description], [due_date], [status], [personal], [user_id], [project_id])
    SELECT
      N'${title}',
      N'Cypress proactive-notification system-test task.',
      DATEADD(DAY, 7, GETUTCDATE()),
      N'${status}',
      ${personal ? 1 : 0},
      u.[id],
      1
    FROM [User] u
    WHERE u.[user_name] = N'${assigneeUsername}';
  `).should('deep.include', { ok: true });
}

function setUnread(username, unread) {
  cy.task('runSql', `
    UPDATE [Project_Member]
    SET [is_read_remind] = ${unread ? 0 : 1}
    WHERE [project_id] = 1
      AND [user_id] = (SELECT [id] FROM [User] WHERE [user_name] = N'${username}');
  `).should('deep.include', { ok: true });
}

function getMemberId(username) {
  return cy.task('runSqlRows', `
    SELECT [id] FROM [User] WHERE [user_name] = N'${username}';
  `).then((result) => result.rows[0][0]);
}

describe('Proactive notification', () => {
  before(() => {
    registerAndAttach(MEMBER, 'Cypress Notification Member', 2);
    registerAndAttach(MANAGER, 'Cypress Notification Manager', 1);
  });

  after(() => {
    cy.task('runSql', `
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (
        SELECT [id] FROM [User] WHERE [user_name] IN (N'${MEMBER}', N'${MANAGER}')
      );
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (
        SELECT [id] FROM [User] WHERE [user_name] IN (N'${MEMBER}', N'${MANAGER}')
      );
      DELETE FROM [Feedback]
      WHERE [task_id] IN (
        SELECT [id] FROM [Task] WHERE [title] LIKE N'CYPRESS PN:%'
      );
      DELETE FROM [Task]
      WHERE [title] LIKE N'CYPRESS PN:%';
      DELETE FROM [User]
      WHERE [user_name] IN (N'${MEMBER}', N'${MANAGER}');
    `).should('deep.include', { ok: true });
  });

  it('triggers automated reminder for a pending-assignment task', () => {
    insertTask('CYPRESS PN: Pending assignment reminder', 'pending-accept', MEMBER);
    setUnread(MEMBER, true);
    getMemberId(MEMBER).then((memberId) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${memberId}/reminders`,
        qs: { project_id: 1, scope: 'self' },
      }).then((response) => {
        expect(response.status).to.eq(200);
        expect(response.body.some((item) =>
          item.task.title === 'CYPRESS PN: Pending assignment reminder',
        )).to.eq(true);
      });
    });
  });

  it('triggers automated reminder for to-do and on-going tasks', () => {
    insertTask('CYPRESS PN: To-do reminder', 'to-do', MEMBER);
    insertTask('CYPRESS PN: On-going reminder', 'on-going', MEMBER);
    setUnread(MEMBER, true);
    getMemberId(MEMBER).then((memberId) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${memberId}/reminders`,
        qs: { project_id: 1, scope: 'self' },
      }).then((response) => {
        const titles = response.body.map((item) => item.task.title);
        expect(titles).to.include('CYPRESS PN: To-do reminder');
        expect(titles).to.include('CYPRESS PN: On-going reminder');
      });
    });
  });

  it('triggers manager reminder for an in-review task', () => {
    insertTask('CYPRESS PN: Manager review reminder', 'in-review', MEMBER);
    setUnread(MANAGER, true);
    getMemberId(MANAGER).then((managerId) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${managerId}/reminders`,
        qs: { project_id: 1, scope: 'team' },
      }).then((response) => {
        expect(response.status).to.eq(200);
        expect(response.body.some((item) =>
          item.audience === 'manager'
          && item.task.title === 'CYPRESS PN: Manager review reminder',
        )).to.eq(true);
      });
    });
  });

  it('member reminder excludes tasks assigned to other users', () => {
    insertTask('CYPRESS PN: Member owned reminder', 'to-do', MEMBER);
    insertTask('CYPRESS PN: Other member reminder', 'to-do', MANAGER);
    setUnread(MEMBER, true);
    getMemberId(MEMBER).then((memberId) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${memberId}/reminders`,
        qs: { project_id: 1, scope: 'self' },
      }).then((response) => {
        const titles = response.body.map((item) => item.task.title);
        expect(titles).to.include('CYPRESS PN: Member owned reminder');
        expect(titles).not.to.include('CYPRESS PN: Other member reminder');
      });
    });
  });

  it('member reminder excludes in-review, rework-requested, and completed tasks', () => {
    insertTask('CYPRESS PN: Excluded in-review', 'in-review', MEMBER);
    insertTask('CYPRESS PN: Excluded rework', 'rework-requested', MEMBER);
    insertTask('CYPRESS PN: Excluded completed', 'done', MEMBER);
    setUnread(MEMBER, true);
    getMemberId(MEMBER).then((memberId) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${memberId}/reminders`,
        qs: { project_id: 1, scope: 'self' },
      }).then((response) => {
        const titles = response.body.map((item) => item.task.title);
        expect(titles).not.to.include('CYPRESS PN: Excluded in-review');
        expect(titles).not.to.include('CYPRESS PN: Excluded rework');
        expect(titles).not.to.include('CYPRESS PN: Excluded completed');
      });
    });
  });

  it('manager reminder excludes non-in-review tasks', () => {
    insertTask('CYPRESS PN: Manager excludes todo', 'to-do', MEMBER);
    insertTask('CYPRESS PN: Manager excludes done', 'done', MEMBER);
    insertTask('CYPRESS PN: Manager included in-review', 'in-review', MEMBER);
    setUnread(MANAGER, true);
    getMemberId(MANAGER).then((managerId) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${managerId}/reminders`,
        qs: { project_id: 1, scope: 'team' },
      }).then((response) => {
        const titles = response.body.map((item) => item.task.title);
        expect(titles).to.include('CYPRESS PN: Manager included in-review');
        expect(titles).not.to.include('CYPRESS PN: Manager excludes todo');
        expect(titles).not.to.include('CYPRESS PN: Manager excludes done');
      });
    });
  });

  it('completed task never produces a reminder', () => {
    insertTask('CYPRESS PN: Completed no reminder', 'done', MEMBER);
    setUnread(MEMBER, true);
    setUnread(MANAGER, true);
    getMemberId(MEMBER).then((memberId) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${memberId}/reminders`,
        qs: { project_id: 1, scope: 'self' },
      }).then((response) => {
        expect(response.body.some((item) =>
          item.task.title === 'CYPRESS PN: Completed no reminder',
        )).to.eq(false);
      });
    });
  });

  it('user confirms reminder read and project reminders stop appearing', () => {
    insertTask('CYPRESS PN: Confirm read reminder', 'to-do', MEMBER);
    setUnread(MEMBER, true);
    loginAs(MEMBER);

    cy.visit('/dashboard');
    cy.get('[role="dialog"]:visible')
      .filter(':contains("Your reminders")')
      .should('be.visible');
    cy.contains('CYPRESS PN: Confirm read reminder').should('exist');
    cy.contains('button', 'View task').click();

    getMemberId(MEMBER).then((memberId) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${memberId}/reminders`,
        qs: { project_id: 1, scope: 'self' },
      }).then((response) => {
        expect(response.body).to.deep.eq([]);
      });
    });
  });

  it('team reminder scope rejects a non-manager', () => {
    setUnread(MEMBER, true);
    getMemberId(MEMBER).then((memberId) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${memberId}/reminders`,
        qs: { project_id: 1, scope: 'team' },
        failOnStatusCode: false,
      }).then((response) => {
        expect(response.status).to.eq(403);
        expect(response.body.detail).to.contain('managers');
      });
    });
  });

  it('project reminder reset can trigger reminders again', () => {
    insertTask('CYPRESS PN: Trigger reset reminder', 'to-do', MEMBER);
    setUnread(MEMBER, false);
    cy.task('runSql', `
      UPDATE [Project]
      SET [latest_reminder_time] = GETUTCDATE()
      WHERE [id] = 1;
    `).should('deep.include', { ok: true });

    getMemberId(MEMBER).then((memberId) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${memberId}/reminders`,
        qs: { project_id: 1, scope: 'self' },
      }).then((response) => {
        expect(response.body.some((item) =>
          item.task.title === 'CYPRESS PN: Trigger reset reminder',
        )).to.eq(true);
      });
    });
  });

  it('personal task does not produce a project reminder', () => {
    insertTask('CYPRESS PN: Personal no reminder', 'to-do', MEMBER, true);
    setUnread(MEMBER, true);
    getMemberId(MEMBER).then((memberId) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${memberId}/reminders`,
        qs: { project_id: 1, scope: 'self' },
      }).then((response) => {
        expect(response.body.some((item) =>
          item.task.title === 'CYPRESS PN: Personal no reminder',
        )).to.eq(false);
      });
    });
  });
});
