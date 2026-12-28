const {
  createManualTaskContext, seedManualTaskProject, cleanupManualTaskProject, loginAs,
} = require('../support/manualTaskHelpers');

const ctx = createManualTaskContext('settings');

describe('Project settings for a managed project', () => {
  before(() => seedManualTaskProject(ctx));
  after(() => cleanupManualTaskProject(ctx));

  beforeEach(() => {
    loginAs(ctx.MANAGER);
    cy.visit('/project-settings');
    cy.get('#project-name').should('have.value', ctx.MT_PROJECT_NAME);
  });

  it('blocks invalid names and message limits and discards all pending edits', () => {
    cy.get('#project-name').clear().type('   ').should('have.attr', 'aria-invalid', 'true');
    cy.get('#max-messages-per-run').clear().type('0').should('have.attr', 'aria-invalid', 'true');
    cy.contains('button', 'Save changes').should('be.disabled');
    cy.contains('button', 'Discard').click();
    cy.get('#project-name').should('have.value', ctx.MT_PROJECT_NAME);
    cy.get('#max-messages-per-run').should('not.have.attr', 'aria-invalid');
    cy.get('.settings-savebar').should('not.exist');
  });

  it('enables interval inputs only for active rules and resets both on discard', () => {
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

  it('requires the exact project name and cancels deletion without removing the project', () => {
    cy.contains('button', 'Delete project').click();
    cy.get('#delete-project-name').type('wrong project');
    cy.contains('button', 'Delete permanently').should('be.disabled');
    cy.get('#delete-project-name').clear().type(ctx.MT_PROJECT_NAME);
    cy.contains('button', 'Delete permanently').should('be.enabled');
    cy.contains('button', 'Keep this project').click();
    cy.get('#delete-project-name').should('not.exist');
    cy.reload();
    cy.get('#project-name').should('have.value', ctx.MT_PROJECT_NAME);
  });

  it('rejects a short key locally and invalid duration values before saving', () => {
    cy.get('#project-api-key').type('short');
    cy.contains('button', 'Add key').click();
    cy.get('#project-api-key-error').should('be.visible');
    for (const field of ['#reminder-interval', '#llm-cooldown']) {
      cy.get(field).clear().type('0').should('have.attr', 'aria-invalid', 'true');
    }
    cy.contains('button', 'Save changes').should('be.disabled');
    cy.contains('button', 'Discard').click();
    cy.get('#reminder-interval').should('not.have.attr', 'aria-invalid');
    cy.get('#llm-cooldown').should('not.have.attr', 'aria-invalid');
  });

  it('rejects an invalid provider key, masks a synthetic key and restores shared limits on removal', () => {
    // The preview uses its in-memory provider. Stub the same contract in API-enabled builds.
    const key = 'AQ.synthetic-project-settings-test-1234';
    const keys = `**/projects/${ctx.projectId}/ai-keys`;
    cy.intercept('POST', '**/ai-keys/validate*', (req) => {
      const valid = req.body.api_key === key;
      req.reply({ body: { valid, detail: valid ? 'Accepted' : 'Google did not accept this key.' } });
    });
    cy.intercept('POST', keys, { body: {
      limits_unlocked: true, keys: [{ id: 1, key_hint: 'AQ.s…1234' }],
    } });
    cy.intercept('DELETE', keys + '/*', { statusCode: 204 });
    cy.intercept('GET', keys, { body: { limits_unlocked: false, keys: [] } });
    cy.get('#project-api-key').type('nope-not-a-real-provider-key');
    cy.contains('button', 'Add key').click();
    cy.contains('[role="alert"]', 'Google did not accept').should('be.visible');
    cy.get('.api-key-item').should('not.exist');
    cy.get('#project-api-key').clear().type(`GEMINI_API_KEY="${key}"`);
    cy.contains('button', 'Add key').click();
    cy.get('.api-key-hint').should('have.text', 'AQ.s…1234');
    cy.get('#project-api-key').should('have.value', '');
    cy.get('.api-key-source').should('have.attr', 'data-source', 'project');
    cy.get('.api-key-remove').click();
    cy.get('.api-key-source').should('have.attr', 'data-source', 'shared');
    cy.get('.api-key-item').should('not.exist');
  });

  it('reviews an invitation, retries a conflict and shows the pending member', () => {
    const project = `**/projects/${ctx.projectId}`;
    const member = {
      user_id: 9001, username: 'test_invitee', fullname: 'Test Invitee',
      messaging_account_id: 'test_discord', role: 'member',
    };
    // Keep platform lookup and delivery within this test.
    cy.intercept('GET', project + '/platform-members', {
      body: [{ id: member.messaging_account_id, name: 'Team guest', roles: ['Member'] }],
    });
    cy.intercept('POST', '**/users/autocomplete*', { body: [member.username] });
    cy.intercept('POST', project + '/members', { statusCode: 201, body: [member] }).as('invite');
    cy.intercept({ method: 'POST', url: project + '/members', times: 1 }, {
      statusCode: 409, body: { detail: 'Invitation conflict' },
    }).as('conflict');
    cy.contains('button', 'Invite member').click();
    cy.get('[aria-label="Add Team guest"]').check().uncheck().check();
    cy.contains('button', 'Review assignments').should('be.disabled');
    cy.get('input[placeholder="Enter username"]').type(member.username);
    cy.contains('button.username-dropdown-item', member.username).click();
    cy.contains('button', 'Review assignments').click();
    cy.contains('button', 'Send invitations').click();
    cy.wait('@conflict');
    cy.contains('Invitation conflict').should('be.visible');
    cy.intercept('GET', project + '/invitations', { body: [member] });
    cy.contains('button', 'Send invitations').click();
    cy.wait('@invite').its('request.body.members').should('deep.equal', [{
      username: member.username, messaging_account_id: member.messaging_account_id,
    }]);
    cy.get('[aria-label="Pending invitations"]').should('contain', member.username);
  });

  it('shows contextual help and validates automation intervals in minutes', () => {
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
    cy.contains('button', 'Discard').click();
    cy.get('.settings-savebar').should('not.exist');
  });

  it('retains confirmation after a failed deletion and redirects after a successful retry', () => {
    const url = `**/projects/${ctx.projectId}`;
    // The shared project must remain available to subsequent tests.
    cy.intercept('DELETE', url, { statusCode: 204 }).as('deleted');
    cy.intercept({ method: 'DELETE', url, times: 1 }, {
      statusCode: 409, body: { detail: 'Project is busy' },
    });
    cy.contains('button', 'Delete project').click();
    cy.get('#delete-project-name').type(ctx.MT_PROJECT_NAME);
    cy.contains('button', 'Delete permanently').click();
    cy.contains('[role="alert"]', 'Project is busy').should('be.visible');
    cy.get('#delete-project-name').should('have.value', ctx.MT_PROJECT_NAME);
    cy.contains('button', 'Delete permanently').click();
    cy.wait('@deleted');
    cy.location('pathname').should('eq', '/dashboard');
  });

  it('keeps membership on cancellation and handles a failed removal before retrying', () => {
    cy.get('.team-remove').should('have.length', 1).click();
    cy.contains('[role="dialog"] button', 'Cancel').click();
    cy.get('.team-remove').click();
    const url = `**/projects/${ctx.projectId}/members/*`;
    cy.intercept('DELETE', url).as('removeMember');
    cy.intercept({ method: 'DELETE', url, times: 1 }, {
      statusCode: 503, body: { detail: 'Please retry removal' },
    }).as('failedRemoval');
    cy.contains('[role="dialog"] button', /^Remove$/).click();
    cy.wait('@failedRemoval');
    cy.get('[role="dialog"] [role="alert"]').should('be.visible');
    cy.contains('[role="dialog"] button', /^Remove$/).click();
    cy.wait('@removeMember').its('response.statusCode').should('eq', 204);
    cy.get('[role="dialog"]').should('not.exist');
    cy.reload();
    cy.contains('.team-list', 'Manager').should('exist');
    cy.get('.team-remove').should('not.exist');
  });

  it('switches automation duration units, saves intervals & max messages, and persists after reload', () => {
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

    // Reset switches off to keep clean state
    for (const rule of ['extract', 'summary']) {
      cy.get(`[aria-labelledby="auto-${rule}-title"][role="switch"]`).uncheck({ force: true });
    }
    cy.contains('button', 'Save changes').should('be.enabled').click();
    cy.wait('@saveAutoSettings').its('response.statusCode').should('eq', 200);
  });

  it('handles platform-members 500 error in Invite member modal and opens contextual Help popovers', () => {
    cy.intercept('GET', `**/projects/${ctx.projectId}/platform-members`, {
      statusCode: 500,
      body: { detail: 'Platform lookup unavailable' },
    }).as('platErr');

    cy.contains('button', 'Invite member').click();
    cy.wait('@platErr').its('response.statusCode').should('eq', 500);
    cy.get('body').type('{esc}');

    cy.get('button[aria-label^="Help for"]').each(($btn) => {
      cy.wrap($btn).click({ force: true });
      cy.get('body').type('{esc}');
    });
  });

  it('BE Statement Boost: roles, check-existence, platform-members (Telegram), member/invitation/delete guards', () => {
    const api = ctx.API_BASE;
    const tgSrv = `e2e_ps_tg_${ctx.tag}`;

    cy.window().then((win) => {
      const mgrSession = JSON.parse(win.sessionStorage.getItem('uniflow.session'));
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };

      cy.request('POST', `${api}/auth/login`, {
        username: ctx.MEMBER,
        password: ctx.TEST_PASS,
      }).then((memLogin) => {
        const memId = memLogin.body.user.id;
        const memAuth = { Authorization: `Bearer ${memLogin.body.token}` };

        // 1. Roles & check-existence
        cy.request(`${api}/roles`).then((res) => {
          expect(res.status).to.eq(200);
          expect(res.body.roles).to.be.an('array');
        });
        cy.request({
          url: `${api}/${mgrId}/projects/check-existence`,
          qs: { server_id: ctx.MT_SERVER_ID },
        }).then((res) => {
          expect(res.status).to.eq(200);
          expect(res.body.exists).to.eq(true);
        });
        cy.request({
          url: `${api}/${mgrId}/projects/check-existence`,
          qs: { server_id: `no_such_srv_${ctx.tag}` },
        }).then((res) => {
          expect(res.status).to.eq(200);
          expect(res.body.exists).to.eq(false);
        });

        // 2. Temporary Telegram project for platform-members branch
        cy.task(
          'runSql',
          `
          INSERT INTO [Project] ([name], [server_id], [platform]) VALUES (N'PS TG ${ctx.tag}', N'${tgSrv}', N'Telegram');
          INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
          SELECT [id], ${mgrId}, N'ps_tg_${ctx.tag}', 1, 1, 0 FROM [Project] WHERE [server_id] = N'${tgSrv}';
          `,
        ).should('deep.include', { ok: true });

        cy.task(
          'runSqlRows',
          `SELECT [id] FROM [Project] WHERE [server_id] = N'${tgSrv}';`,
        ).then((rowsRes) => {
          expect(rowsRes.ok).to.eq(true);
          const tgPid = rowsRes.rows[0][0];

          cy.request({
            method: 'GET',
            url: `${api}/${mgrId}/projects/${tgPid}/platform-members`,
            headers: mgrAuth,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 502, 503]);

          // Cleanup temp project
          cy.task(
            'runSql',
            `
            DELETE FROM [Project_Member] WHERE [project_id] = ${tgPid};
            DELETE FROM [Project] WHERE [id] = ${tgPid};
            `,
          ).should('deep.include', { ok: true });
        });

        // 3. Members / invitations / delete guards
        cy.request({
          method: 'POST',
          url: `${api}/${mgrId + 999}/projects/${ctx.projectId}/members`,
          headers: mgrAuth,
          body: { members: [] },
          failOnStatusCode: false,
        }).its('status').should('eq', 403);

        cy.request({
          method: 'POST',
          url: `${api}/${mgrId}/projects/${ctx.projectId}/members`,
          headers: mgrAuth,
          body: {},
          failOnStatusCode: false,
        }).its('status').should('eq', 422);

        cy.request({
          method: 'POST',
          url: `${api}/${mgrId}/projects/${ctx.projectId}/members`,
          headers: mgrAuth,
          body: {
            members: [{ username: ctx.MANAGER, messaging_account_id: `dup_${ctx.tag}` }],
          },
          failOnStatusCode: false,
        }).its('status').should('be.oneOf', [400, 409]);

        cy.request({
          method: 'POST',
          url: `${api}/${mgrId}/projects/${ctx.projectId}/members`,
          headers: mgrAuth,
          body: {
            members: [{ username: `ghost_user_${ctx.tag}`, messaging_account_id: `gh_${ctx.tag}` }],
          },
          failOnStatusCode: false,
        }).its('status').should('be.oneOf', [400, 404]);

        cy.request({
          method: 'GET',
          url: `${api}/${mgrId}/projects/${ctx.projectId}/invitations`,
          headers: mgrAuth,
        }).its('status').should('eq', 200);

        cy.request({
          method: 'POST',
          url: `${api}/${mgrId}/project-invitations/999999/respond`,
          headers: mgrAuth,
          body: { decision: 'accept' },
          failOnStatusCode: false,
        }).its('status').should('be.oneOf', [400, 404]);

        cy.request({
          method: 'DELETE',
          url: `${api}/${mgrId}/projects/${ctx.projectId}/members/${mgrId}`,
          headers: mgrAuth,
          failOnStatusCode: false,
        }).its('status').should('be.oneOf', [400, 403, 409]);

        cy.request({
          method: 'DELETE',
          url: `${api}/${mgrId}/projects/${ctx.projectId}/members/999999`,
          headers: mgrAuth,
          failOnStatusCode: false,
        }).its('status').should('be.oneOf', [400, 404]);

        cy.request({
          method: 'DELETE',
          url: `${api}/${memId}/projects/${ctx.projectId}`,
          headers: memAuth,
          failOnStatusCode: false,
        }).its('status').should('eq', 403);

        cy.request({
          method: 'DELETE',
          url: `${api}/${mgrId}/projects/999999`,
          headers: mgrAuth,
          failOnStatusCode: false,
        }).its('status').should('eq', 404);

        cy.request({
          method: 'GET',
          url: `${api}/${mgrId}/projects/999999/settings`,
          headers: mgrAuth,
          failOnStatusCode: false,
        }).its('status').should('eq', 404);

        cy.request({
          method: 'PATCH',
          url: `${api}/${mgrId}/projects/${ctx.projectId}/settings`,
          headers: mgrAuth,
          body: { reminder_interval_hours: -5 },
          failOnStatusCode: false,
        }).its('status').should('eq', 422);

        // 4. Real invitation lifecycle (invite -> list -> accept -> remove -> cleanup)
        const invUser = `e2e_ps_inv_${ctx.tag}`;
        cy.request('POST', `${api}/auth/register`, {
          username: invUser,
          password: ctx.TEST_PASS,
          full_name: 'PS Invite Probe',
        }).then((regRes) => {
          expect(regRes.status).to.eq(201);
          const invId = regRes.body.user.id;
          cy.request('POST', `${api}/auth/login`, {
            username: invUser,
            password: ctx.TEST_PASS,
          }).then((invLogin) => {
            const invAuth = { Authorization: `Bearer ${invLogin.body.token}` };

            cy.request({
              method: 'POST',
              url: `${api}/${mgrId}/projects/${ctx.projectId}/members`,
              headers: mgrAuth,
              body: { members: [{ username: invUser, messaging_account_id: `inv_${ctx.tag}` }] },
            }).its('status').should('eq', 201);

            cy.request({
              method: 'GET',
              url: `${api}/${mgrId}/projects/${ctx.projectId}/invitations`,
              headers: mgrAuth,
            }).its('status').should('eq', 200);

            cy.task(
              'runSqlRows',
              `SELECT TOP 1 [notification_id] FROM [Project_Invitation] WHERE [project_id] = ${ctx.projectId} AND [user_id] = ${invId} ORDER BY [notification_id] DESC;`,
            ).then((nRes) => {
              expect(nRes.ok, nRes.error).to.eq(true);
              expect(nRes.rows.length).to.eq(1);
              const notifId = nRes.rows[0][0];

              cy.request({
                method: 'POST',
                url: `${api}/${invId}/project-invitations/${notifId}/respond`,
                headers: invAuth,
                body: { decision: 'accept' },
              }).its('status').should('eq', 200);

              cy.request({
                method: 'DELETE',
                url: `${api}/${mgrId}/projects/${ctx.projectId}/members/${invId}`,
                headers: mgrAuth,
              }).its('status').should('eq', 204);

              cy.task(
                'runSql',
                `
                DELETE FROM [Notification_User] WHERE [user_id] = ${invId};
                DELETE FROM [Project_Invitation] WHERE [user_id] = ${invId};
                DELETE FROM [Project_Member] WHERE [user_id] = ${invId};
                DELETE FROM [User] WHERE [id] = ${invId};
                `,
              ).should('deep.include', { ok: true });
            });
          });
        });

        // 5. AI keys API coverage
        cy.request({
          method: 'GET',
          url: `${api}/${mgrId}/projects/${ctx.projectId}/ai-keys`,
          headers: mgrAuth,
        }).its('status').should('eq', 200);
        cy.request({
          method: 'POST',
          url: `${api}/${mgrId}/projects/${ctx.projectId}/ai-keys`,
          headers: mgrAuth,
          body: { api_key: 'short' },
          failOnStatusCode: false,
        }).its('status').should('be.oneOf', [400, 422]);
        cy.request({
          method: 'POST',
          url: `${api}/ai-keys/validate`,
          headers: mgrAuth,
          body: { api_key: 'short' },
          failOnStatusCode: false,
        }).its('status').should('be.oneOf', [200, 400, 422]);
        cy.request({
          method: 'DELETE',
          url: `${api}/${mgrId}/projects/${ctx.projectId}/ai-keys/999999`,
          headers: mgrAuth,
          failOnStatusCode: false,
        }).its('status').should('be.oneOf', [400, 404]);

        // 6. Decline invitation lifecycle + project read routes
        const decUser = `e2e_ps_dec_${ctx.tag}`;
        cy.request('POST', `${api}/auth/register`, {
          username: decUser,
          password: ctx.TEST_PASS,
          full_name: 'PS Decline Probe',
        }).then((regRes) => {
          expect(regRes.status).to.eq(201);
          const decId = regRes.body.user.id;
          cy.request('POST', `${api}/auth/login`, {
            username: decUser,
            password: ctx.TEST_PASS,
          }).then((decLogin) => {
            const decAuth = { Authorization: `Bearer ${decLogin.body.token}` };

            cy.request({
              method: 'POST',
              url: `${api}/${mgrId}/projects/${ctx.projectId}/members`,
              headers: mgrAuth,
              body: { members: [{ username: decUser, messaging_account_id: `dec_${ctx.tag}` }] },
            }).its('status').should('eq', 201);

            cy.task(
              'runSqlRows',
              `SELECT TOP 1 [notification_id] FROM [Project_Invitation] WHERE [project_id] = ${ctx.projectId} AND [user_id] = ${decId} ORDER BY [notification_id] DESC;`,
            ).then((nRes) => {
              expect(nRes.ok, nRes.error).to.eq(true);
              const notifId = nRes.rows[0][0];

              cy.request({
                method: 'POST',
                url: `${api}/${decId}/project-invitations/${notifId}/respond`,
                headers: decAuth,
                body: { decision: 'decline' },
              }).its('status').should('eq', 200);

              cy.task(
                'runSql',
                `
                DELETE FROM [Notification_User] WHERE [user_id] = ${decId};
                DELETE FROM [Project_Invitation] WHERE [user_id] = ${decId};
                DELETE FROM [Project_Member] WHERE [user_id] = ${decId};
                DELETE FROM [User] WHERE [id] = ${decId};
                `,
              ).should('deep.include', { ok: true });
            });
          });
        });

        cy.request({ method: 'GET', url: `${api}/${mgrId}/projects`, headers: mgrAuth }).its('status').should('eq', 200);
        cy.request({ method: 'GET', url: `${api}/${mgrId}/projects/${ctx.projectId}/role`, headers: mgrAuth }).its('status').should('eq', 200);
        cy.request({ method: 'GET', url: `${api}/${mgrId}/projects/${ctx.projectId}/members`, headers: mgrAuth }).its('status').should('eq', 200);
        cy.request({ method: 'GET', url: `${api}/${mgrId}/projects/${ctx.projectId}/member-ids`, headers: mgrAuth }).its('status').should('eq', 200);
      });
    });
  });

  it('preserves edits after a failed save and persists only changed fields on retry', () => {
    const name = ctx.MT_PROJECT_NAME + ' revised';
    const url = `**/projects/${ctx.projectId}/settings`;
    cy.intercept('PATCH', url).as('save');
    cy.intercept({ method: 'PATCH', url, times: 1 }, {
      statusCode: 503, body: { detail: 'Settings temporarily unavailable' },
    }).as('failedSave');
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
  });
});
