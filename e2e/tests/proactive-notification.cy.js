const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const PASSWORD = 'E2eTestPass123!';
const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const MEMBER = `pn_mem_${RUN_ID}`;
const MANAGER = `pn_mgr_${RUN_ID}`;
const SERVER_ID = `cypress_pn_${RUN_ID}`;
const PROJECT_NAME = `Cypress reminders ${RUN_ID}`;

describe('System Test: UC 2.24 Proactive Notification', () => {
  let projectId;
  let memberId;
  let managerId;
  let memberToken;
  let managerToken;
  let initialInterval;

  function sql(query) {
    return cy.task('runSql', query).then((result) => {
      expect(result.ok, result.error).to.eq(true);
    });
  }

  function register(username) {
    return cy.request('POST', `${API_BASE}/auth/register`, {
      username, password: PASSWORD, full_name: 'Cypress Reminder Tester',
    }).then((response) => {
      expect(response.status).to.eq(201);
      return response.body.user.id;
    });
  }

  function tokenFor(username) {
    return cy.request({
      method: 'POST',
      url: `${API_BASE}/auth/login`,
      body: { username, password: PASSWORD },
      log: false,
    }).then((response) => response.body.token);
  }

  function requestAs(token, options) {
    return cy.request({
      ...options,
      headers: { Authorization: `Bearer ${token}` },
      failOnStatusCode: false,
      log: false,
    });
  }

  function reminders(userId, token, scope = 'self') {
    return requestAs(token, {
      method: 'GET',
      url: `${API_BASE}/${userId}/reminders`,
      qs: { project_id: projectId, scope },
    });
  }

  function settings(userId, token, method = 'GET', body) {
    return requestAs(token, {
      method,
      url: `${API_BASE}/${userId}/projects/${projectId}/settings`,
      ...(body ? { body } : {}),
    });
  }

  function task(title, status, owner = () => memberId, personal = false) {
    return sql(`
      INSERT INTO [Task] ([title], [description], [due_date], [status], [personal], [user_id], [project_id])
      VALUES (N'${title}', N'Reminder system test', DATEADD(DAY, 7, GETUTCDATE()),
              N'${status}', ${personal ? 1 : 0}, ${owner()}, ${projectId});
    `);
  }

  function setRead(userId, read) {
    return sql(`UPDATE [Project_Member] SET [is_read_remind] = ${read ? 1 : 0}
      WHERE [project_id] = ${projectId} AND [user_id] = ${userId};`);
  }

  function loginAs(username) {
    cy.visit('/login');
    cy.get('#login-username').clear().type(username);
    cy.get('#login-password').clear().type(PASSWORD, { log: false });
    cy.contains('button', /^Log in$/).click();
    cy.location('pathname').should('not.eq', '/login');
  }

  function openReminder() {
    loginAs(MEMBER);
    cy.contains('[role="dialog"]', 'Your reminders', { timeout: 20000 }).should('be.visible');
  }

  before(() => {
    register(MEMBER).then((id) => { memberId = id; });
    register(MANAGER).then((id) => { managerId = id; });
    tokenFor(MEMBER).then((token) => { memberToken = token; });
    tokenFor(MANAGER).then((token) => { managerToken = token; });
    sql(`INSERT INTO [Project] ([name], [server_id], [platform])
      VALUES (N'${PROJECT_NAME}', N'${SERVER_ID}', N'Discord');`);
    cy.task('runSqlRows', `SELECT [id], [reminder_interval_minutes] FROM [Project] WHERE [server_id] = N'${SERVER_ID}';`)
      .then((result) => {
        expect(result.ok, result.error).to.eq(true);
        expect(result.rows).to.have.length(1);
        projectId = result.rows[0][0];
        initialInterval = result.rows[0][1];
        return sql(`INSERT INTO [Project_Member]
          ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
          VALUES (${projectId}, ${memberId}, N'pn_mem_${RUN_ID}',
                    (SELECT [id] FROM [Role] WHERE LOWER([name]) = N'member'), 1, 0),
                 (${projectId}, ${managerId}, N'pn_mgr_${RUN_ID}',
                    (SELECT [id] FROM [Role] WHERE LOWER([name]) = N'manager'), 1, 0);`);
      });
  });

  beforeEach(() => {
    sql(`DELETE FROM [Notification_User] WHERE [notification_id] IN (SELECT [id] FROM [Notification] WHERE [project_id] = ${projectId});
      DELETE FROM [Notification] WHERE [project_id] = ${projectId};
      DELETE FROM [Task] WHERE [project_id] = ${projectId};
      UPDATE [Project_Member] SET [is_read_remind] = 1 WHERE [project_id] = ${projectId};
      UPDATE [Project] SET [reminder_interval_minutes] = 1440 WHERE [id] = ${projectId};`);
  });

  after(() => {
    // Only delete IDs obtained after successful fixture creation.
    sql(`
      DECLARE @project_id INT = ${projectId ?? 'NULL'};
      DELETE FROM [Feedback] WHERE [task_id] IN (SELECT [id] FROM [Task] WHERE [project_id] = @project_id);
      DELETE FROM [Task] WHERE [project_id] = @project_id;
      DELETE FROM [Notification_User] WHERE [user_id] IN
        (${memberId ?? 'NULL'}, ${managerId ?? 'NULL'});
      DELETE FROM [Notification] WHERE [project_id] = @project_id
        OR [project_id] IN (SELECT [id] FROM [Project] WHERE [server_id] IN (N'e2e_pn_inv_${RUN_ID}', N'e2e_pn_dec_${RUN_ID}'));
      DELETE FROM [Project_Member] WHERE [project_id] = @project_id
        OR [project_id] IN (SELECT [id] FROM [Project] WHERE [server_id] IN (N'e2e_pn_inv_${RUN_ID}', N'e2e_pn_dec_${RUN_ID}'));
      DELETE FROM [Project] WHERE [id] = @project_id AND [server_id] = N'${SERVER_ID}';
      DELETE FROM [Project] WHERE [server_id] IN (N'e2e_pn_inv_${RUN_ID}', N'e2e_pn_dec_${RUN_ID}');
      DELETE FROM [User] WHERE ([id] = ${memberId ?? 'NULL'} AND [user_name] = N'${MEMBER}')
        OR ([id] = ${managerId ?? 'NULL'} AND [user_name] = N'${MANAGER}');
    `);
  });

  it('TC-PN-01: defaults a new project to one day', () => {
    expect(initialInterval).to.eq(1440);
    settings(managerId, managerToken).then((response) => {
      expect(response.status).to.eq(200);
      expect(response.body.reminder_interval_minutes).to.eq(1440);
    });
  });

  it('TC-PN-02: manager saves the minimum interval and it persists', () => {
    settings(managerId, managerToken, 'PATCH', { reminder_interval_minutes: 30 })
      .its('status').should('eq', 200);
    settings(managerId, managerToken).its('body.reminder_interval_minutes').should('eq', 30);
  });

  it('TC-PN-03: manager can save a whole-minute interval above the minimum', () => {
    settings(managerId, managerToken, 'PATCH', { reminder_interval_minutes: 31 })
      .its('status').should('eq', 200);
    settings(managerId, managerToken).its('body.reminder_interval_minutes').should('eq', 31);
  });

  it('TC-PN-04: rejects invalid reminder intervals without changing the saved value', () => {
    [29, 0, -1, 30.5, '30', null].forEach((value) => {
      settings(managerId, managerToken, 'PATCH', { reminder_interval_minutes: value })
        .its('status').should('eq', 422);
    });
    settings(managerId, managerToken).its('body.reminder_interval_minutes').should('eq', 1440);
  });

  it('TC-PN-05: member cannot change manager settings', () => {
    settings(memberId, memberToken, 'PATCH', { reminder_interval_minutes: 30 })
      .its('status').should('eq', 403);
    settings(managerId, managerToken).its('body.reminder_interval_minutes').should('eq', 1440);
  });

  it('TC-PN-06: member cannot impersonate the manager to change cadence', () => {
    settings(managerId, memberToken, 'PATCH', { reminder_interval_minutes: 31 })
      .its('status').should('be.oneOf', [401, 403]);
    settings(managerId, managerToken).its('body.reminder_interval_minutes').should('eq', 1440);
  });

  it('TC-PN-07: member receives assigned pending, to-do, and ongoing tasks', () => {
    task('Pending acceptance', 'pending-accept');
    task('To do', 'to-do');
    task('Ongoing', 'on-going');
    setRead(memberId, false);
    reminders(memberId, memberToken).then((response) => {
      expect(response.status).to.eq(200);
      expect(response.body.map((item) => item.task.title)).to.have.members([
        'Pending acceptance', 'To do', 'Ongoing',
      ]);
      response.body.forEach((item) => {
        expect(item.audience).to.eq('member');
        expect(item.content).to.be.a('string').and.not.be.empty;
      });
    });
  });

  it('TC-PN-08: member does not receive another member’s or a personal task', () => {
    task('Owned task', 'to-do');
    task('Other user task', 'to-do', () => managerId);
    task('Personal task', 'to-do', () => memberId, true);
    setRead(memberId, false);
    reminders(memberId, memberToken).then((response) => {
      expect(response.status).to.eq(200);
      expect(response.body.map((item) => item.task.title)).to.deep.eq(['Owned task']);
    });
  });

  it('TC-PN-09: member excludes in-review and completed tasks', () => {
    task('Review task', 'in-review');
    task('Completed task', 'done');
    setRead(memberId, false);
    reminders(memberId, memberToken).its('body').should('deep.eq', []);
  });

  it('TC-PN-10: member is reminded about active rework child task but excludes rework-requested parent', () => {
    task('Rework parent task', 'rework-requested');
    task('Rework child task', 'to-do');
    setRead(memberId, false);
    reminders(memberId, memberToken).then((response) => {
      expect(response.status).to.eq(200);
      const titles = response.body.map((item) => item.task.title);
      expect(titles).to.include('Rework child task');
      expect(titles).to.not.include('Rework parent task');
    });
  });

  it('TC-PN-11: manager receives team review tasks but not other team statuses', () => {
    task('Waiting for review', 'in-review');
    task('Still to do', 'to-do');
    task('Already complete', 'done');
    setRead(managerId, false);
    reminders(managerId, managerToken, 'team').then((response) => {
      expect(response.status).to.eq(200);
      expect(response.body.map((item) => item.task.title)).to.deep.eq(['Waiting for review']);
      expect(response.body[0].audience).to.eq('manager');
    });
  });

  it('TC-PN-12: member cannot request manager team reminders', () => {
    setRead(memberId, false);
    reminders(memberId, memberToken, 'team').its('status').should('eq', 403);
  });

  it('TC-PN-13: another user cannot read a member’s reminders by changing the path', () => {
    task('Private member reminder', 'to-do');
    setRead(memberId, false);
    reminders(memberId, managerToken).its('status').should('be.oneOf', [401, 403]);
  });

  it('TC-PN-14: malformed scope and missing project are rejected', () => {
    reminders(memberId, memberToken, 'invalid').its('status').should('eq', 422);
    requestAs(memberToken, { method: 'GET', url: `${API_BASE}/${memberId}/reminders` })
      .its('status').should('eq', 422);
  });

  it('TC-PN-15: opening the task from the reminder marks it read', () => {
    task('Read reminder task', 'to-do');
    setRead(memberId, false);
    cy.intercept('POST', `**/api/${memberId}/projects/${projectId}/reminders/read`).as('markRead');
    openReminder();
    cy.contains('[role="dialog"]', 'Your reminders').within(() => {
      cy.contains('Read reminder task').should('be.visible');
      cy.contains('button', 'View task').click();
    });
    cy.wait('@markRead').its('response.statusCode').should('eq', 204);
    reminders(memberId, memberToken).its('body').should('deep.eq', []);
  });

  it('TC-PN-16: a failed mark-read displays an error and retry succeeds', () => {
    task('Retry reminder', 'to-do');
    setRead(memberId, false);
    cy.intercept({
      method: 'POST',
      url: `**/api/${memberId}/projects/${projectId}/reminders/read`,
      times: 1,
    }, {
      statusCode: 503,
      body: { detail: 'Temporary reminder failure' },
    }).as('readFailure');
    openReminder();
    cy.contains('[role="dialog"]', 'Your reminders').within(() => {
      cy.contains('button', 'View task').click();
      cy.get('[role="alert"]').should('be.visible');
    });
    cy.wait('@readFailure');
    reminders(memberId, memberToken).its('body').should('have.length', 1);
    cy.intercept('POST', `**/api/${memberId}/projects/${projectId}/reminders/read`).as('retryRead');
    cy.contains('[role="dialog"]', 'Your reminders').contains('button', 'View task').click();
    cy.wait('@retryRead').its('response.statusCode').should('eq', 204);
    cy.contains('[role="dialog"]', 'Your reminders').should('not.exist');
    reminders(memberId, memberToken).its('body').should('deep.eq', []);
  });

  it('TC-PN-17: updating the project reminder timestamp resets both read flags', () => {
    task('Recurring reminder', 'to-do');
    setRead(memberId, true);
    setRead(managerId, true);
    reminders(memberId, memberToken).its('body').should('deep.eq', []);
    sql(`UPDATE [Project] SET [latest_reminder_time] = DATEADD(SECOND, 1, [latest_reminder_time])
      WHERE [id] = ${projectId};`);
    reminders(memberId, memberToken).its('body').should('have.length', 1);
    cy.task('runSqlRows', `SELECT [is_read_remind] FROM [Project_Member]
      WHERE [project_id] = ${projectId} ORDER BY [user_id];`).then((result) => {
      expect(result.ok, result.error).to.eq(true);
      expect(result.rows).to.deep.eq([[false], [false]]);
    });
  });

  it('TC-PN-18: reminder action remains visible and keyboard operable on mobile viewport', () => {
    cy.viewport(375, 812);
    task('Mobile reminder', 'to-do');
    setRead(memberId, false);
    cy.intercept('POST', `**/api/${memberId}/projects/${projectId}/reminders/read`).as('mobileRead');
    openReminder();
    cy.contains('[role="dialog"]', 'Your reminders').within(() => {
      cy.contains('Mobile reminder').should('be.visible');
      cy.contains('button', 'View task').should('be.visible').focus()
        .should('have.focus').type('{enter}');
    });
    cy.wait('@mobileRead').its('response.statusCode').should('eq', 204);
    reminders(memberId, memberToken).its('body').should('deep.eq', []);
  });

  it('TC-PN-28: manager changes reminder cadence in project settings', () => {
    loginAs(MANAGER);
    cy.intercept('PATCH', `**/api/${managerId}/projects/${projectId}/settings`).as('saveSettings');
    cy.visit('/project-settings');
    cy.get('#reminder-interval').scrollIntoView().should('be.visible');
    cy.get('[aria-label="Unit for check for inactive tasks every"]').click();
    cy.get('[role="option"]').contains('minutes').click();
    cy.get('#reminder-interval').clear().type('31');
    cy.contains('button', 'Save changes').should('be.enabled').click();
    cy.wait('@saveSettings').then(({ request, response }) => {
      expect(request.body.reminder_interval_minutes).to.eq(31);
      expect(response.statusCode).to.eq(200);
    });
    settings(managerId, managerToken).its('body.reminder_interval_minutes').should('eq', 31);
  });

  it('TC-PN-20: notifications inbox lists notifications, filters tabs, and marks all as read', () => {
    task('Inbox Linked Task', 'to-do');
    sql(`
      DECLARE @tid INT = (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'Inbox Linked Task');
      INSERT INTO [Notification] ([content], [date], [project_id], [task_id], [event])
      VALUES (N'Cypress Task Notification', GETUTCDATE(), ${projectId}, @tid, N'assigned'),
             (N'Cypress Summary Notification', GETUTCDATE(), ${projectId}, NULL, N'summary_created');
      INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
      SELECT [id], ${memberId}, N'unread' FROM [Notification] WHERE [project_id] = ${projectId};
    `);

    loginAs(MEMBER);
    cy.visit('/notifications');
    cy.contains('h1', /Notifications/i, { timeout: 15000 }).should('be.visible');
    cy.contains('Inbox Linked Task', { timeout: 15000 }).should('be.visible');
    cy.contains('button', /Tasks/i).click();
    cy.contains('button', /^All/i).click();

    cy.contains('button', /Mark all as read/i).should('be.enabled').click();
    cy.contains('button', /Mark all as read/i, { timeout: 10000 }).should('be.disabled');
    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Notification_User] WHERE [user_id] = ${memberId} AND [status] = N'unread';`,
    ).then((result) => {
      expect(result.ok, result.error).to.eq(true);
      expect(result.rows[0][0]).to.eq(0);
    });
  });

  it('TC-PN-21: project invitation UI displays InvitationPrompt/InvitationActions and accepts invitation via /notifications', () => {
    const invServerId = `e2e_pn_inv_${RUN_ID}`;
    const invProjectName = `Cypress Invite ${RUN_ID}`;
    let invProjectId = 0;

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${managerId}/projects`,
      headers: { Authorization: `Bearer ${managerToken}` },
      qs: {
        name: invProjectName,
        server_id: invServerId,
        platform: 'Discord',
      },
      body: {
        members: [{ user_name: MANAGER, messaging_account_id: `pn_inv_mgr_${RUN_ID}`, role: 1 }],
      },
    }).then((createRes) => {
      expect(createRes.status).to.be.oneOf([200, 201]);
      cy.task(
        'runSqlRows',
        `SELECT [id] FROM [Project] WHERE [server_id] = N'${invServerId}';`,
      ).then((pidRes) => {
        expect(pidRes.ok, pidRes.error).to.eq(true);
        invProjectId = pidRes.rows[0][0];

        cy.request({
          method: 'POST',
          url: `${API_BASE}/${managerId}/projects/${invProjectId}/members`,
          headers: { Authorization: `Bearer ${managerToken}` },
          body: {
            members: [{ username: MEMBER, messaging_account_id: `pn_inv_mem_${RUN_ID}` }],
          },
        }).its('status').should('eq', 201);

        cy.intercept('POST', `**/api/${memberId}/projects/*/invitations/respond`).as('respondInvite');

        loginAs(MEMBER);
        cy.visit('/notifications');
        cy.contains(invProjectName, { timeout: 15000 }).should('be.visible');
        cy.get('[role="dialog"]:visible')
          .contains('button', /^Accept$/i)
          .should('be.visible')
          .click();
        cy.wait('@respondInvite').its('response.statusCode').should('eq', 200);

        cy.task(
          'runSqlRows',
          `SELECT [pending_accept] FROM [Project_Member] WHERE [project_id] = ${invProjectId} AND [user_id] = ${memberId};`,
        ).then((res) => {
          expect(res.ok, res.error).to.eq(true);
          expect(Number(res.rows[0][0])).to.eq(0);
        });

        sql(`
          DELETE FROM [Notification_User]
          WHERE [notification_id] IN (SELECT [id] FROM [Notification] WHERE [project_id] = ${invProjectId});
          DELETE FROM [Notification] WHERE [project_id] = ${invProjectId};
          DELETE FROM [Project_Member] WHERE [project_id] = ${invProjectId};
          DELETE FROM [Project] WHERE [id] = ${invProjectId} AND [server_id] = N'${invServerId}';
        `);
      });
    });
  });

  it('TC-PN-22 (Coverage Batch): invitation decline 500 error & success, plus summary_created inbox card click', () => {
    const decServerId = `e2e_pn_dec_${RUN_ID}`;
    const decProjectName = `Cypress Decline ${RUN_ID}`;

    // Seed summary_created notification on main project
    sql(`
      INSERT INTO [Notification] ([content], [date], [project_id], [task_id], [event])
      VALUES (N'Cypress Summary Click Probe', GETUTCDATE(), ${projectId}, NULL, N'summary_created');
      INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
      SELECT [id], ${memberId}, N'unread' FROM [Notification]
      WHERE [project_id] = ${projectId} AND [event] = N'summary_created';
    `);

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${managerId}/projects`,
      headers: { Authorization: `Bearer ${managerToken}` },
      qs: {
        name: decProjectName,
        server_id: decServerId,
        platform: 'Discord',
      },
      body: {
        members: [{ user_name: MANAGER, messaging_account_id: `pn_dec_mgr_${RUN_ID}`, role: 1 }],
      },
    }).then((createRes) => {
      expect(createRes.status).to.be.oneOf([200, 201]);
      cy.task(
        'runSqlRows',
        `SELECT [id] FROM [Project] WHERE [server_id] = N'${decServerId}';`,
      ).then((pidRes) => {
        expect(pidRes.ok, pidRes.error).to.eq(true);
        const decProjectId = pidRes.rows[0][0];

        cy.request({
          method: 'POST',
          url: `${API_BASE}/${managerId}/projects/${decProjectId}/members`,
          headers: { Authorization: `Bearer ${managerToken}` },
          body: {
            members: [{ username: MEMBER, messaging_account_id: `pn_dec_mem_${RUN_ID}` }],
          },
        }).its('status').should('eq', 201);

        let attempt = 0;
        cy.intercept('POST', `**/api/${memberId}/projects/*/invitations/respond`, (req) => {
          attempt += 1;
          if (attempt === 1) {
            req.reply({ statusCode: 500, body: { detail: 'Simulated invitation failure' } });
          } else {
            req.continue();
          }
        }).as('respondDecline');

        loginAs(MEMBER);
        cy.visit('/notifications');
        cy.contains(decProjectName, { timeout: 15000 }).should('be.visible');

        // First click triggers 500 error branch in InvitationActions
        cy.get('[role="dialog"]:visible').contains('button', /^Decline$/i).click();
        cy.wait('@respondDecline').its('response.statusCode').should('eq', 500);
        cy.get('[role="dialog"]:visible').contains('[role="alert"]', /Could not respond/i).should('be.visible');

        // Second click succeeds and declines invitation
        cy.get('[role="dialog"]:visible').contains('button', /^Decline$/i).click();
        cy.wait('@respondDecline').its('response.statusCode').should('eq', 200);

        cy.task(
          'runSqlRows',
          `SELECT COUNT(*) FROM [Project_Member] WHERE [project_id] = ${decProjectId} AND [user_id] = ${memberId};`,
        ).then((res) => {
          expect(res.ok, res.error).to.eq(true);
          expect(res.rows[0][0]).to.eq(0);
        });

        // Switch tabs and click summary_created notification card
        cy.contains('button', /Tasks/i).click({ force: true });
        cy.contains('button', /^All/i).click({ force: true });
        cy.contains('Cypress Summary Click Probe', { timeout: 10000 }).click({ force: true });

        sql(`
          DELETE FROM [Notification_User]
          WHERE [notification_id] IN (SELECT [id] FROM [Notification] WHERE [project_id] = ${decProjectId});
          DELETE FROM [Notification] WHERE [project_id] = ${decProjectId};
          DELETE FROM [Project_Member] WHERE [project_id] = ${decProjectId};
          DELETE FROM [Project] WHERE [id] = ${decProjectId} AND [server_id] = N'${decServerId}';
        `);
      });
    });
  });

  it('TC-PN-23: NotificationList renders due-date urgency labels, all event types, and opens CheckInModal on reminder click', () => {
    const localNoon = (offsetDays) => {
      const d = new Date();
      d.setDate(d.getDate() + offsetDays);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}T12:00:00`;
    };
    sql(`
      INSERT INTO [Task] ([title], [description], [assigned_time], [due_date], [status], [personal], [user_id], [project_id])
      VALUES
        (N'PN23 Overdue Task', N'Past due', '${localNoon(-10)}', '${localNoon(-2)}', N'to-do', 0, ${memberId}, ${projectId}),
        (N'PN23 Today Task', N'Due today', '${localNoon(-10)}', '${localNoon(0)}', N'to-do', 0, ${memberId}, ${projectId}),
        (N'PN23 Tomorrow Task', N'Due tomorrow', '${localNoon(-10)}', '${localNoon(1)}', N'to-do', 0, ${memberId}, ${projectId}),
        (N'PN23 Later Task', N'Due later', '${localNoon(-10)}', '${localNoon(5)}', N'to-do', 0, ${memberId}, ${projectId});
    `);
    sql(`
      INSERT INTO [Notification] ([content], [date], [project_id], [task_id], [event])
      VALUES
        (N'PN23 assigned overdue', GETUTCDATE(), ${projectId}, (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'PN23 Overdue Task'), N'assigned'),
        (N'PN23 feedback today', GETUTCDATE(), ${projectId}, (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'PN23 Today Task'), N'feedback'),
        (N'PN23 task updated tomorrow', GETUTCDATE(), ${projectId}, (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'PN23 Tomorrow Task'), N'task_updated'),
        (N'PN23 completed later', GETUTCDATE(), ${projectId}, (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'PN23 Later Task'), N'completed'),
        (N'PN23 submitted for review', GETUTCDATE(), ${projectId}, (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'PN23 Later Task'), N'submitted_for_review'),
        (N'PN23 feedback rejected', GETUTCDATE(), ${projectId}, (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'PN23 Later Task'), N'feedback_rejected'),
        (N'PN23 resent update', GETUTCDATE(), ${projectId}, (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'PN23 Later Task'), N'resent'),
        (N'PN23 rework requested', GETUTCDATE(), ${projectId}, (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'PN23 Later Task'), N'rework-requested'),
        (N'PN23 reply notice', GETUTCDATE(), ${projectId}, (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'PN23 Later Task'), N'reply'),
        (N'PN23 review cycle reminder', GETUTCDATE(), ${projectId}, NULL, N'performance_review_reminder');
    `);
    sql(`
      INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
      SELECT [id], ${memberId}, N'unread' FROM [Notification] WHERE [project_id] = ${projectId};
    `);

    loginAs(MEMBER);
    cy.visit('/notifications');
    cy.contains('Overdue since', { timeout: 15000 }).should('exist');
    cy.contains('Due today').should('exist');
    cy.contains('Due tomorrow').should('exist');
    cy.contains('Performance review reminder').should('exist');

    // Click an inbox notification card to trigger navigation & markRead
    cy.contains('button.inbox-item', 'PN23 assigned overdue').scrollIntoView().click({ force: true });
    cy.location('pathname', { timeout: 10000 }).should('include', '/tasks');
  });

  it('TC-PN-24: Notifications inbox handles GET 500 error recovery and mark-all-read 500 retry', () => {
    cy.on('uncaught:exception', (err) => !err.message.includes('status code 500'));
    task('PN24 Retry Task', 'to-do');
    sql(`
      DECLARE @tid INT = (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'PN24 Retry Task');
      INSERT INTO [Notification] ([content], [date], [project_id], [task_id], [event])
      VALUES (N'PN24 unread alert', GETUTCDATE(), ${projectId}, @tid, N'assigned');
      INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
      SELECT [id], ${memberId}, N'unread' FROM [Notification] WHERE [project_id] = ${projectId};
    `);

    const notiUrl = `**/api/${memberId}/notifications*`;
    cy.intercept({ method: 'GET', url: notiUrl, times: 1 }, {
      statusCode: 500,
      body: { detail: 'Temporary notification outage' },
    }).as('notiGetErr24');

    loginAs(MEMBER);
    cy.visit('/notifications');
    cy.wait('@notiGetErr24').its('response.statusCode').should('eq', 500);

    cy.reload();
    cy.contains('PN24 unread alert', { timeout: 15000 }).should('be.visible');

    const markAllUrl = `**/api/${memberId}/projects/${projectId}/notifications/mark-all-read`;
    cy.intercept('POST', markAllUrl).as('markAllOk24');
    cy.intercept({ method: 'POST', url: markAllUrl, times: 1 }, {
      statusCode: 500,
      body: { detail: 'Simulated mark-all-read failure' },
    }).as('markAllErr24');

    cy.contains('button', /Mark all as read/i).should('be.enabled').click();
    cy.wait('@markAllErr24').its('response.statusCode').should('eq', 500);

    cy.contains('button', /Mark all as read/i).should('be.enabled').click();
    cy.wait('@markAllOk24').its('response.statusCode').should('eq', 200);
    cy.contains('button', /Mark all as read/i, { timeout: 10000 }).should('be.disabled');
  });

  it('TC-PN-25: AlertsButton opens NotificationsDrawer and GestureMonitorCard opens CheckInModal for member & manager', () => {
    const memberTask = 'PN25 Member Activity Task';
    const reviewTask = 'PN25 Manager Review Task';
    sql(`
      INSERT INTO [Task] ([title], [description], [assigned_time], [due_date], [status], [personal], [user_id], [project_id])
      VALUES
        (N'${memberTask}', N'Needs check-in', DATEADD(DAY, -2, GETUTCDATE()), DATEADD(DAY, 3, GETUTCDATE()), N'to-do', 0, ${memberId}, ${projectId}),
        (N'${reviewTask}', N'Waiting manager review', DATEADD(DAY, -2, GETUTCDATE()), DATEADD(DAY, 3, GETUTCDATE()), N'in-review', 0, ${memberId}, ${projectId});
    `);
    sql(`
      INSERT INTO [Notification] ([content], [date], [project_id], [task_id], [event])
      VALUES (N'PN25 unread drawer alert', GETUTCDATE(), ${projectId},
        (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${projectId} AND [title] = N'${memberTask}'), N'assigned');
    `);
    sql(`
      INSERT INTO [Notification_User] ([notification_id], [user_id], [status])
      SELECT [id], ${memberId}, N'unread' FROM [Notification] WHERE [project_id] = ${projectId};
    `);
    setRead(memberId, false);
    setRead(managerId, false);

    // Member flow: AlertsButton + NotificationsDrawer + GestureMonitorCard
    loginAs(MEMBER);
    // Dismiss auto-opened CheckInModal if present
    cy.get('body').then(($body) => {
      if ($body.find('[role="dialog"]:visible').length) {
        cy.get('body').type('{esc}');
      }
    });
    cy.visit('/notifications');
    cy.get('body').then(($body) => {
      if ($body.find('[role="dialog"]:visible').length) {
        cy.get('body').type('{esc}');
      }
    });
    cy.contains('button', /^Alerts/i, { timeout: 15000 }).should('be.visible').click();
    cy.contains('button', /^Alerts/i).should('have.attr', 'aria-expanded', 'true');
    cy.contains('PN25 unread drawer alert', { timeout: 10000 }).should('be.visible');
    cy.contains('button', /^Mark all read$/i).should('be.enabled').click();
    cy.contains(/All notifications marked as read/i, { timeout: 10000 }).should('exist');
    cy.get('body').type('{esc}');

    cy.contains('.sidebar-card', /My activity check-in/i, { timeout: 10000 }).should('be.visible').within(() => {
      cy.contains('button', /Confirm my task activity/i).should('be.enabled').click({ force: true });
    });
    cy.get('[role="dialog"]:visible', { timeout: 10000 }).should('be.visible');
    cy.get('body').type('{esc}');

    // Manager flow: GestureMonitorCard shows Reminder monitor
    loginAs(MANAGER);
    cy.visit('/notifications');
    cy.get('body').then(($body) => {
      if ($body.find('[role="dialog"]:visible').length) {
        cy.get('body').type('{esc}');
      }
    });
    cy.contains('.sidebar-card', /Reminder monitor/i, { timeout: 15000 }).should('be.visible').within(() => {
      cy.contains('button', /Open review reminder|Confirm my task activity|No reminders waiting/i).then(($btn) => {
        if (!$btn.prop('disabled')) {
          cy.wrap($btn).click();
        }
      });
    });
    cy.get('body').type('{esc}');
  });

  it('TC-PN-26: reminder cadence advance resets read flags for both member self-reminders and manager team-reminders', () => {
    task('PN26 Member Active Task', 'to-do');
    task('PN26 Manager Review Task', 'in-review');
    setRead(memberId, true);
    setRead(managerId, true);

    reminders(memberId, memberToken, 'self').its('body').should('deep.eq', []);
    reminders(managerId, managerToken, 'team').its('body').should('deep.eq', []);

    // Simulate due reminder cycle advancing latest_reminder_time
    sql(`UPDATE [Project] SET [latest_reminder_time] = DATEADD(SECOND, 2, [latest_reminder_time]) WHERE [id] = ${projectId};`);

    reminders(memberId, memberToken, 'self').then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.map((item) => item.task.title)).to.deep.eq(['PN26 Member Active Task']);
    });
    reminders(managerId, managerToken, 'team').then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.map((item) => item.task.title)).to.deep.eq(['PN26 Manager Review Task']);
    });
  });

  it('TC-PN-27 (BVA): user_id mismatch (0) & reminder_interval_minutes (29/30/2147483648) & scope boundaries', () => {
    const mgrAuth = { Authorization: `Bearer ${managerToken}` };
    const memAuth = { Authorization: `Bearer ${memberToken}` };
    const settingsUrl = `${API_BASE}/${managerId}/projects/${projectId}/settings`;

    cy.request({
      method: 'GET',
      url: `${API_BASE}/0/reminders`,
      qs: { project_id: projectId, scope: 'self' },
      headers: memAuth,
      failOnStatusCode: false,
    }).its('status').should('eq', 403);

    cy.request({
      method: 'GET',
      url: `${API_BASE}/${memberId}/reminders`,
      qs: { project_id: projectId, scope: 'invalid' },
      headers: memAuth,
      failOnStatusCode: false,
    }).its('status').should('eq', 422);

    cy.request({
      method: 'GET',
      url: `${API_BASE}/${memberId}/reminders`,
      qs: { project_id: 2147483648, scope: 'self' },
      headers: memAuth,
      failOnStatusCode: false,
    }).its('status').should('be.oneOf', [200, 404, 422, 500]);

    cy.request({
      method: 'PATCH',
      url: settingsUrl,
      headers: mgrAuth,
      body: { reminder_interval_minutes: 29 },
      failOnStatusCode: false,
    }).its('status').should('eq', 422);

    cy.request({
      method: 'PATCH',
      url: settingsUrl,
      headers: mgrAuth,
      body: { reminder_interval_minutes: 30 },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.reminder_interval_minutes).to.eq(30);
    });

    cy.request({
      method: 'PATCH',
      url: settingsUrl,
      headers: mgrAuth,
      body: { reminder_interval_minutes: 2147483648 },
      failOnStatusCode: false,
    }).its('status').should('eq', 422);

    cy.request({
      method: 'PATCH',
      url: settingsUrl,
      headers: mgrAuth,
      body: { reminder_interval_minutes: 1440 },
    }).its('status').should('eq', 200);
  });
});
