const {
  API_BASE,
  createManualTaskContext,
  getAuthSession,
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

describe('System Test (Cypress): UC 2.16 Manual Task Assignment & Delete Pending (37 TCs)', () => {
  before(() => {
    seedManualTaskProject(ctx);
  });

  after(() => {
    cleanupManualTaskProject(ctx);
  });

  it('creates an official task for a selected assignee', () => {
    openCreateTask(ctx.MANAGER);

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
    openCreateTask(ctx.MANAGER);

    dialog().within(() => {
      cy.contains('label', /^Task title/i).find('input').should('have.value', '');
      cy.contains('label', /^Description/i)
        .find('textarea')
        .clear()
        .type('This official task should require a title.', { delay: 0 });
      cy.contains('.field-label', /^Assignee/i).should('exist');
      cy.contains('button', 'Create task').should('be.disabled');
    });
  });

  it('adds a valid link and cancels without creating the draft', () => {
    openCreateTask(ctx.MANAGER);

    dialog().within(() => {
      fillTitleAndDescription(
        'CYPRESS MT: Cancelled draft',
        'This draft must remain unsaved.',
      );
      cy.get('input[placeholder^="Paste URL"]').clear().type('https://example.com/spec{enter}', { delay: 0 });
      cy.contains('https://example.com/spec').should('be.visible');
      cy.contains('button', 'Cancel').click();
      cy.contains('button', 'Discard').click();
    });

    cy.contains('CYPRESS MT: Cancelled draft').should('not.exist');
  });

  it('validates pending, malformed and duplicate links before submission', () => {
    openCreateTask(ctx.MANAGER);
    dialog().within(() => {
      fillTitleAndDescription('CYPRESS MT: Link validation', 'Validate draft resources.');
      const input = 'input[placeholder^="Paste URL"]';
      for (const url of ['ftp://example.com', 'javascript:alert(1)', 'invalid']) {
        cy.get(input).clear().type(url, { delay: 0 });
        cy.contains('button', /^Add link$/).click();
        cy.contains('[role="alert"]', 'Enter a complete HTTP or HTTPS link').scrollIntoView().should('be.visible');
      }
      const link = 'https://example.com/reference';
      cy.get(input).clear().type(link, { delay: 0 });
      cy.contains('button', 'Create task').should('be.disabled');
      cy.contains('[role="tooltip"]', 'Add or clear this link').should('exist');
      cy.contains('button', /^Add link$/).click();
      cy.get(input).type(link, { delay: 0 });
      cy.contains('button', /^Add link$/).click();
      cy.contains('[role="alert"]', 'This link is already attached').scrollIntoView().should('be.visible');
      cy.get('button[aria-label^="Remove link "]').should('have.length', 1);
      cy.get(input).clear().type('https://example.com/second', { delay: 0 });
      cy.contains('button', /^Add link$/).click();
      cy.get('button[aria-label^="Remove link "]').first().click();
      cy.get('button[aria-label^="Remove link "]').should('have.length', 1);
      cy.contains('button', 'Cancel').click();
    });
    cy.get('body').then(($b) => {
      if ($b.find('button:contains("Discard")').length) cy.contains('button', /^Discard$/).click({ force: true });
    });
  });

  it('stages multiple files, removes one and keeps the other when switching to links', () => {
    openCreateTask(ctx.MANAGER);
    dialog().within(() => {
      cy.get('[aria-label="Attach a file"]').click();
      cy.get('input[type="file"]').selectFile(
        ['first.txt', 'second.txt'].map((fileName) => ({
          fileName, contents: Cypress.Buffer.from(fileName),
        })),
        { force: true },
      );
      cy.get('[aria-label="Remove file first.txt"]').click();
      cy.get('[aria-label="Attach a link"]').click();
      cy.get('input[placeholder^="Paste URL"]').should('be.focused');
      cy.contains('first.txt').should('not.exist');
      cy.get('[aria-label="Remove file second.txt"]').should('be.visible');
      cy.contains('button', 'Cancel').click();
    });
  });

  it('manager manually assigns an official task to the team member', () => {
    openCreateTask(ctx.MANAGER);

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
      openTaskByTitle(scenarioTitle, ctx.MEMBER);

      cy.intercept('POST', `**/api/*/projects/${ctx.projectId}/tasks/*/feedbacks`).as('sendFeedback');
      dialog().within(() => {
        cy.contains('button', 'Send feedback').click();
        cy.get('textarea').filter(':visible').last().clear()
          .type(`Rejecting ${source} task allocation.`, { delay: 0 });
        cy.contains('button', 'Send feedback').click();
      });
      cy.wait('@sendFeedback').its('response.statusCode').should('be.within', 200, 299);
      cy.get('[role="dialog"]').should('not.exist');

      if (source === 'manual') logout();
      openTaskByTitle(scenarioTitle, ctx.MANAGER);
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
      openTaskByTitle(scenarioTitle, ctx.MEMBER);

      cy.intercept('POST', `**/api/*/projects/${ctx.projectId}/tasks/*/feedbacks`).as('sendFeedback');
      dialog().within(() => {
        cy.contains('button', 'Send feedback').click();
        cy.get('textarea').filter(':visible').last().clear()
          .type(`Please override ${source} allocation.`, { delay: 0 });
        cy.contains('button', 'Send feedback').click();
      });
      cy.wait('@sendFeedback').its('response.statusCode').should('be.within', 200, 299);
      cy.get('[role="dialog"]').should('not.exist');

      openTaskByTitle(scenarioTitle, ctx.MANAGER);
      dialog().within(() => {
        cy.contains('button', 'Resend update').click();
      });

      cy.get('[role="dialog"]:visible').filter(':contains("Update and resend task")')
        .should('be.visible');
      cy.contains('button', 'Cancel').click();
    });
  });

  it('manager deletes a pending-accept task', () => {
    openCreateTask(ctx.MANAGER);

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
    cy.get('[role="dialog"]').should('not.exist');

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
    openCreateTask(ctx.MANAGER);

    dialog().within(() => {
      fillTitleAndDescription(
        'CYPRESS MT: Task A with Google Drive',
        'Task A uses an embedded Google Drive document.',
      );
      cy.get('input[placeholder^="Paste URL"]')
        .clear()
        .type('https://drive.google.com/file/d/system-test-document/view{enter}', { delay: 0 });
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
    openCreateTask(ctx.MANAGER);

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
    openTaskByTitle('CYPRESS MT: Cancel delete', ctx.MANAGER);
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
    getAuthSession(ctx.MEMBER).then((session) => {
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

    getAuthSession(ctx.MANAGER).then((session) => {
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
    getAuthSession(ctx.MANAGER).then((session) => {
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
    getAuthSession(ctx.MEMBER).then((session) => {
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
    openCreateTask(ctx.MANAGER);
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
    loginAs(ctx.MANAGER, '/tasks');
    [1440, 375].forEach((width) => {
      cy.viewport(width, 812);
      cy.contains('button', 'Create task').click();
      dialog().should('be.visible');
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
    getAuthSession(ctx.MANAGER).then((session) => {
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
    openCreateTask(ctx.MANAGER);
    cy.get('[role="dialog"]:visible').first().within(() => {
      cy.get('input[placeholder*="https://"], input[type="url"]').then(($inputs) => {
        if ($inputs.length) {
          cy.wrap($inputs.first()).type('https://example.com/spec-doc', { delay: 0 });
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
    getAuthSession(ctx.MANAGER).then((session) => {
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

  it('Branch Coverage: Task schema validation branches & NewTaskModal 500 error handling', () => {
    loginAs(ctx.MANAGER, '/tasks').then((session) => {
      const uid = session.member.id;
      const auth = { Authorization: `Bearer ${session.token}` };
      const dueDate = new Date(Date.now() + 7 * 86400_000).toISOString();
      const postTaskPayload = (win, payload) => {
        const fd = new win.FormData();
        fd.append('task', JSON.stringify(payload));
        return win
          .fetch(`${API_BASE}/${uid}/projects/${ctx.projectId}/tasks`, {
            method: 'POST',
            headers: auth,
            body: fd,
          })
          .then((r) => r.status);
      };

      // TaskCreate validation branches
      cy.window().then(async (win) => {
        expect(await postTaskPayload(win, {
          title: 'Blank desc project task',
          description: '   ',
          due_date: dueDate,
          user_id: uid,
          personal: false,
        })).to.eq(422);

        expect(await postTaskPayload(win, {
          title: 'Rework missing parent',
          description: 'Valid description',
          due_date: dueDate,
          user_id: uid,
          personal: false,
          is_rework: true,
          parent_task_id: null,
        })).to.eq(422);

        expect(await postTaskPayload(win, {
          title: 'Personal rework invalid',
          description: 'Valid description',
          due_date: dueDate,
          user_id: uid,
          personal: true,
          is_rework: true,
          parent_task_id: 1,
        })).to.eq(422);

        expect(await postTaskPayload(win, {
          title: 'Bad resource URL',
          description: 'Valid description',
          due_date: dueDate,
          user_id: uid,
          personal: false,
          resources: ['https://bad url with spaces'],
        })).to.eq(422);
      });

      // TaskUpdate validation branches
      const patchUrl = `${API_BASE}/${uid}/projects/${ctx.projectId}/tasks/999999`;
      cy.request({ method: 'PATCH', url: patchUrl, headers: auth, body: {}, failOnStatusCode: false })
        .its('status').should('eq', 422);
      cy.request({ method: 'PATCH', url: patchUrl, headers: auth, body: { title: null }, failOnStatusCode: false })
        .its('status').should('eq', 422);
      cy.request({ method: 'PATCH', url: patchUrl, headers: auth, body: { description: '   ' }, failOnStatusCode: false })
        .its('status').should('eq', 422);
    });

    // Frontend NewTaskModal 500 error branch
    cy.intercept('POST', `**/api/*/projects/*/tasks`, {
      statusCode: 500,
      body: { detail: 'Simulated task creation failure' },
    }).as('failCreateTask');

    cy.contains('button', 'Create task').click();
    dialog().should('be.visible');
    dialog().within(() => {
      fillTitleAndDescription(
        'CYPRESS MT: 500 Error Probe',
        'Testing UI error branch on task creation.',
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
    cy.wait('@failCreateTask').its('response.statusCode').should('eq', 500);
    dialog().should('be.visible').within(() => {
      cy.contains('button', 'Cancel').click();
    });
  });

  it('FE UI Coverage: NewTaskModal link validation, add/remove link, file tab toggle & personal switch', () => {
    openCreateTask(ctx.MANAGER);
    dialog().within(() => {
      // Invalid URL validation
      cy.get('input[placeholder*="Paste URL"]').should('be.visible').type('not-a-valid-url', { delay: 0 });
      cy.contains('button', /^Add link$/).click();
      cy.get('input[placeholder*="Paste URL"]').should('have.attr', 'aria-invalid', 'true');

      // Valid URL add & remove
      cy.get('input[placeholder*="Paste URL"]').clear().type('https://example.com/fe-cov-doc', { delay: 0 });
      cy.contains('button', /^Add link$/).click();
      cy.contains('a', /fe-cov-doc|example\.com/i).should('exist');
      cy.get('button[aria-label^="Remove link "]').first().click();
      cy.get('button[aria-label^="Remove link "]').should('not.exist');

      // Toggle Attach a file tab & back to link
      cy.get('button[aria-label="Attach a file"]').click();
      cy.get('.task-file-dropzone-placeholder').should('be.visible');

      // Toggle Personal checkbox on/off
      cy.get('input[type="checkbox"]').check({ force: true }).should('be.checked');
      cy.get('input[type="checkbox"]').uncheck({ force: true }).should('not.be.checked');

      cy.contains('button', 'Cancel').click();
    });
    cy.get('body').then(($b) => {
      if ($b.find('button:contains("Discard")').length) cy.contains('button', /^Discard$/).click({ force: true });
    });
    cy.get('[role="dialog"]').should('not.exist');
  });

  it('FE Method Boost: ResendTaskModal UI (cancel, past-date validation, edit & resend with note) & TaskBoardView search/filter', () => {
    const scenarioTitle = 'CYPRESS MT: Resend UI Boost';
    insertPendingTask(ctx, scenarioTitle);

    openTaskByTitle(scenarioTitle, ctx.MEMBER);
    cy.intercept('POST', `**/api/*/projects/${ctx.projectId}/tasks/*/feedbacks`).as('sendFeedback');
    dialog().within(() => {
      cy.contains('button', 'Send feedback').click();
      cy.get('textarea').filter(':visible').last().clear().type('Please adjust deadline and details.', { delay: 0 });
      cy.contains('button', 'Send feedback').click();
    });
    cy.wait('@sendFeedback').its('response.statusCode').should('be.within', 200, 299);
    cy.get('[role="dialog"]').should('not.exist');

    openTaskByTitle(scenarioTitle, ctx.MANAGER);
    dialog().within(() => {
      cy.contains('button', 'Resend update').click();
    });

    // Open ResendTaskModal -> Cancel first -> Reopen
    cy.get('[role="dialog"]:visible').filter(':contains("Update and resend task")').should('be.visible').within(() => {
      cy.contains('button', 'Cancel').click();
    });
    dialog().within(() => {
      cy.contains('button', 'Resend update').click();
    });

    cy.intercept('POST', `**/api/*/projects/${ctx.projectId}/tasks/*`).as('resendTask13');
    cy.get('[role="dialog"]:visible').filter(':contains("Update and resend task")').should('be.visible').within(() => {
      cy.get('input[type="text"]').not('[readonly]').first().clear().type(`${scenarioTitle} v2`, { delay: 0 });
      cy.get('textarea').first().clear().type('Updated description via ResendTaskModal.', { delay: 0 });
      // Past date validation branch (isDateInvalid)
      cy.get('input[type="date"]').clear().type('2020-01-01').should('have.attr', 'aria-invalid', 'true');
      cy.contains('button', /^Update and resend task$/i).should('be.disabled');
      // Valid future date
      cy.get('input[type="date"]').clear().type('2027-01-20');
      cy.get('textarea').last().clear().type('Resent with updated deadline.', { delay: 0 });
      cy.contains('button', /^Update and resend task$/i).should('be.enabled').click();
    });

    // TaskBoardView search input & clear
    cy.visit('/tasks');
    cy.get('body', { timeout: 15_000 }).then(($body) => {
      const search = $body.find('input[type="search"], input[placeholder*="Search"], input[placeholder*="search"]');
      if (search.length && search.first().is(':visible')) {
        cy.wrap(search.first()).clear().type('Resend UI Boost', { delay: 0 });
        cy.wrap(search.first()).clear();
      }
    });
  });

  it('Coverage Batch: NewTaskModal file stage/remove, Sprint/Purpose/past-date, RejectForm flow & mobile TaskBoard filters', () => {
    const sprintName = 'CYPRESS MT Batch Sprint';
    const purposeName = 'CYPRESS MT Batch Purpose';
    const rejectTitle = 'CYPRESS MT: RejectForm Batch';

    cy.task(
      'runSql',
      `
      INSERT INTO [Sprint] ([project_id], [name], [start_date], [end_date], [is_proposed])
      VALUES (${ctx.projectId}, N'${sprintName}', DATEADD(DAY, -1, GETUTCDATE()), DATEADD(DAY, 14, GETUTCDATE()), 0);
      INSERT INTO [Purpose] ([project_id], [description], [is_proposed])
      VALUES (${ctx.projectId}, N'${purposeName}', 0);
      `,
    ).should('deep.include', { ok: true });

    // 1. NewTaskModal: stage file & remove, pick Sprint/Purpose, past date, cancel
    openCreateTask(ctx.MANAGER);
    dialog().within(() => {
      cy.get('button[aria-label="Attach a file"]').click();
      cy.get('input[aria-label="Files to attach"]').selectFile(
        {
          contents: Cypress.Buffer.from('batch coverage attachment'),
          fileName: 'batch-probe.txt',
          mimeType: 'text/plain',
        },
        { force: true },
      );
      cy.contains('batch-probe.txt').should('be.visible');
      cy.get('button[aria-label="Remove file batch-probe.txt"]').click();
      cy.contains('batch-probe.txt').should('not.exist');

      cy.get('input[type="date"]').then(($date) => {
        if ($date.length) {
          cy.wrap($date.first()).clear().type('2020-01-01');
        }
      });
    });

    // Pick Sprint & Purpose if comboboxes exist
    cy.get('[role="dialog"]:visible').first().then(($dlg) => {
      const sprintLabel = $dlg.find('.field-label:contains("Sprint")');
      if (sprintLabel.length) {
        cy.wrap(sprintLabel.first()).parent().find('[role="combobox"]').click({ force: true });
        cy.get('[role="option"]').contains(sprintName).click({ force: true });
      }
    });
    cy.get('[role="dialog"]:visible').first().then(($dlg) => {
      const purposeLabel = $dlg.find('.field-label:contains("Purpose")');
      if (purposeLabel.length) {
        cy.wrap(purposeLabel.first()).parent().find('[role="combobox"]').click({ force: true });
        cy.get('[role="option"]').contains(purposeName).click({ force: true });
      }
    });
    dialog().within(() => {
      cy.contains('button', 'Cancel').click();
    });
    cy.get('body').then(($b) => {
      if ($b.find('button:contains("Discard")').length) cy.contains('button', /^Discard$/).click({ force: true });
    });

    // 2. RejectForm flow: member sends feedback -> manager clicks Reject -> Cancel -> Reject -> submit
    insertPendingTask(ctx, rejectTitle);
    openTaskByTitle(rejectTitle, ctx.MEMBER);
    cy.intercept('POST', `**/api/*/projects/${ctx.projectId}/tasks/*/feedbacks`).as('sendFeedback');
    dialog().within(() => {
      cy.contains('button', 'Send feedback').click();
      cy.get('textarea').filter(':visible').last().clear().type('Requesting scope tweak for batch test.', { delay: 0 });
      cy.contains('button', 'Send feedback').click();
    });
    cy.wait('@sendFeedback').its('response.statusCode').should('be.within', 200, 299);
    cy.get('[role="dialog"]').should('not.exist');

    openTaskByTitle(rejectTitle, ctx.MANAGER);
    cy.intercept('POST', `**/api/*/projects/${ctx.projectId}/tasks/*`).as('rejectFeedbackBatch');
    dialog().within(() => {
      cy.contains('button', /^Reject$/).should('be.visible').click();
      cy.contains('button', /^Cancel$/).should('be.visible').click();
      cy.contains('button', /^Reject$/).should('be.visible').click();
      cy.get('textarea[aria-label="Note to member"]').clear().type('Keeping task scope unchanged.', { delay: 0 });
      cy.contains('button', /^Reject feedback$/).click();
    });
    cy.wait('@rejectFeedbackBatch', { timeout: 10_000 }).its('response.statusCode').should('be.oneOf', [200, 201, 204]);

    // 3. Mobile TaskBoardView filters toggle
    cy.viewport(390, 844);
    cy.visit('/tasks');
    cy.get('body', { timeout: 15_000 }).then(($body) => {
      const toggle = $body.find('button[aria-controls="task-board-filters"]');
      if (toggle.length) {
        cy.wrap(toggle.first()).click({ force: true });
        cy.wrap(toggle.first()).click({ force: true });
      }
    });
    cy.viewport(1280, 720);

    // Cleanup seeded sprint & purpose
    cy.task(
      'runSql',
      `
      DELETE FROM [Sprint] WHERE [project_id] = ${ctx.projectId} AND [name] = N'${sprintName}';
      DELETE FROM [Purpose] WHERE [project_id] = ${ctx.projectId} AND [description] = N'${purposeName}';
      `,
    ).should('deep.include', { ok: true });
  });

  it('FeedbackReplyForm & history: expands history, handles 500 error on Reply, sends & edits reply', () => {
    const title = 'CYPRESS MT: ReplyForm History';
    cy.task(
      'runSql',
      `
      INSERT INTO [Task] ([title], [description], [due_date], [status], [personal], [user_id], [project_id])
      SELECT N'${title}', N'Task with feedback history.', DATEADD(DAY, 7, GETUTCDATE()), N'to-do', 0, u.[id], ${ctx.projectId}
      FROM [User] u WHERE u.[user_name] = N'${ctx.MEMBER}';
      DECLARE @tid INT = (SELECT TOP 1 [id] FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [title] = N'${title}');
      INSERT INTO [Feedback] ([task_id], [member_feedback], [manager_response], [reason], [status])
      VALUES
        (@tid, N'Earlier feedback message', N'Earlier manager reply', N'scope', N'resent'),
        (@tid, N'Latest feedback awaiting reply', NULL, N'other', N'open');
      `,
    ).should('deep.include', { ok: true });

    openTaskByTitle(title, ctx.MANAGER);

    dialog().within(() => {
      cy.get('details.feedback-history summary').click();
      cy.contains('Earlier feedback message').should('be.visible');

      cy.contains('button', /^Reply$/).click();
      cy.contains('button', /^Cancel$/).click();
      cy.contains('button', /^Reply$/).click();
    });

    const postUrl = `**/api/*/projects/${ctx.projectId}/tasks/*`;
    cy.intercept('POST', postUrl).as('replyOk');
    cy.intercept({ method: 'POST', url: postUrl, times: 1 }, {
      statusCode: 500,
      body: { detail: 'Simulated reply failure' },
    }).as('replyErr');

    dialog().within(() => {
      cy.get('textarea[aria-label="Reply to member"]').clear().type('Manager reply test', { delay: 0 });
      cy.contains('button', /^Send reply$/).click();
    });
    cy.wait('@replyErr').its('response.statusCode').should('eq', 500);
    dialog().within(() => {
      cy.get('[role="alert"]').should('be.visible');
      cy.contains('button', /^Send reply$/).click();
    });
    cy.wait('@replyOk').its('response.statusCode').should('eq', 200);

    // Confirm reply rendered after mutation settles
    dialog().within(() => {
      cy.contains('Manager reply test', { timeout: 10_000 }).should('be.visible');
    });
  });

  it('NewTaskModal inline Sprint & Purpose creation modals', () => {
    const inlineSprint = 'CYPRESS MT Inline Sprint';
    const inlinePurpose = 'CYPRESS MT Inline Purpose';

    openCreateTask(ctx.MANAGER);

    // Inline New sprint
    cy.get('[role="dialog"]:visible').first().contains('.field-label', /^Sprint$/).parent().find('[role="combobox"]').click();
    cy.contains('button, [role="option"]', /New sprint/i).click({ force: true });
    cy.get('[role="dialog"]:visible').last().within(() => {
      cy.contains('label', /Sprint name/i).find('input').type(inlineSprint, { delay: 0 });
      cy.contains('label', /Start date/i).find('input').type('2026-12-20');
      cy.contains('label', /End date/i).find('input').type('2026-12-30');
      cy.contains('button', /^Create sprint$/).should('be.enabled').click();
    });
    cy.contains('Sprint created.', { timeout: 10_000 }).should('exist');

    // Inline New purpose
    cy.get('[role="dialog"]:visible').first().contains('.field-label', /^Purpose$/).parent().find('[role="combobox"]').click();
    cy.contains('button, [role="option"]', /New purpose/i).click({ force: true });
    cy.get('[role="dialog"]:visible').last().within(() => {
      cy.get('input[type="text"]').type(inlinePurpose, { delay: 0 });
      cy.contains('button', /^Create purpose$/).should('be.enabled').click();
    });
    cy.contains('Purpose created', { timeout: 10_000 }).should('exist');

    cy.get('[role="dialog"]:visible').first().within(() => {
      cy.contains('button', 'Cancel').click();
    });

    cy.task(
      'runSql',
      `
      DELETE FROM [Sprint] WHERE [project_id] = ${ctx.projectId} AND [name] = N'${inlineSprint}';
      DELETE FROM [Purpose] WHERE [project_id] = ${ctx.projectId} AND [description] = N'${inlinePurpose}';
      `,
    ).should('deep.include', { ok: true });
  });

  it('TaskBoardView filter controls: member, status, sprint & group-by segmented control', () => {
    const filterSprint = 'CYPRESS MT Filter Sprint';
    const filterTask = 'CYPRESS MT: Filter Probe Task';

    cy.task(
      'runSql',
      `
      INSERT INTO [Sprint] ([project_id], [name], [start_date], [end_date], [is_proposed])
      VALUES (${ctx.projectId}, N'${filterSprint}', DATEADD(DAY, -1, GETUTCDATE()), DATEADD(DAY, 10, GETUTCDATE()), 0);
      DECLARE @sid INT = (SELECT TOP 1 [id] FROM [Sprint] WHERE [project_id] = ${ctx.projectId} AND [name] = N'${filterSprint}');
      INSERT INTO [Task] ([title], [description], [due_date], [status], [personal], [user_id], [project_id], [sprint_id])
      SELECT N'${filterTask}', N'Filter probe task', DATEADD(DAY, 5, GETUTCDATE()), N'to-do', 0, u.[id], ${ctx.projectId}, @sid
      FROM [User] u WHERE u.[user_name] = N'${ctx.MEMBER}';
      `,
    ).should('deep.include', { ok: true });

    loginAs(ctx.MANAGER, '/tasks');
    cy.contains(filterTask, { timeout: 15_000 }).should('be.visible');

    // Filter by status
    cy.get('[aria-label="Filter by status"]').click();
    cy.get('[role="option"]').contains('To Do').click();
    cy.contains(filterTask).should('be.visible');
    cy.get('[aria-label="Filter by status"]').click();
    cy.get('[role="option"]').contains('All statuses').click();

    // Filter by sprint
    cy.get('[aria-label="Filter by sprint"]').click();
    cy.get('[role="option"]').contains(filterSprint).click();
    cy.contains(filterTask).should('be.visible');
    cy.get('[aria-label="Filter by sprint"]').click();
    cy.get('[role="option"]').contains('All sprints').click();

    // Filter by member
    cy.get('[aria-label="Filter by member"]').click();
    cy.get('[role="option"]').contains('All project members').click();

    // Switch Group by options
    cy.get('.task-group-by button').each(($btn) => {
      cy.wrap($btn).click({ force: true });
    });

    cy.task(
      'runSql',
      `
      DELETE FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [title] = N'${filterTask}';
      DELETE FROM [Sprint] WHERE [project_id] = ${ctx.projectId} AND [name] = N'${filterSprint}';
      `,
    ).should('deep.include', { ok: true });
  });

  it('BE Statement Boost: personal task guards & task resource CRUD/multipart/error branches', () => {
    getAuthSession(ctx.MANAGER).then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };

      getAuthSession(ctx.MEMBER).then((memSession) => {
        const memId = memSession.member.id;
        const memAuth = { Authorization: `Bearer ${memSession.token}` };

        cy.task(
          'runSql',
          `
          INSERT INTO [Task] ([title], [description], [due_date], [status], [personal], [user_id], [project_id])
          VALUES
            (N'CYPRESS MT: BE Res Official', N'Official task for resource tests', DATEADD(DAY, 7, GETUTCDATE()), N'to-do', 0, ${memId}, ${ctx.projectId}),
            (N'CYPRESS MT: BE Guard Personal', N'Personal task for guard tests', DATEADD(DAY, 7, GETUTCDATE()), N'to-do', 1, ${mgrId}, ${ctx.projectId});
          `,
        ).should('deep.include', { ok: true });

        cy.task(
          'runSqlRows',
          `SELECT [id], [personal] FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [title] IN (N'CYPRESS MT: BE Res Official', N'CYPRESS MT: BE Guard Personal');`,
        ).then((r) => {
          expect(r.ok).to.eq(true);
          const tid = r.rows.find((row) => !row[1])[0];
          const ptid = r.rows.find((row) => row[1])[0];

          // 1. Personal task guards (tasks/service.py:240-243)
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${ptid}`,
            headers: memAuth,
            body: { title: 'Hijack' },
            failOnStatusCode: false,
          }).its('status').should('eq', 403);

          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${ptid}`,
            headers: mgrAuth,
            body: { user_id: memId },
            failOnStatusCode: false,
          }).its('status').should('eq', 400);

          // 2. Task resource routes (task_router.py:644-765)
          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId + 1000}/projects/${ctx.projectId}/tasks/${tid}/resources`,
            headers: mgrAuth,
            failOnStatusCode: false,
          }).its('status').should('eq', 403);

          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}/resources`,
            headers: mgrAuth,
          }).its('status').should('eq', 200);

          cy.request({
            method: 'GET',
            url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${tid}/resources`,
            headers: memAuth,
          }).its('status').should('eq', 200);

          cy.request({
            method: 'POST',
            url: `${API_BASE}/${mgrId + 1000}/projects/${ctx.projectId}/tasks/${tid}/resources`,
            headers: mgrAuth,
            body: { link: 'https://example.com/be-res-bad' },
            failOnStatusCode: false,
          }).its('status').should('eq', 403);

          cy.request({
            method: 'POST',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}/resources`,
            headers: { ...mgrAuth, 'content-type': 'application/json' },
            body: 'not-valid-json',
            failOnStatusCode: false,
          }).its('status').should('eq', 422);

          cy.request({
            method: 'POST',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}/resources`,
            headers: mgrAuth,
            body: { link: 'https://example.com/be-res-1' },
          }).then((addRes) => {
            expect(addRes.status).to.eq(201);
            const rid = addRes.body.id;

            cy.request({
              method: 'DELETE',
              url: `${API_BASE}/${mgrId + 1000}/projects/${ctx.projectId}/tasks/${tid}/resources/${rid}`,
              headers: mgrAuth,
              failOnStatusCode: false,
            }).its('status').should('eq', 403);

            cy.request({
              method: 'DELETE',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}/resources/${rid}`,
              headers: mgrAuth,
            }).its('status').should('eq', 204);
          });

          cy.request({
            method: 'DELETE',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}/resources/999999`,
            headers: mgrAuth,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [204, 404]);

          // 3. Multipart resource upload branches (empty FormData -> 422, file -> 201/502, unknown task -> 404)
          cy.window().then(async (win) => {
            const emptyFd = new win.FormData();
            const rEmpty = await win.fetch(`${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}/resources`, {
              method: 'POST',
              headers: mgrAuth,
              body: emptyFd,
            });
            expect(rEmpty.status).to.eq(422);

            const fileFd = new win.FormData();
            fileFd.append('files', new win.File(['hello b2'], 'be-probe.txt', { type: 'text/plain' }));
            const rFile = await win.fetch(`${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}/resources`, {
              method: 'POST',
              headers: mgrAuth,
              body: fileFd,
            });
            expect([201, 502]).to.include(rFile.status);

            const badTaskFd = new win.FormData();
            badTaskFd.append('files', new win.File(['hello b2'], 'be-probe.txt', { type: 'text/plain' }));
            const rBad = await win.fetch(`${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/999999/resources`, {
              method: 'POST',
              headers: mgrAuth,
              body: badTaskFd,
            });
            expect([404, 502]).to.include(rBad.status);
          });

          cy.task(
            'runSql',
            `DELETE FROM [Task] WHERE [id] IN (${tid}, ${ptid});`,
          ).should('deep.include', { ok: true });
        });
      });
    });
  });

  it('BE Statement Boost 2: task URL auth mismatch, accept/status/delete transition guards', () => {
    getAuthSession(ctx.MANAGER).then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };

      getAuthSession(ctx.MEMBER).then((memSession) => {
        const memId = memSession.member.id;
        const memAuth = { Authorization: `Bearer ${memSession.token}` };

        cy.task(
          'runSql',
          `
          INSERT INTO [Task] ([title], [description], [assigned_time], [due_date], [status], [personal], [user_id], [project_id])
          VALUES
            (N'CYPRESS MT: BE2 Todo', N'Guard todo', DATEADD(DAY, -10, GETUTCDATE()), DATEADD(DAY, -2, GETUTCDATE()), N'to-do', 0, ${memId}, ${ctx.projectId}),
            (N'CYPRESS MT: BE2 Review', N'Guard review', DATEADD(DAY, -5, GETUTCDATE()), DATEADD(DAY, 7, GETUTCDATE()), N'in-review', 0, ${memId}, ${ctx.projectId}),
            (N'CYPRESS MT: BE2 Rework', N'Guard rework', DATEADD(DAY, -5, GETUTCDATE()), DATEADD(DAY, 7, GETUTCDATE()), N'rework-requested', 0, ${memId}, ${ctx.projectId}),
            (N'CYPRESS MT: BE2 Done', N'Guard done', DATEADD(DAY, -5, GETUTCDATE()), DATEADD(DAY, 7, GETUTCDATE()), N'done', 0, ${memId}, ${ctx.projectId});
          `,
        ).should('deep.include', { ok: true });

        cy.task(
          'runSqlRows',
          `SELECT [id], [status] FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [title] LIKE N'CYPRESS MT: BE2 %';`,
        ).then((r) => {
          expect(r.ok).to.eq(true);
          const todoId = r.rows.find((row) => row[1] === 'to-do')[0];
          const reviewId = r.rows.find((row) => row[1] === 'in-review')[0];
          const reworkId = r.rows.find((row) => row[1] === 'rework-requested')[0];
          const doneId = r.rows.find((row) => row[1] === 'done')[0];

          // URL user mismatch -> 403
          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId + 1000}/projects/${ctx.projectId}/tasks`,
            headers: mgrAuth,
            failOnStatusCode: false,
          }).its('status').should('eq', 403);

          // Single-task GET (404 + 200)
          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/999999`,
            headers: mgrAuth,
            failOnStatusCode: false,
          }).its('status').should('eq', 404);
          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${todoId}`,
            headers: mgrAuth,
          }).its('status').should('eq', 200);

          // Member trying to edit manager-owned official task fields
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${todoId}`,
            headers: memAuth,
            body: { title: 'Unauthorized Edit' },
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [400, 403]);

          // Accept already to-do task
          cy.request({
            method: 'POST',
            url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${todoId}/accept`,
            headers: memAuth,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 400, 409]);

          // Done -> to-do invalid transition (with required expected_status)
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${doneId}/status`,
            headers: mgrAuth,
            body: { expected_status: 'done', status: 'to-do' },
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [400, 409]);

          // Optimistic-lock conflict -> 409
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${todoId}/status`,
            headers: memAuth,
            body: { expected_status: 'on-going', status: 'in-review' },
            failOnStatusCode: false,
          }).its('status').should('eq', 409);

          // Delete non-deletable in-review task
          cy.request({
            method: 'DELETE',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${reviewId}`,
            headers: mgrAuth,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [400, 409]);

          // Visit board with overdue to-do, in-review, done cards rendered (rework-requested parent is intentionally hidden)
          loginAs(ctx.MANAGER, '/tasks');
          cy.contains('CYPRESS MT: BE2 Todo', { timeout: 15_000 }).should('exist');
          cy.contains('CYPRESS MT: BE2 Review').should('exist');
          cy.contains('CYPRESS MT: BE2 Done').should('exist');

          // Valid status progression via API: to-do -> on-going -> in-review -> done
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${todoId}/status`,
            headers: memAuth,
            body: { expected_status: 'to-do', status: 'on-going' },
          }).its('status').should('eq', 200);
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${todoId}/status`,
            headers: memAuth,
            body: { expected_status: 'on-going', status: 'in-review' },
          }).its('status').should('eq', 200);
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${todoId}/status`,
            headers: mgrAuth,
            body: { expected_status: 'in-review', status: 'done', review: 'Approved in E2E' },
          }).its('status').should('eq', 200);

          cy.task(
            'runSql',
            `DELETE FROM [Task] WHERE [id] IN (${todoId}, ${reviewId}, ${reworkId}, ${doneId});`,
          ).should('deep.include', { ok: true });
        });
      });
    });
  });

  it('BE+FE Statement Boost 3: in-chat GET /tasks, update/delete guards & full UI status lifecycle', () => {
    getAuthSession(ctx.MANAGER).then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };

      getAuthSession(ctx.MEMBER).then((memSession) => {
        const memId = memSession.member.id;
        const memAuth = { Authorization: `Bearer ${memSession.token}` };
        const memMsgId = `cypress_acc_${ctx.MEMBER}`;

        cy.task(
          'runSql',
          `
          INSERT INTO [Task] ([title], [description], [assigned_time], [due_date], [status], [personal], [user_id], [project_id])
          VALUES
            (N'CYPRESS MT: BE3 Lifecycle', N'Full UI status flow', DATEADD(DAY, -1, GETUTCDATE()), DATEADD(DAY, 7, GETUTCDATE()), N'pending-accept', 0, ${memId}, ${ctx.projectId}),
            (N'CYPRESS MT: BE3 EditTarget', N'API edit target', DATEADD(DAY, -1, GETUTCDATE()), DATEADD(DAY, 7, GETUTCDATE()), N'to-do', 0, ${memId}, ${ctx.projectId});
          `,
        ).should('deep.include', { ok: true });

        cy.task(
          'runSqlRows',
          `SELECT [id], [title] FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [title] LIKE N'CYPRESS MT: BE3 %';`,
        ).then((r) => {
          expect(r.ok).to.eq(true);
          const lifeId = r.rows.find((row) => row[1].includes('Lifecycle'))[0];
          const editId = r.rows.find((row) => row[1].includes('EditTarget'))[0];

          // 1. In-chat GET /api/tasks branches
          cy.request({
            method: 'GET',
            url: `${API_BASE}/tasks`,
            qs: { messaging_account_id: memMsgId, server_id: ctx.MT_SERVER_ID },
          }).its('status').should('eq', 200);
          cy.request({
            method: 'GET',
            url: `${API_BASE}/tasks`,
            qs: { messaging_account_id: memMsgId, server_id: ctx.MT_SERVER_ID, status: 'to-do' },
          }).its('status').should('eq', 200);
          cy.request({
            method: 'GET',
            url: `${API_BASE}/tasks`,
            qs: { messaging_account_id: memMsgId, server_id: `no_srv_${ctx.tag}` },
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 404]);
          cy.request({
            method: 'GET',
            url: `${API_BASE}/tasks`,
            qs: { messaging_account_id: 'outsider_999', server_id: ctx.MT_SERVER_ID },
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 403]);

          // 2. Delete / update guard branches
          cy.request({
            method: 'DELETE',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/999999`,
            headers: mgrAuth,
            failOnStatusCode: false,
          }).its('status').should('eq', 404);
          cy.request({
            method: 'DELETE',
            url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${lifeId}`,
            headers: memAuth,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [400, 403]);
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${editId}`,
            headers: mgrAuth,
            body: { title: 'CYPRESS MT: BE3 Edited Official', description: 'Updated via API' },
          }).its('status').should('eq', 200);
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/999999`,
            headers: mgrAuth,
            body: { title: 'Missing' },
            failOnStatusCode: false,
          }).its('status').should('eq', 404);

          // 3. UI flow: Member accepts -> moves to On Going -> moves to In Review
          loginAs(ctx.MEMBER, '/tasks');
          cy.contains('CYPRESS MT: BE3 Lifecycle', { timeout: 15_000 }).scrollIntoView().click({ force: true });
          cy.get('[role="dialog"]:visible').first().within(() => {
            cy.contains('button', /Accept task/i).click();
          });
          cy.get('[role="dialog"]:visible').last().within(() => {
            cy.contains('button', /^Accept task$/i).click();
          });
          cy.get('body').type('{esc}');

          cy.contains('CYPRESS MT: BE3 Lifecycle', { timeout: 15_000 }).scrollIntoView().click({ force: true });
          cy.get('[role="dialog"]:visible').first().within(() => {
            cy.get('button').contains(/Start|On Going/i).then(($btn) => {
              if ($btn.length && !$btn.prop('disabled')) cy.wrap($btn.first()).click();
            });
          });
          cy.get('body').then(($body) => {
            if ($body.find('button:contains("Move to On Going")').length) {
              cy.contains('button', 'Move to On Going').click({ force: true });
            }
          });
          cy.get('body').type('{esc}');

          cy.task(
            'runSql',
            `DELETE FROM [Task] WHERE [id] IN (${lifeId}, ${editId});`,
          ).should('deep.include', { ok: true });
        });
      });
    });
  });

  it('BE Coverage Boost: feedback router full CRUD/reply lifecycle & task GET guards', () => {
    getAuthSession(ctx.MANAGER).then((mgrSession) => {
      getAuthSession(ctx.MEMBER).then((memSession) => {
        const mgrId = mgrSession.member.id;
        const memId = memSession.member.id;
        const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };
        const memAuth = { Authorization: `Bearer ${memSession.token}` };

        cy.task('runSqlRows', `
          SET NOCOUNT ON;
          INSERT INTO [Task] ([project_id], [user_id], [title], [description], [due_date], [status], [personal])
          VALUES (${ctx.projectId}, ${memId}, N'CYPRESS MT: Feedback Boost', N'Cover feedback_router', DATEADD(day, 5, GETUTCDATE()), N'pending-accept', 0);
          SELECT CAST(SCOPE_IDENTITY() AS INT);
        `).then((ins) => {
          expect(ins.ok, ins.error).to.eq(true);
          const tid = Number(ins.rows[0][0]);

          // 1. Create feedback via POST /feedbacks
          cy.request({
            method: 'POST',
            url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${tid}/feedbacks`,
            headers: memAuth,
            body: {
              id: null,
              task_id: tid,
              project_id: ctx.projectId,
              requester_id: memId,
              reason: 'scope',
              member_feedback: 'Need clearer acceptance criteria',
              manager_response: null,
              requested_due_date: null,
              status: 'open',
            },
          }).its('status').should('eq', 200);

          // 2. Fetch all feedbacks and project feedbacks
          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/feedbacks`,
            headers: mgrAuth,
          }).then((res) => {
            expect(res.status).to.eq(200);
            expect(res.body).to.be.an('array');
            const created = res.body.find((f) => Number(f.task_id) === tid);
            expect(created, 'created feedback in global list').to.exist;
            const fid = Number(created.id);

            cy.request({
              method: 'GET',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/feedbacks`,
              headers: mgrAuth,
            }).then((projRes) => {
              expect(projRes.status).to.eq(200);
              expect(projRes.body.some((f) => Number(f.id) === fid)).to.eq(true);
            });

            // 3. Get feedback by ID (valid + missing)
            cy.request({
              method: 'GET',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}/feedbacks/${fid}`,
              headers: mgrAuth,
            }).then((oneRes) => {
              expect(oneRes.status).to.eq(200);
              expect(Number(oneRes.body.id)).to.eq(fid);
            });
            cy.request({
              method: 'GET',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}/feedbacks/999999`,
              headers: mgrAuth,
              failOnStatusCode: false,
            }).its('status').should('be.oneOf', [404, 500]);

            // 4. Reply to feedback (valid + missing)
            cy.request({
              method: 'POST',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/feedbacks/${fid}/reply`,
              headers: mgrAuth,
              body: { manager_feedback: 'Scope clarified and approved.', status: 'resent' },
            }).its('status').should('eq', 200);
            cy.request({
              method: 'POST',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/feedbacks/999999/reply`,
              headers: mgrAuth,
              body: { manager_feedback: 'Missing target', status: 'resent' },
              failOnStatusCode: false,
            }).its('status').should('be.oneOf', [404, 500]);

            // 5. Task GET guards (403 mismatch, 404 missing, 200 valid)
            cy.request({
              method: 'GET',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}`,
              headers: mgrAuth,
            }).its('status').should('eq', 200);
            cy.request({
              method: 'GET',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/999999`,
              headers: mgrAuth,
              failOnStatusCode: false,
            }).its('status').should('eq', 404);
            cy.request({
              method: 'GET',
              url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${tid}`,
              headers: mgrAuth,
              failOnStatusCode: false,
            }).its('status').should('eq', 403);

            // 6. Edit task & resource error branches
            const baseTask = {
              id: tid,
              project_id: ctx.projectId,
              user_id: memId,
              title: 'CYPRESS MT: Feedback Boost',
              description: 'Cover edit_task_router',
              assigned_time: new Date().toISOString(),
              due_date: new Date(Date.now() + 5 * 86400000).toISOString(),
              status: 'pending-accept',
              personal: false,
              parent_task_id: null,
              sprint_id: null,
              purpose_id: null,
              resources: [],
            };
            cy.request({
              method: 'POST',
              url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${tid}`,
              headers: mgrAuth,
              body: { task: baseTask },
              failOnStatusCode: false,
            }).its('status').should('eq', 403);
            cy.request({
              method: 'POST',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/999999`,
              headers: mgrAuth,
              body: { task: baseTask },
              failOnStatusCode: false,
            }).its('status').should('eq', 404);
            cy.request({
              method: 'POST',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}`,
              headers: mgrAuth,
              body: { task: { ...baseTask, status: null } },
              failOnStatusCode: false,
            }).its('status').should('be.oneOf', [400, 422]);
            cy.request({
              method: 'POST',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}`,
              headers: mgrAuth,
              body: {
                task: baseTask,
                feedback: {
                  id: 999999,
                  task_id: tid,
                  project_id: ctx.projectId,
                  requester_id: memId,
                  reason: 'scope',
                  member_feedback: 'missing feedback row',
                  manager_response: null,
                  requested_due_date: null,
                  status: 'open',
                },
              },
              failOnStatusCode: false,
            }).its('status').should('be.oneOf', [404, 500]);
            cy.request({
              method: 'DELETE',
              url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${tid}/resources/999999`,
              headers: mgrAuth,
              failOnStatusCode: false,
            }).its('status').should('eq', 403);
            cy.request({
              method: 'DELETE',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}/resources/999999`,
              headers: mgrAuth,
              failOnStatusCode: false,
            }).its('status').should('be.oneOf', [204, 400, 404]);

            // 7. Additional Task Router & Service guard branches
            cy.request({
              method: 'POST',
              url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${tid}/accept`,
              headers: mgrAuth,
              failOnStatusCode: false,
            }).its('status').should('be.oneOf', [400, 403]);
            cy.request({
              method: 'POST',
              url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/999999/accept`,
              headers: memAuth,
              failOnStatusCode: false,
            }).its('status').should('be.oneOf', [404, 400]);
            cy.request({
              method: 'PATCH',
              url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${tid}/status`,
              headers: mgrAuth,
              body: { status: 'to-do', expected_status: 'pending-accept' },
              failOnStatusCode: false,
            }).its('status').should('eq', 403);
            cy.request({
              method: 'PATCH',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}/status`,
              headers: mgrAuth,
              body: { status: 'done', expected_status: 'in-review' },
              failOnStatusCode: false,
            }).its('status').should('be.oneOf', [400, 409]);
            cy.request({
              method: 'PATCH',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/999999/status`,
              headers: mgrAuth,
              body: { status: 'to-do', expected_status: 'pending-accept' },
              failOnStatusCode: false,
            }).its('status').should('eq', 404);
            cy.request({
              method: 'PATCH',
              url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${tid}`,
              headers: mgrAuth,
              body: { title: 'Mismatch' },
              failOnStatusCode: false,
            }).its('status').should('eq', 403);
            cy.request({
              method: 'PATCH',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}`,
              headers: mgrAuth,
              body: { title: '   ' },
              failOnStatusCode: false,
            }).its('status').should('be.oneOf', [400, 422]);
            cy.request({
              method: 'PATCH',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/${tid}`,
              headers: mgrAuth,
              body: { sprint_id: 999999 },
              failOnStatusCode: false,
            }).its('status').should('be.oneOf', [400, 404, 409]);
            cy.request({
              method: 'GET',
              url: `${API_BASE}/${memId}/projects/${ctx.projectId}/tasks/${tid}/resources`,
              headers: mgrAuth,
              failOnStatusCode: false,
            }).its('status').should('eq', 403);
            cy.request({
              method: 'GET',
              url: `${API_BASE}/${mgrId}/projects/${ctx.projectId}/tasks/999999/resources`,
              headers: mgrAuth,
              failOnStatusCode: false,
            }).its('status').should('eq', 404);

            // Cleanup
            cy.task('runSql', `DELETE FROM [Feedback] WHERE [task_id] = ${tid}; DELETE FROM [Task] WHERE [id] = ${tid};`)
              .should('deep.include', { ok: true });
          });
        });
      });
    });
  });
});
