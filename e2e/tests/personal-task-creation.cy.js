const {
  API_BASE,
  createManualTaskContext,
  loginAs,
  dialog,
  openCreateTask,
  fillTitleAndDescription,
  createPersonalTask,
  logout,
  seedManualTaskProject,
  cleanupManualTaskProject,
} = require('../support/manualTaskHelpers');

const ctx = createManualTaskContext('ptc');

describe('System Test (Cypress): UC 2.17 Personal Task Creation (7 TCs)', () => {
  before(() => {
    seedManualTaskProject(ctx);
  });

  after(() => {
    cleanupManualTaskProject(ctx);
  });

  it('TC1: creates a personal task for the manager and keeps the assignee locked', () => {
    loginAs(ctx.MANAGER);
    openCreateTask();

    dialog().within(() => {
      cy.get('input[type="checkbox"]').check();
      cy.contains('label', /^Assignee/i).find('input').should('have.attr', 'readonly');
      cy.contains('label', /^Assignee/i)
        .find('input')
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

  it('TC2: opens a personal-only, locked form for a member', () => {
    loginAs(ctx.MEMBER);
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

  it('TC3: member creates a personal task and it is isolated from the manager view', () => {
    createPersonalTask(ctx, 'CYPRESS MT: Member private task', true);
    logout();
    loginAs(ctx.MANAGER);
    cy.visit('/tasks');
    cy.contains('CYPRESS MT: Member private task').should('not.exist');
  });

  it('TC4: manager creates a personal task and it is isolated from the member view', () => {
    createPersonalTask(ctx, 'CYPRESS MT: Manager private task', false);
    logout();
    loginAs(ctx.MEMBER);
    cy.visit('/tasks');
    cy.contains('CYPRESS MT: Manager private task').should('not.exist');
  });

  it('TC5: verify personal task isolation using project task API visibility', () => {
    createPersonalTask(ctx, 'CYPRESS MT: API isolated personal task', true);
    cy.window().then((win) => {
      const raw = win.sessionStorage.getItem('uniflow.session');
      expect(raw).to.exist;
      const session = JSON.parse(raw);
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${session.member.id}/projects/${ctx.projectId}/tasks`,
        headers: { Authorization: `Bearer ${session.token}` },
      }).then((memberResponse) => {
        expect(memberResponse.status).to.eq(200);
        expect(memberResponse.body.map((task) => task.title)).to.include(
          'CYPRESS MT: API isolated personal task',
        );
      });
    });

    logout();
    loginAs(ctx.MANAGER);
    cy.window().then((win) => {
      const raw = win.sessionStorage.getItem('uniflow.session');
      expect(raw).to.exist;
      const session = JSON.parse(raw);
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${session.member.id}/projects/${ctx.projectId}/tasks`,
        headers: { Authorization: `Bearer ${session.token}` },
      }).then((managerResponse) => {
        expect(managerResponse.status).to.eq(200);
        expect(managerResponse.body.map((task) => task.title)).not.to.include(
          'CYPRESS MT: API isolated personal task',
        );
      });
    });
  });

  it('TC6: personal task rejects an empty title', () => {
    loginAs(ctx.MEMBER);
    openCreateTask();
    dialog().within(() => {
      cy.get('input[type="checkbox"]').should('be.checked').and('be.disabled');
      cy.contains('label', /^Task title/i).find('input').should('have.value', '');
      cy.contains('label', /^Description/i)
        .find('textarea')
        .clear()
        .type('Personal task without a title must be rejected.');
      cy.contains('button', 'Create task').should('be.disabled');
    });
  });

  it('TC7 (BVA): personal task title boundaries (whitespace & 101 chars rejected; 1 & 100 chars accepted)', () => {
    loginAs(ctx.MEMBER);
    cy.window().then((win) => {
      const raw = win.sessionStorage.getItem('uniflow.session');
      expect(raw).to.exist;
      const session = JSON.parse(raw);
      const uid = session.member.id;
      const dueDate = new Date(Date.now() + 7 * 86400_000).toISOString();
      const postPersonal = (title) => {
        const fd = new win.FormData();
        fd.append(
          'task',
          JSON.stringify({
            title,
            description: 'BVA personal task boundary test',
            due_date: dueDate,
            user_id: uid,
            personal: true,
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

      const title1 = 'P';
      const title100 = 'P'.repeat(100);
      const title101 = 'P'.repeat(101);

      return cy.wrap(null).then(async () => {
        expect(await postPersonal('   ')).to.be.oneOf([400, 422]);
        expect(await postPersonal(title101)).to.eq(422);
        expect(await postPersonal(title1)).to.be.oneOf([200, 201]);
        expect(await postPersonal(title100)).to.be.oneOf([200, 201]);
      }).then(() => {
        cy.task(
          'runSql',
          `DELETE FROM [Task] WHERE [project_id] = ${ctx.projectId} AND [personal] = 1 AND [title] IN (N'${title1}', N'${title100}');`,
        ).should('deep.include', { ok: true });
      });
    });
  });
});
