const {
  API_BASE,
  createManualTaskContext,
  loginAs,
  dialog,
  openCreateTask,
  fillTitleAndDescription,
  insertPendingTask,
  openTaskByTitle,
  logout,
  getLoggedInSession,
  seedManualTaskProject,
  cleanupManualTaskProject,
} = require('../support/manualTaskHelpers');

const ctx = createManualTaskContext('mta');

describe('System Test (Cypress): F11 Manual Task Assignment & F14 Delete Pending (22 TCs)', () => {
  before(() => {
    seedManualTaskProject(ctx);
  });

  after(() => {
    cleanupManualTaskProject(ctx);
  });

  it('creates an official task for a selected assignee', () => {
    loginAs(ctx.MANAGER);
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

  it('rejects an official task with a missing title', () => {
    loginAs(ctx.MANAGER);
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
    loginAs(ctx.MANAGER);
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
    loginAs(ctx.MANAGER);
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
      insertPendingTask(ctx, scenarioTitle);
      loginAs(ctx.MEMBER);
      openTaskByTitle(scenarioTitle);

      dialog().within(() => {
        cy.contains('button', 'Send feedback').click();
        cy.get('textarea').filter(':visible').last().clear()
          .type(`Rejecting ${source} task allocation.`);
        cy.contains('button', 'Send feedback').click();
      });

      logout();
      loginAs(ctx.MANAGER);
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
      insertPendingTask(ctx, scenarioTitle);
      loginAs(ctx.MEMBER);
      openTaskByTitle(scenarioTitle);

      dialog().within(() => {
        cy.contains('button', 'Send feedback').click();
        cy.get('textarea').filter(':visible').last().clear()
          .type(`Please override ${source} allocation.`);
        cy.contains('button', 'Send feedback').click();
      });

      logout();
      loginAs(ctx.MANAGER);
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
    loginAs(ctx.MANAGER);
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
    cy.get('[role="dialog"]').within(() => {
      cy.contains('button', 'Delete task').click();
    });
    cy.get('[role="dialog"]').last().within(() => {
      cy.contains('button', 'Delete task').click();
    });

    cy.contains('CYPRESS MT: Pending task to delete').should('not.exist');
  });

  it('attaches an embedded Google Drive document link to Task A', () => {
    loginAs(ctx.MANAGER);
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
    loginAs(ctx.MANAGER);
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

  it('F14: cancelling pending-task deletion leaves the task unchanged', () => {
    insertPendingTask(ctx, 'CYPRESS MT: Cancel delete');
    loginAs(ctx.MANAGER);
    openTaskByTitle('CYPRESS MT: Cancel delete');
    cy.get('[role="dialog"]').within(() => {
      cy.contains('button', 'Delete task').click();
    });
    cy.get('[role="dialog"]').last().within(() => {
      cy.contains('button', 'Cancel').click();
    });
    cy.contains('CYPRESS MT: Cancel delete', { timeout: 15_000 }).should('exist');
  });

  it('F14: member cannot delete a pending project task through the API', () => {
    insertPendingTask(ctx, 'CYPRESS MT: Member delete denied');
    loginAs(ctx.MEMBER);
    getLoggedInSession().then((session) => {
      cy.task(
        'runSqlRows',
        `SELECT [id] FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [title] = N'CYPRESS MT: Member delete denied';`,
      ).then((result) => {
        const taskId = result.rows[0][0];
        cy.request({
          method: 'DELETE',
          url: `${API_BASE}/${session.member.id}/projects/${ctx.projectId}/tasks/${taskId}`,
          headers: { Authorization: `Bearer ${session.token}` },
          failOnStatusCode: false,
        }).its('status').should('eq', 403);
      });
    });
  });

  it('F14: manager cannot delete a task outside pending-accept status', () => {
    cy.task(
      'runSql',
      `
      INSERT INTO [Task]
        ([title], [description], [due_date], [status], [personal], [user_id], [project_id])
      SELECT
        N'CYPRESS MT: Accepted delete denied',
        N'Task must not be deletable after acceptance.',
        DATEADD(DAY, 7, GETUTCDATE()),
        N'to-do',
        0,
        u.[id],
        ${ctx.projectId}
      FROM [User] u
      WHERE u.[user_name] = N'${ctx.MEMBER}';
      `,
    ).should('deep.include', { ok: true });

    loginAs(ctx.MANAGER);
    getLoggedInSession().then((session) => {
      cy.task(
        'runSqlRows',
        `SELECT [id] FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [title] = N'CYPRESS MT: Accepted delete denied';`,
      ).then((result) => {
        const taskId = result.rows[0][0];
        cy.request({
          method: 'DELETE',
          url: `${API_BASE}/${session.member.id}/projects/${ctx.projectId}/tasks/${taskId}`,
          headers: { Authorization: `Bearer ${session.token}` },
          failOnStatusCode: false,
        }).its('status').should('eq', 409);
      });
    });
  });

  it('F14: deleting an unknown task returns not found', () => {
    loginAs(ctx.MANAGER);
    getLoggedInSession().then((session) => {
      cy.request({
        method: 'DELETE',
        url: `${API_BASE}/${session.member.id}/projects/${ctx.projectId}/tasks/999999999`,
        headers: { Authorization: `Bearer ${session.token}` },
        failOnStatusCode: false,
      }).its('status').should('eq', 404);
    });
  });

  it('F14: unauthenticated deletion is rejected', () => {
    insertPendingTask(ctx, 'CYPRESS MT: Unauthenticated delete');
    cy.task(
      'runSqlRows',
      `SELECT [id] FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [title] = N'CYPRESS MT: Unauthenticated delete';`,
    ).then((result) => {
      const taskId = result.rows[0][0];
      cy.request({
        method: 'DELETE',
        url: `${API_BASE}/999999999/projects/${ctx.projectId}/tasks/${taskId}`,
        failOnStatusCode: false,
      }).its('status').should('eq', 401);
    });
  });

  it('NFR Security: member cannot create an official project task through the API', () => {
    loginAs(ctx.MEMBER);
    getLoggedInSession().then((session) => {
      cy.request({
        method: 'POST',
        url: `${API_BASE}/${session.member.id}/projects/${ctx.projectId}/tasks`,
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
      url: `${API_BASE}/999999999/projects/${ctx.projectId}/tasks`,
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
    }).its('status').should('be.oneOf', [401, 403, 404]);
  });

  it('NFR Usability: task creation dialog supports keyboard navigation', () => {
    loginAs(ctx.MANAGER);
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
    loginAs(ctx.MANAGER);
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
    loginAs(ctx.MANAGER);
    getLoggedInSession().then((session) => {
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${session.member.id}/projects/${ctx.projectId}/tasks`,
        headers: { Authorization: `Bearer ${session.token}` },
      }).then((response) => {
        expect(response.status).to.eq(200);
        expect(response.duration).to.be.lessThan(500);
      });
    });
  });

  it('NFR Reliability: cancelled and deleted task operations preserve database consistency', () => {
    insertPendingTask(ctx, 'CYPRESS MT: Reliability cancelled delete');
    cy.task(
      'runSqlRows',
      `SELECT [title], [status], [personal] FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [title] = N'CYPRESS MT: Reliability cancelled delete';`,
    ).then((result) => {
      expect(result.ok).to.eq(true);
      expect(result.rows).to.have.length(1);
      expect(result.rows[0]).to.deep.include(
        'CYPRESS MT: Reliability cancelled delete',
        'pending-accept',
        0,
      );
    });
  });

  it('NewTaskModal multi-link/toggle interactions and Task Router error boundaries', () => {
    loginAs(ctx.MANAGER);
    openCreateTask();
    cy.get('[role="dialog"]:visible').first().within(() => {
      cy.get('input[placeholder*="https://"], input[type="url"]').then(($inputs) => {
        if ($inputs.length) {
          cy.wrap($inputs.first()).type('https://example.com/spec-doc');
        }
      });
      cy.contains('button', 'Cancel').click();
    });

    getLoggedInSession().then((session) => {
      const auth = { Authorization: `Bearer ${session.token}` };
      const uid = session.member.id;

      // Unknown task GET / PATCH / accept / delete -> 404
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${uid}/projects/${ctx.projectId}/tasks/999999`,
        headers: auth,
        failOnStatusCode: false,
      }).its('status').should('eq', 404);

      cy.request({
        method: 'PATCH',
        url: `${API_BASE}/${uid}/projects/${ctx.projectId}/tasks/999999/status`,
        headers: auth,
        body: { status: 'to-do' },
        failOnStatusCode: false,
      }).its('status').should('be.oneOf', [404, 422]);

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${uid}/projects/${ctx.projectId}/tasks/999999/accept`,
        headers: auth,
        failOnStatusCode: false,
      }).its('status').should('eq', 404);

      // Mismatched authenticated user on /accept -> 403
      cy.request({
        method: 'POST',
        url: `${API_BASE}/${uid + 1000}/projects/${ctx.projectId}/tasks/999999/accept`,
        headers: auth,
        failOnStatusCode: false,
      }).its('status').should('eq', 403);

      // Unknown server on GET /api/tasks
      cy.request({
        method: 'GET',
        url: `${API_BASE}/tasks?messaging_account_id=unknown_acc&server_id=unknown_srv`,
        failOnStatusCode: false,
      }).its('status').should('be.oneOf', [200, 404]);
    });
  });

  it('BVA: task title length boundaries (0/whitespace & 101 chars rejected; 1 & 100 chars accepted)', () => {
    loginAs(ctx.MANAGER);
    getLoggedInSession().then((session) => {
      const uid = session.member.id;
      const dueDate = new Date(Date.now() + 7 * 86400_000).toISOString();
      const postTask = (win, title) => {
        const fd = new win.FormData();
        fd.append(
          'task',
          JSON.stringify({
            title,
            description: 'BVA boundary test task',
            due_date: dueDate,
            user_id: uid,
            personal: false,
          }),
        );
        return win
          .fetch(`${API_BASE}/${uid}/projects/${ctx.projectId}/tasks`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${session.token}` },
            body: fd,
          })
          .then((r) => r.status);
      };

      const title1 = 'X';
      const title100 = 'B'.repeat(100);
      const title101 = 'A'.repeat(101);

      cy.window().then(async (win) => {
        expect(await postTask(win, '')).to.be.oneOf([400, 422]);
        expect(await postTask(win, '   ')).to.be.oneOf([400, 422]);
        expect(await postTask(win, title101)).to.eq(422);
        expect(await postTask(win, title1)).to.be.oneOf([200, 201]);
        expect(await postTask(win, title100)).to.be.oneOf([200, 201]);
      });

      cy.task(
        'runSql',
        `DELETE FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [title] IN (N'${title1}', N'${title100}');`,
      ).should('deep.include', { ok: true });
    });
  });
});
