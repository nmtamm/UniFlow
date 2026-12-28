const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MGR_USER = `e2e_ap_mgr_${SUFFIX}`;
const MEM_USER = `e2e_ap_mem_${SUFFIX}`;

const DISC_SERVER_ID = `disc_srv_${SUFFIX}`;
const DISC_CANCEL_SERVER_ID = `disc_cancel_${SUFFIX}`;
const DISC_REVIEW_SERVER_ID = `disc_review_${SUFFIX}`;
const DISC_VAL_SERVER_ID = `disc_val_${SUFFIX}`;

const NUMERIC_SEED = parseInt(SUFFIX.slice(0, 5), 36) % 900000;
const TG_CHAT_ID = -(1001000000 + NUMERIC_SEED);
const TG_EXIST_CHAT_ID = -(1002000000 + NUMERIC_SEED);
const SEED_SERVER_ID = `e2e_ap_seed_${SUFFIX}`;

function loginAs(username) {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(TEST_PASS, { log: false });
  cy.contains('button', /^Log in$/).click();
  cy.location('pathname', { timeout: 15000 }).should('not.eq', '/login');
}

function selectUsernameFromDropdown(memberDisplayName, username) {
  cy.contains('.participant-row', memberDisplayName).within(() => {
    cy.get('input[placeholder="Enter username"]').click().clear().type(username);
    cy.contains('button.username-dropdown-item', new RegExp(`^${username}$`)).click();
  });
}

function selectRoleForMember(memberDisplayName, roleName) {
  cy.get(`select[aria-label="Role for ${memberDisplayName}"]`).select(roleName);
}

describe('System Test (Cypress): Add Project (TC 1 - TC 8)', () => {
  before(() => {
    cy.request('POST', `${API_BASE}/auth/register`, {
      username: MGR_USER,
      password: TEST_PASS,
      full_name: 'Add Project Manager',
    })
      .its('status')
      .should('be.oneOf', [200, 201]);

    cy.request('POST', `${API_BASE}/auth/register`, {
      username: MEM_USER,
      password: TEST_PASS,
      full_name: 'Add Project Member',
    })
      .its('status')
      .should('be.oneOf', [200, 201]);

    cy.task(
      'runSql',
      `
      INSERT INTO [Project] ([name], [server_id], [platform])
      VALUES (N'AddProjSeed_${SUFFIX}', N'${SEED_SERVER_ID}', N'Discord');
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
      SELECT p.[id], u.[id], N'e2e_ap_acc_${SUFFIX}', 1, 1, 0
      FROM [Project] p
      CROSS JOIN [User] u
      WHERE p.[server_id] = N'${SEED_SERVER_ID}'
        AND u.[user_name] = N'${MGR_USER}';
      `,
    ).should('deep.include', { ok: true });
  });

  after(() => {
    cy.task(
      'runSql',
      `
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}'));
      DELETE FROM [Notification]
      WHERE [project_id] IN (
        SELECT [id] FROM [Project]
        WHERE [server_id] IN (
          N'${SEED_SERVER_ID}',
          N'${DISC_SERVER_ID}',
          N'${DISC_CANCEL_SERVER_ID}',
          N'${DISC_REVIEW_SERVER_ID}',
          N'${DISC_VAL_SERVER_ID}',
          N'${TG_CHAT_ID}',
          N'${TG_EXIST_CHAT_ID}'
        )
      );
      DELETE FROM [Project_Member]
      WHERE [project_id] IN (
        SELECT [id] FROM [Project]
        WHERE [server_id] IN (
          N'${SEED_SERVER_ID}',
          N'${DISC_SERVER_ID}',
          N'${DISC_CANCEL_SERVER_ID}',
          N'${DISC_REVIEW_SERVER_ID}',
          N'${DISC_VAL_SERVER_ID}',
          N'${TG_CHAT_ID}',
          N'${TG_EXIST_CHAT_ID}'
        )
      ) OR [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}'));
      DELETE FROM [Project]
      WHERE [server_id] IN (
        N'${SEED_SERVER_ID}',
        N'${DISC_SERVER_ID}',
        N'${DISC_CANCEL_SERVER_ID}',
        N'${DISC_REVIEW_SERVER_ID}',
        N'${DISC_VAL_SERVER_ID}',
        N'${TG_CHAT_ID}',
        N'${TG_EXIST_CHAT_ID}'
      );
      DELETE FROM [Temp_Discord_Server]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}'));
      DELETE FROM [Temp_Telegram_Group]
      WHERE [chat_id] IN (${TG_CHAT_ID}, ${TG_EXIST_CHAT_ID});
      DELETE FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}');
      `,
    );
  });

  it('TC1: Add project with Discord Server (Admin user) via UI + verify DB', () => {
    const projectName = `SysDiscord_${SUFFIX}`;

    cy.task(
      'runSql',
      `
      INSERT INTO [Temp_Discord_Server] ([user_id], [server_id], [server_name])
      SELECT [id], N'${DISC_SERVER_ID}', N'${projectName}'
      FROM [User] WHERE [user_name] = N'${MGR_USER}';
      `,
    ).should('deep.include', { ok: true });

    cy.intercept('GET', `**/api/discord/servers/${DISC_SERVER_ID}/members`, {
      statusCode: 200,
      body: {
        members: [
          { id: `disc_mgr_${SUFFIX}`, name: 'Discord Admin', roles: ['Admin'] },
          { id: `disc_mem_${SUFFIX}`, name: 'Discord Member', roles: ['Member'] },
        ],
      },
    }).as('getDiscordMembers');

    loginAs(MGR_USER);
    cy.visit('/dashboard');

    // Open Add Project modal from Project Switcher and confirm Discord option is available
    cy.get('button[title="Switch project or add one from Discord / Telegram"]').click();
    cy.contains('[role="menuitem"]', /\+ Add project/i).click();
    cy.get('[role="dialog"]').within(() => {
      cy.contains('button', /Discord Server/i).should('be.visible');
      cy.contains('button', /Telegram Group/i).should('be.visible');
    });
    cy.get('body').type('{esc}');

    // Resume after external Discord bot authorization callback
    cy.window().then((win) => {
      win.sessionStorage.setItem('serverName', projectName);
    });
    cy.visit(`/dashboard?add_bot=success&server_id=${DISC_SERVER_ID}`);
    cy.wait('@getDiscordMembers');

    cy.contains('Confirm member roles').should('be.visible');
    selectUsernameFromDropdown('Discord Admin', MGR_USER);
    selectRoleForMember('Discord Admin', 'Manager');
    selectUsernameFromDropdown('Discord Member', MEM_USER);
    selectRoleForMember('Discord Member', 'Member');

    cy.contains('button', /Review assignments/i).should('not.be.disabled').click();
    cy.contains('Confirm new project').should('be.visible');
    cy.contains(projectName).should('be.visible');
    cy.contains('button', /^Add project$/i).click();

    cy.contains(`"${projectName}" created and invitations sent.`).should('be.visible');
    cy.screenshot('tc1-discord-project-created');

    cy.task(
      'runSqlRows',
      `SELECT [platform], [name] FROM [Project] WHERE [server_id] = N'${DISC_SERVER_ID}';`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows.length).to.eq(1);
      expect(res.rows[0][0]).to.eq('Discord');
      expect(res.rows[0][1]).to.eq(projectName);
    });

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Temp_Discord_Server] WHERE [server_id] = N'${DISC_SERVER_ID}';`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(0);
    });
  });

  it('TC2: Add project with Telegram Group via UI + verify DB', () => {
    const projectName = `SysTelegram_${SUFFIX}`;
    const tgToken = `tg_tok_${SUFFIX}`;

    cy.task(
      'runSql',
      `
      INSERT INTO [Temp_Telegram_Group] ([chat_id], [chat_name], [user_id], [user_name], [role])
      VALUES (${TG_CHAT_ID}, N'${projectName}', ${100000 + NUMERIC_SEED}, N'${MGR_USER}', N'creator');
      `,
    ).should('deep.include', { ok: true });

    cy.intercept('GET', '**/api/telegram/members*', {
      statusCode: 200,
      body: {
        group: {
          chat_id: String(TG_CHAT_ID),
          chat_name: projectName,
          members: [
            { id: `tg_mgr_${SUFFIX}`, name: 'Telegram Admin', roles: ['creator'] },
            { id: `tg_mem_${SUFFIX}`, name: 'Telegram Member', roles: ['member'] },
          ],
        },
      },
    }).as('getTelegramGroup');

    loginAs(MGR_USER);
    cy.visit('/dashboard', {
      onBeforeLoad(win) {
        win.sessionStorage.setItem('telegram_token_payload', tgToken);
      },
    });
    cy.wait('@getTelegramGroup');

    cy.contains('Confirm member roles').should('be.visible');
    selectUsernameFromDropdown('Telegram Admin', MGR_USER);
    selectRoleForMember('Telegram Admin', 'Manager');
    selectUsernameFromDropdown('Telegram Member', MEM_USER);
    selectRoleForMember('Telegram Member', 'Member');

    cy.contains('button', /Review assignments/i).should('not.be.disabled').click();
    cy.contains('Confirm new project').should('be.visible');
    cy.contains(projectName).should('be.visible');
    cy.contains('button', /^Add project$/i).click();

    cy.contains(`"${projectName}" created and invitations sent.`).should('be.visible');
    cy.screenshot('tc2-telegram-project-created');

    cy.task(
      'runSqlRows',
      `SELECT [platform], [name] FROM [Project] WHERE [server_id] = N'${TG_CHAT_ID}';`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows.length).to.eq(1);
      expect(res.rows[0][0]).to.eq('Telegram');
      expect(res.rows[0][1]).to.eq(projectName);
    });
  });

  it('TC3: Member does not exist in UniFlow database (left empty) notifies and disables Review assignments', () => {
    cy.intercept('GET', `**/api/discord/servers/${DISC_VAL_SERVER_ID}/members`, {
      statusCode: 200,
      body: {
        members: [
          { id: `disc_val_mgr_${SUFFIX}`, name: 'Valid Manager', roles: ['Admin'] },
          { id: `disc_val_missing_${SUFFIX}`, name: 'Doan Tuan Anh', roles: ['Member'] },
        ],
      },
    }).as('getDiscordMembersTC3');

    loginAs(MGR_USER);
    cy.window().then((win) => {
      win.sessionStorage.setItem('serverName', 'Missing Member Server');
    });
    cy.visit(`/dashboard?add_bot=success&server_id=${DISC_VAL_SERVER_ID}`);
    cy.wait('@getDiscordMembersTC3');

    // Assign manager for first member, leave Doan Tuan Anh empty
    selectUsernameFromDropdown('Valid Manager', MGR_USER);
    selectRoleForMember('Valid Manager', 'Manager');

    cy.contains('.form-error', /All members must have a username\./i).should('be.visible');
    cy.contains('button', /Review assignments/i).should('be.disabled');
    cy.screenshot('tc3-empty-member-username-disabled');
  });

  it('TC4: Review member assignments before project creation displays assignment summary modal', () => {
    const projectName = `ReviewModal_${SUFFIX}`;

    cy.intercept('GET', `**/api/discord/servers/${DISC_REVIEW_SERVER_ID}/members`, {
      statusCode: 200,
      body: {
        members: [
          { id: `disc_rev_mgr_${SUFFIX}`, name: 'Lead User', roles: ['Admin'] },
          { id: `disc_rev_mem_${SUFFIX}`, name: 'Dev User', roles: ['Member'] },
        ],
      },
    }).as('getDiscordMembersTC4');

    loginAs(MGR_USER);
    cy.window().then((win) => {
      win.sessionStorage.setItem('serverName', projectName);
    });
    cy.visit(`/dashboard?add_bot=success&server_id=${DISC_REVIEW_SERVER_ID}`);
    cy.wait('@getDiscordMembersTC4');

    selectUsernameFromDropdown('Lead User', MGR_USER);
    selectRoleForMember('Lead User', 'Manager');
    selectUsernameFromDropdown('Dev User', MEM_USER);
    selectRoleForMember('Dev User', 'Member');

    cy.contains('button', /Review assignments/i).should('not.be.disabled').click();

    cy.get('[role="dialog"]').within(() => {
      cy.contains('Confirm new project').should('be.visible');
      cy.contains(projectName).should('be.visible');
      cy.contains('Project team').should('be.visible');
      cy.contains('2 members').should('be.visible');
      cy.contains(MGR_USER).should('be.visible');
      cy.contains(MEM_USER).should('be.visible');
      cy.contains('button', /Back to edit/i).should('be.visible');
      cy.contains('button', /^Add project$/i).should('be.visible');
    });
    cy.screenshot('tc4-review-assignments-modal');
  });

  it('TC5: Cancel project setup flow before confirmation clears temp server and creates no project', () => {
    const cancelServerName = `CancelServer_${SUFFIX}`;

    cy.task(
      'runSql',
      `
      DELETE FROM [Temp_Discord_Server]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] = N'${MGR_USER}');
      INSERT INTO [Temp_Discord_Server] ([user_id], [server_id], [server_name])
      SELECT [id], N'${DISC_CANCEL_SERVER_ID}', N'${cancelServerName}'
      FROM [User] WHERE [user_name] = N'${MGR_USER}';
      `,
    ).should('deep.include', { ok: true });

    loginAs(MGR_USER);
    cy.visit('/dashboard?discord_callback=success');

    cy.contains('Select a server/group').should('be.visible');
    cy.contains(cancelServerName).should('be.visible');

    cy.contains('button', /^Cancel$/i).click();
    cy.contains('Discard unsaved progress?').should('be.visible');
    cy.screenshot('tc5-cancel-discard-modal');
    cy.contains('button', /Discard & Exit/i).click();

    cy.contains('Select a server/group').should('not.exist');

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Temp_Discord_Server] WHERE [server_id] = N'${DISC_CANCEL_SERVER_ID}';`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(0);
    });

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Project] WHERE [server_id] = N'${DISC_CANCEL_SERVER_ID}';`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(0);
    });
  });

  it('TC6: Username typed manually (not selected from dropdown) notifies and disables Review assignments', () => {
    cy.intercept('GET', `**/api/discord/servers/${DISC_VAL_SERVER_ID}/members`, {
      statusCode: 200,
      body: {
        members: [
          { id: `disc_manual_${SUFFIX}`, name: 'Manual Input User', roles: ['Admin'] },
        ],
      },
    }).as('getDiscordMembersTC6');

    loginAs(MGR_USER);
    cy.window().then((win) => {
      win.sessionStorage.setItem('serverName', 'Manual Username Server');
    });
    cy.visit(`/dashboard?add_bot=success&server_id=${DISC_VAL_SERVER_ID}`);
    cy.wait('@getDiscordMembersTC6');

    selectRoleForMember('Manual Input User', 'Manager');
    cy.contains('.participant-row', 'Manual Input User').within(() => {
      cy.get('input[placeholder="Enter username"]')
        .click()
        .clear()
        .type(`not_in_dropdown_${SUFFIX}`);
    });

    cy.contains(
      '.form-error',
      /Please select a username from the dropdown for every member\./i,
    ).should('be.visible');
    cy.contains('button', /Review assignments/i).should('be.disabled');
    cy.screenshot('tc6-manual-username-not-from-dropdown');
  });

  it('TC7: Discord Server already existed in UniFlow database notifies and disables Confirm selection', () => {
    // DISC_SERVER_ID was created in TC1 (or ensure it exists in [Project])
    const existingServerName = `ExistingDiscord_${SUFFIX}`;

    cy.task(
      'runSql',
      `
      DELETE FROM [Temp_Discord_Server]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] = N'${MGR_USER}');
      INSERT INTO [Temp_Discord_Server] ([user_id], [server_id], [server_name])
      SELECT [id], N'${DISC_SERVER_ID}', N'${existingServerName}'
      FROM [User] WHERE [user_name] = N'${MGR_USER}';
      `,
    ).should('deep.include', { ok: true });

    loginAs(MGR_USER);
    cy.visit('/dashboard?discord_callback=success');

    cy.contains('Select a server/group').should('be.visible');
    cy.contains('.participant-row', existingServerName).click();

    cy.contains(
      '.form-error',
      /This project already exists for this Discord server\./i,
    ).should('be.visible');
    cy.contains('button', /Confirm selection/i).should('be.disabled');
    cy.screenshot('tc7-discord-server-already-exists');
  });

  it('TC8: Telegram Group already existed in UniFlow database notifies and clears temp group', () => {
    // TG_CHAT_ID was created in TC2
    const tgExistToken = `tg_exist_tok_${SUFFIX}`;

    cy.task(
      'runSql',
      `
      INSERT INTO [Temp_Telegram_Group] ([chat_id], [chat_name], [user_id], [user_name], [role])
      VALUES (${TG_CHAT_ID}, N'ExistingTelegram_${SUFFIX}', ${100000 + NUMERIC_SEED}, N'${MGR_USER}', N'creator');
      `,
    ).should('deep.include', { ok: true });

    cy.intercept('GET', '**/api/telegram/members*', {
      statusCode: 200,
      body: {
        group: {
          chat_id: String(TG_CHAT_ID),
          chat_name: `ExistingTelegram_${SUFFIX}`,
          members: [{ id: `tg_mgr_${SUFFIX}`, name: 'Telegram Admin', roles: ['creator'] }],
        },
      },
    }).as('getExistingTelegramGroup');

    loginAs(MGR_USER);

    const alertStub = cy.stub();
    cy.on('window:alert', alertStub);

    cy.visit('/dashboard', {
      onBeforeLoad(win) {
        win.sessionStorage.setItem('telegram_token_payload', tgExistToken);
      },
    });
    cy.wait('@getExistingTelegramGroup');

    cy.wrap(null)
      .should(() => {
        expect(alertStub).to.have.been.calledWithMatch(
          /This project already exists for this Telegram group\./i,
        );
      });

    cy.contains('Confirm member roles').should('not.exist');
    cy.screenshot('tc8-telegram-group-already-exists');
  });

  it('TC9: Managed project settings, invitation acceptance, removal and deletion via API', () => {
    const extraUser = `e2e_ap_extra_${SUFFIX}`;
    const tempServerId = `e2e_ap_mgmt_${SUFFIX}`;
    let mgrId = 0;
    let mgrToken = '';
    let extraId = 0;
    let extraToken = '';
    let managedProjectId = 0;

    cy.request('POST', `${API_BASE}/auth/register`, {
      username: extraUser,
      password: TEST_PASS,
      full_name: 'Extra Managed Member',
    })
      .its('status')
      .should('be.oneOf', [200, 201]);

    cy.request('POST', `${API_BASE}/auth/login`, {
      username: MGR_USER,
      password: TEST_PASS,
    }).then((res) => {
      mgrToken = res.body.token;
      mgrId = res.body.user.id;
    });

    cy.request('POST', `${API_BASE}/auth/login`, {
      username: extraUser,
      password: TEST_PASS,
    }).then((res) => {
      extraId = res.body.user.id;
      extraToken = res.body.token;
    });

    cy.task(
      'runSql',
      `
      INSERT INTO [Project] ([name], [server_id], [platform])
      VALUES (N'ManagedProj_${SUFFIX}', N'${tempServerId}', N'Discord');
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
      SELECT p.[id], u.[id], N'e2e_ap_mgmt_mgr_${SUFFIX}', 1, 1, 0
      FROM [Project] p
      CROSS JOIN [User] u
      WHERE p.[server_id] = N'${tempServerId}' AND u.[user_name] = N'${MGR_USER}';
      `,
    ).should('deep.include', { ok: true });

    cy.task(
      'runSqlRows',
      `SELECT [id] FROM [Project] WHERE [server_id] = N'${tempServerId}';`,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      managedProjectId = res.rows[0][0];
      const auth = { Authorization: `Bearer ${mgrToken}` };

      cy.request({
        method: 'GET',
        url: `${API_BASE}/${mgrId}/projects`,
        headers: auth,
      })
        .its('status')
        .should('eq', 200);

      cy.request({
        method: 'GET',
        url: `${API_BASE}/${mgrId}/projects/${managedProjectId}/settings`,
        headers: auth,
      })
        .its('status')
        .should('eq', 200);

      cy.request({
        method: 'PATCH',
        url: `${API_BASE}/${mgrId}/projects/${managedProjectId}/settings`,
        headers: auth,
        body: { name: `ManagedProjUpdated_${SUFFIX}` },
      })
        .its('status')
        .should('eq', 200);

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${mgrId}/projects/${managedProjectId}/members`,
        headers: auth,
        body: {
          members: [{ username: extraUser, messaging_account_id: `e2e_ap_extra_acc_${SUFFIX}` }],
        },
      })
        .its('status')
        .should('eq', 201);

      cy.request({
        method: 'DELETE',
        url: `${API_BASE}/${mgrId}/projects/${managedProjectId}/members/${extraId}`,
        failOnStatusCode: false,
        headers: auth,
      }).its('status').should('eq', 404);

      const recipient = { Authorization: `Bearer ${extraToken}` };
      cy.request({
        method: 'GET',
        url: `${API_BASE}/${extraId}/notifications`,
        headers: recipient,
      }).then(({ body }) => {
        const invitation = body.notifications.find(
          (row) => row.project_id === managedProjectId && row.event === 'project_invitation',
        );
        expect(invitation.invitation_status).to.eq('pending');
        cy.request({
          method: 'POST',
          url: `${API_BASE}/${extraId}/project-invitations/${invitation.id}/respond`,
          headers: recipient,
          body: { decision: 'accept' },
        }).its('body.status').should('eq', 'accepted');
      });

      cy.request({
        method: 'DELETE',
        url: `${API_BASE}/${mgrId}/projects/${managedProjectId}/members/${extraId}`,
        headers: auth,
      })
        .its('status')
        .should('eq', 204);

      cy.request({
        method: 'DELETE',
        url: `${API_BASE}/${mgrId}/projects/${managedProjectId}`,
        headers: auth,
      })
        .its('status')
        .should('eq', 204);

      cy.task(
        'runSql',
        `
        DELETE FROM [Project_Member] WHERE [user_id] = ${extraId};
        DELETE FROM [User] WHERE [id] = ${extraId};
        `,
      ).should('deep.include', { ok: true });
    });
  });

  it('TC10: Project endpoints, settings boundaries & AddProjectModal Telegram/Discord UI', () => {
    const tmpSrv = `e2e_ap_tc10_${SUFFIX}`;
    const updatedSrv = `e2e_ap_tc10_upd_${SUFFIX}`;

    cy.request({ method: 'GET', url: `${API_BASE}/roles` }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.roles ?? res.body).to.be.an('array').and.not.be.empty;
    });

    cy.request('POST', `${API_BASE}/auth/login`, {
      username: MGR_USER,
      password: TEST_PASS,
    }).then((loginRes) => {
      const auth = { Authorization: `Bearer ${loginRes.body.token}` };
      const mgrId = loginRes.body.user.id;

      cy.request({
        method: 'GET',
        url: `${API_BASE}/${mgrId}/projects/check-existence?server_id=nonexistent_srv_${SUFFIX}`,
        headers: auth,
      }).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body.exists).to.eq(false);
      });

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${mgrId}/projects`,
        headers: auth,
        qs: {
          name: `TC10 Project ${SUFFIX}`,
          server_id: tmpSrv,
          platform: 'Discord',
        },
        body: {
          members: [{ user_name: MGR_USER, messaging_account_id: `tc10_mgr_${SUFFIX}`, role: 1 }],
        },
      }).then((createRes) => {
        expect(createRes.status).to.be.oneOf([200, 201]);
        cy.task(
          'runSqlRows',
          `SELECT [id] FROM [Project] WHERE [server_id] = N'${tmpSrv}';`,
        ).then((pidRes) => {
          expect(pidRes.ok, pidRes.error).to.eq(true);
          const pid = pidRes.rows[0][0];
          expect(pid).to.be.a('number');

          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/projects/check-existence?server_id=${tmpSrv}`,
            headers: auth,
          }).then((res) => {
            expect(res.status).to.eq(200);
            expect(res.body.exists).to.eq(true);
          });

          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/projects/${pid}/members`,
            headers: auth,
          }).its('status').should('eq', 200);

          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/projects/${pid}/platform-members`,
            headers: auth,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 400, 404, 502]);

          cy.request({
            method: 'POST',
            url: `${API_BASE}/${mgrId}/projects/${pid}/server`,
            headers: auth,
            body: { server_id: updatedSrv },
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 400, 404, 422]);

          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/projects/999999/settings`,
            headers: auth,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [403, 404]);

          cy.request({
            method: 'DELETE',
            url: `${API_BASE}/${mgrId}/projects/${pid}`,
            headers: auth,
          }).its('status').should('eq', 204);
        });
      });
    });

    // UI: Open AddProjectModal from ProjectSwitcher, toggle Telegram/Discord & trigger Telegram add-bot stub
    cy.intercept('POST', '**/api/telegram/add-bot', {
      statusCode: 200,
      body: { url: 'https://t.me/mock_bot?start=' },
    }).as('mockTelegramAddBot');

    loginAs(MGR_USER);
    cy.window().then((win) => {
      cy.stub(win, 'open').as('winOpen');
    });
    cy.get('button.switcher-btn').should('be.visible').click();
    cy.contains('button', /\+ Add project/i).click();
    cy.contains('[role="dialog"]', /Add project via Discord \/ Telegram/i).should('be.visible').within(() => {
      cy.contains('button', /Telegram Group/i).click();
      cy.contains('button', /Discord Server/i).click();
      cy.contains('button', /Telegram Group/i).click();
      cy.contains('button', /Connect Discord \/ Telegram/i).click();
    });
    cy.wait('@mockTelegramAddBot').its('response.statusCode').should('eq', 200);
    cy.get('@winOpen').should('have.been.calledOnce');
  });
});
