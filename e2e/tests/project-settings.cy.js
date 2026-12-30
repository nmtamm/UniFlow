const {
  createManualTaskContext,
  seedManualTaskProject,
  cleanupManualTaskProject,
  loginAs,
  getLoggedInSession,
} = require('../support/manualTaskHelpers');

const ctx = createManualTaskContext('settings');

describe('System Test (Cypress): UC 2.9 Adjust Project Settings (9 TCs)', () => {
  before(() => seedManualTaskProject(ctx));

  after(() => {
    cy.task(
      'runSql',
      `DELETE FROM [Project_Api_Key] WHERE [project_id] = ${ctx.projectId};`,
    ).should('deep.include', { ok: true });
    cleanupManualTaskProject(ctx);
  });

  beforeEach(() => {
    loginAs(ctx.MANAGER, '/project-settings');
    cy.get('#project-name').should('have.value', ctx.MT_PROJECT_NAME);
  });

  it('TC1: blocks invalid names and message limits and discards all pending edits', () => {
    cy.get('#project-name').clear().type('   ').should('have.attr', 'aria-invalid', 'true');
    cy.get('#max-messages-per-run').clear().type('0').should('have.attr', 'aria-invalid', 'true');
    cy.contains('button', 'Save changes').should('be.disabled');
    cy.contains('button', 'Discard').click();
    cy.get('#project-name').should('have.value', ctx.MT_PROJECT_NAME);
    cy.get('#max-messages-per-run').should('not.have.attr', 'aria-invalid');
    cy.get('.settings-savebar').should('not.exist');
  });

  it('TC2: enables interval inputs only for active rules and resets both on discard', () => {
    for (const rule of ['extract', 'summary']) {
      const toggle = `[aria-labelledby="auto-${rule}-title"][role="switch"]`;
      cy.get(toggle).check({ force: true });
      cy.get(`#${rule}-interval`).should('be.enabled');
      cy.get(toggle).uncheck({ force: true });
      cy.get(`#${rule}-interval`).should('be.disabled');
    }
    cy.get('#project-name').type(' draft');
    cy.contains('button', 'Discard').click();
    cy.get('#project-name').should('have.value', ctx.MT_PROJECT_NAME);
  });

  it('TC3: rejects invalid duration values (0 min) for reminders and cooldown before saving', () => {
    for (const field of ['#reminder-interval', '#llm-cooldown']) {
      cy.get(field).clear().type('0').should('have.attr', 'aria-invalid', 'true');
    }
    cy.contains('button', 'Save changes').should('be.disabled');
    cy.contains('button', 'Discard').click();
    cy.get('#reminder-interval').should('not.have.attr', 'aria-invalid');
    cy.get('#llm-cooldown').should('not.have.attr', 'aria-invalid');
  });

  it('TC4: shows contextual help and enforces 30-minute shared-quota floor', () => {
    cy.get('[aria-label="Help for Team"]').click();
    cy.get('.settings-help-content').should('be.visible');
    cy.get('body').type('{esc}');
    for (const rule of ['extract', 'summary']) {
      cy.get(`[aria-labelledby="auto-${rule}-title"][role="switch"]`).check({ force: true });
      cy.get(`#${rule}-interval`).parent().find('[role="combobox"]').click();
      cy.contains('[role="option"]', /^minutes$/).click();
      cy.get(`#${rule}-interval`).clear().type('29').should('have.attr', 'aria-invalid', 'true');
      cy.get(`#${rule}-interval`).clear().type('60').should('not.have.attr', 'aria-invalid');
    }
    cy.get('button[aria-label^="Help for"]').each(($btn) => {
      cy.wrap($btn).click({ force: true });
      cy.get('body').type('{esc}');
    });
    cy.contains('button', 'Discard').click();
    cy.get('.settings-savebar').should('not.exist');
  });

  it('TC5: switches automation duration units, saves intervals & max messages, and persists after reload', () => {
    const saveUrl = `**/projects/${ctx.projectId}/settings`;
    cy.intercept('PATCH', saveUrl).as('saveAutoSettings');

    for (const rule of ['extract', 'summary']) {
      cy.get(`[aria-labelledby="auto-${rule}-title"][role="switch"]`).check({ force: true });
      cy.get(`#${rule}-interval`).parent().find('[role="combobox"]').click();
      cy.contains('[role="option"]', /^hours$/).click();
      cy.get(`#${rule}-interval`).parent().find('[role="combobox"]').click();
      cy.contains('[role="option"]', /^days$/).click();
      cy.get(`#${rule}-interval`).parent().find('[role="combobox"]').click();
      cy.contains('[role="option"]', /^minutes$/).click();
      cy.get(`#${rule}-interval`).clear().type('60');
    }
    cy.get('#max-messages-per-run').clear().type('150');
    cy.contains('button', 'Save changes').should('be.enabled').click();
    cy.wait('@saveAutoSettings').its('response.statusCode').should('eq', 200);

    cy.reload();
    cy.get('#max-messages-per-run').should('have.value', '150');
    cy.get('[aria-labelledby="auto-extract-title"][role="switch"]').should('be.checked');
    cy.get('[aria-labelledby="auto-summary-title"][role="switch"]').should('be.checked');

    for (const rule of ['extract', 'summary']) {
      cy.get(`[aria-labelledby="auto-${rule}-title"][role="switch"]`).uncheck({ force: true });
    }
    cy.contains('button', 'Save changes').should('be.enabled').click();
    cy.wait('@saveAutoSettings').its('response.statusCode').should('eq', 200);
  });

  it('TC6: preserves edits after a failed save and persists only changed fields on retry', () => {
    const name = `${ctx.MT_PROJECT_NAME} revised`;
    const url = `**/projects/${ctx.projectId}/settings`;
    cy.intercept('PATCH', url).as('save');
    cy.intercept(
      { method: 'PATCH', url, times: 1 },
      { statusCode: 503, body: { detail: 'Settings temporarily unavailable' } },
    ).as('failedSave');

    cy.get('#project-name').clear().type(name);
    cy.contains('button', 'Save changes').click();
    cy.wait('@failedSave');
    cy.get('.settings-savebar [role="alert"]').should('be.visible');
    cy.get('#project-name').should('have.value', name);
    cy.contains('button', 'Save changes').click();
    cy.wait('@save').then(({ request, response }) => {
      expect(request.body).to.deep.equal({ name });
      expect(response.statusCode).to.eq(200);
    });
    cy.get('.settings-savebar').should('not.exist');
    cy.reload();
    cy.get('#project-name').should('have.value', name);

    // Restore original project name
    cy.get('#project-name').clear().type(ctx.MT_PROJECT_NAME);
    cy.contains('button', 'Save changes').click();
    cy.wait('@save').its('response.statusCode').should('eq', 200);
  });

  it('TC7 (Alt 1 — API Key Existed): unlocks < 30 min AI intervals while keeping 30 min reminder floor', () => {
    cy.task(
      'runSql',
      `
      INSERT INTO [Project_Api_Key] ([project_id], [key_ciphertext], [key_fingerprint], [key_hint])
      VALUES (${ctx.projectId}, 0x01020304, HASHBYTES('SHA2_256', 'e2e_ps_unlock_${ctx.tag}'), N'AIza…77');
      UPDATE [Project] SET [ai_limits_unlocked] = 1 WHERE [id] = ${ctx.projectId};
      `,
    ).should('deep.include', { ok: true });

    cy.intercept('PATCH', `**/projects/${ctx.projectId}/settings`).as('saveUnlocked');
    cy.reload();
    cy.contains('.api-key-source', /Using your project/i).should('be.visible');

    for (const rule of ['extract', 'summary']) {
      cy.get(`[aria-labelledby="auto-${rule}-title"][role="switch"]`).check({ force: true });
      cy.get(`#${rule}-interval`).parent().find('[role="combobox"]').click();
      cy.contains('[role="option"]', /^minutes$/).click();
      cy.get(`#${rule}-interval`).clear().type('5').should('not.have.attr', 'aria-invalid');
    }

    cy.get('#llm-cooldown').parent().find('[role="combobox"]').click();
    cy.contains('[role="option"]', /^minutes$/).click();
    cy.get('#llm-cooldown').clear().type('10').should('have.attr', 'aria-invalid', 'true');
    cy.contains('button', 'Save changes').should('be.disabled');
    cy.get('#llm-cooldown').clear().type('1').should('not.have.attr', 'aria-invalid');

    cy.get('#reminder-interval').parent().find('[role="combobox"]').click();
    cy.contains('[role="option"]', /^minutes$/).click();
    cy.get('#reminder-interval').clear().type('29').should('have.attr', 'aria-invalid', 'true');
    cy.get('#reminder-interval').clear().type('30').should('not.have.attr', 'aria-invalid');

    cy.contains('button', 'Save changes').should('be.enabled').click();
    cy.wait('@saveUnlocked').then(({ request, response }) => {
      expect(response.statusCode).to.eq(200);
      expect(request.body.extract_interval_minutes ?? request.body.auto_extract_interval_minutes).to.eq(5);
    });

    cy.reload();
    cy.get('#extract-interval').should('have.value', '5');
    cy.get('#summary-interval').should('have.value', '5');
    cy.get('#llm-cooldown').should('have.value', '1');
    cy.get('#reminder-interval').should('have.value', '30');

    cy.task(
      'runSql',
      `
      UPDATE [Project]
      SET [ai_limits_unlocked] = 0,
          [auto_extract_enabled] = 0,
          [auto_summary_enabled] = 0,
          [auto_extract_interval_minutes] = 60,
          [auto_summary_interval_minutes] = 60,
          [llm_cooldown_minutes] = 30,
          [reminder_interval_minutes] = 1440
      WHERE [id] = ${ctx.projectId};
      DELETE FROM [Project_Api_Key] WHERE [project_id] = ${ctx.projectId};
      `,
    ).should('deep.include', { ok: true });
  });

  it('TC8 (API RBAC & Validation): enforces manager permissions, 404s, and project read endpoints', () => {
    getLoggedInSession().then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };

      cy.request('POST', `${ctx.API_BASE}/auth/login`, {
        username: ctx.MEMBER,
        password: ctx.TEST_PASS,
      }).then((memLogin) => {
        const memId = memLogin.body.user.id;
        const memAuth = { Authorization: `Bearer ${memLogin.body.token}` };

        cy.request(`${ctx.API_BASE}/roles`).then((res) => {
          expect(res.status).to.eq(200);
          expect(res.body.roles).to.be.an('array');
        });
        cy.request({
          url: `${ctx.API_BASE}/${mgrId}/projects/check-existence`,
          qs: { server_id: ctx.MT_SERVER_ID },
        }).then((res) => {
          expect(res.status).to.eq(200);
          expect(res.body.exists).to.eq(true);
        });
        cy.request({
          url: `${ctx.API_BASE}/${mgrId}/projects/check-existence`,
          qs: { server_id: `no_such_srv_${ctx.tag}` },
        }).then((res) => {
          expect(res.status).to.eq(200);
          expect(res.body.exists).to.eq(false);
        });

        cy.request({
          method: 'PATCH',
          url: `${ctx.API_BASE}/${memId}/projects/${ctx.projectId}/settings`,
          headers: memAuth,
          body: { name: 'Member Unauthorized Rename' },
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 403);

        cy.request({
          method: 'GET',
          url: `${ctx.API_BASE}/${mgrId}/projects/999999/settings`,
          headers: mgrAuth,
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 404);

        cy.request({
          method: 'PATCH',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/settings`,
          headers: mgrAuth,
          body: { reminder_interval_minutes: 29 },
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 422);

        cy.request({ method: 'GET', url: `${ctx.API_BASE}/${mgrId}/projects`, headers: mgrAuth })
          .its('status')
          .should('eq', 200);
        cy.request({
          method: 'GET',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/role`,
          headers: mgrAuth,
        })
          .its('status')
          .should('eq', 200);
        cy.request({
          method: 'GET',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/members`,
          headers: mgrAuth,
        })
          .its('status')
          .should('eq', 200);
        cy.request({
          method: 'GET',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/member-ids`,
          headers: mgrAuth,
        })
          .its('status')
          .should('eq', 200);
      });
    });
  });

  it('TC9 (BVA): project name (0/1/60/61), max_messages_per_llm_run (0/1/200/201), and interval boundaries (0/29/30)', () => {
    getLoggedInSession().then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };
      const settingsUrl = `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/settings`;

      const patchSettings = (body, expectedStatus, check) => {
        cy.request({
          method: 'PATCH',
          url: settingsUrl,
          headers: mgrAuth,
          body,
          failOnStatusCode: false,
        }).then((res) => {
          expect(res.status).to.eq(expectedStatus);
          if (check) check(res.body);
        });
      };

      patchSettings({ name: '   ' }, 422);
      patchSettings({ name: 'A' }, 200, (b) => expect(b.name).to.eq('A'));
      patchSettings({ name: 'P'.repeat(60) }, 200, (b) => expect(b.name).to.have.length(60));
      patchSettings({ name: 'P'.repeat(61) }, 422);

      patchSettings({ max_messages_per_llm_run: 0 }, 422);
      patchSettings({ max_messages_per_llm_run: 1 }, 200, (b) => expect(b.max_messages_per_llm_run).to.eq(1));
      patchSettings({ max_messages_per_llm_run: 200 }, 200, (b) => expect(b.max_messages_per_llm_run).to.eq(200));
      patchSettings({ max_messages_per_llm_run: 201 }, 422);

      patchSettings({ reminder_interval_minutes: 29 }, 422);
      patchSettings({ reminder_interval_minutes: 30 }, 200, (b) => expect(b.reminder_interval_minutes).to.eq(30));
      patchSettings({ llm_cooldown_minutes: 0 }, 422);

      patchSettings(
        { name: ctx.MT_PROJECT_NAME, max_messages_per_llm_run: 100, reminder_interval_minutes: 1440 },
        200,
      );
    });
  });
});
