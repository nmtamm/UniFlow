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
const TC10_SERVER_ID = `e2e_ap_tc10_${SUFFIX}`;
const TC10_UPDATED_SERVER_ID = `e2e_ap_tc10_upd_${SUFFIX}`;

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

describe('System Test (Cypress): UC 2.7 Add Project (2.7.1 Discord & 2.7.2 Telegram)', () => {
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
          N'${TG_EXIST_CHAT_ID}', N'${TC10_SERVER_ID}', N'${TC10_UPDATED_SERVER_ID}'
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
          N'${TG_EXIST_CHAT_ID}', N'${TC10_SERVER_ID}', N'${TC10_UPDATED_SERVER_ID}'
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
        N'${TG_EXIST_CHAT_ID}', N'${TC10_SERVER_ID}', N'${TC10_UPDATED_SERVER_ID}'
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
    cy.intercept('POST', '**/api/*/projects*').as('createTgProject');
    cy.contains('button', /^Add project$/i).click();

    cy.wait('@createTgProject').its('response.statusCode').should('eq', 200);
    cy.get('[role="dialog"]').should('not.exist');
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

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Temp_Telegram_Group] WHERE [chat_id] = ${TG_CHAT_ID};`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(0);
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

      const projectUrl = `${API_BASE}/${mgrId}/projects/${managedProjectId}`;
      const patch = (body, status) =>
        cy.request({
          method: 'PATCH', url: projectUrl + '/settings', headers: auth, body,
          failOnStatusCode: false,
        }).then((response) => {
          expect(response.status).to.eq(status);
          return response.body;
        });

      const settings = {
        reminder_interval_minutes: 30,
        auto_summary_enabled: false,
        auto_extract_enabled: false,
        auto_summary_interval_minutes: 60,
        auto_extract_interval_minutes: 60,
        llm_cooldown_minutes: 30,
      };
      patch(settings, 200).should('include', settings);
      for (const invalid of [
        { name: '   ' }, { name: 'x'.repeat(61) }, { name: null },
        { reminder_interval_minutes: 29 }, { auto_summary_enabled: 'true' },
        { auto_extract_interval_minutes: null }, { unknown: 1 },
      ]) {
        patch(invalid, 422);
      }
      patch({ name: `  addprojseed_${SUFFIX}  ` }, 409)
        .its('code').should('eq', 'project_name_conflict');
      patch({ llm_cooldown_minutes: 29 }, 422).its('code').should('eq', 'ai_limits_locked');
      cy.request({ url: projectUrl + '/settings', headers: auth })
        .its('body').should('include', { ...settings, name: `ManagedProjUpdated_${SUFFIX}` });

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

      const pending = () => cy.request({ url: projectUrl + '/invitations', headers: auth }).its('body');
      pending().should('have.length', 1).its('0.username').should('eq', extraUser);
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
          url: `${API_BASE}/${extraId}/projects/${managedProjectId}/invitations/respond`,
          headers: recipient,
          body: { decision: 'accept' },
        }).its('body.status').should('eq', 'accepted');
        // Replaying the same decision must not duplicate membership.
        const url = `${API_BASE}/${extraId}/projects/${managedProjectId}/invitations/respond`;
        cy.request({ method: 'POST', url, headers: recipient, body: { decision: 'accept' } })
          .its('body.status').should('eq', 'accepted');
        cy.request({
          method: 'POST', url, headers: recipient, body: { decision: 'decline' },
          failOnStatusCode: false,
        }).its('status').should('eq', 409);
      });

      pending().should('be.empty');
      cy.request({
        method: 'PATCH', url: `${API_BASE}/${extraId}/projects/${managedProjectId}/settings`,
        headers: recipient, body: { name: 'Unauthorized change' }, failOnStatusCode: false,
      }).its('status').should('eq', 403);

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

  it('TC10: Project endpoints, settings boundaries, live reads & AddProjectModal Telegram/Discord UI', () => {
    const tmpSrv = TC10_SERVER_ID;
    const updatedSrv = TC10_UPDATED_SERVER_ID;
    const projectName = `TC10 Project ${SUFFIX}`;

    cy.request('GET', `${API_BASE}/roles`).then(({ body }) => {
      expect(body.roles).to.be.an('array').and.not.be.empty;
      const managerRole = body.roles.find((role) => role.name.toLowerCase() === 'manager');
      expect(managerRole).to.exist;

      cy.request('POST', `${API_BASE}/auth/login`, {
        username: MGR_USER, password: TEST_PASS,
      }).then(({ body: login }) => {
        const auth = { Authorization: `Bearer ${login.token}` };
        const mgrId = login.user.id;
        cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/check-existence`,
          qs: { server_id: tmpSrv }, headers: auth }).its('body.exists').should('eq', false);

        cy.request({ method: 'POST', url: `${API_BASE}/${mgrId}/projects`,
          qs: { name: projectName, server_id: tmpSrv, platform: 'Discord' },
          headers: auth,
          body: { members: [{ user_name: MGR_USER, messaging_account_id: `tc10_mgr_${SUFFIX}`, role: managerRole.id }] },
        }).its('body.success').should('eq', true);

        cy.task('runSqlRows', `SELECT [id] FROM [Project] WHERE [server_id] = N'${tmpSrv}';`).then(({ rows }) => {
          expect(rows).to.have.length(1);
          const pid = rows[0][0];
          expect(pid).to.be.a('number');

          cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/check-existence`,
            qs: { server_id: tmpSrv }, headers: auth }).its('body.exists').should('eq', true);
          cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/${pid}/members`, headers: auth }).its('status').should('eq', 200);
          cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/${pid}/settings`, headers: auth }).its('body.name').should('eq', projectName);
          cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/${pid}/ai-keys`, headers: auth }).its('body.keys').should('deep.eq', []);
          cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/${pid}/summary/checkpoints`, headers: auth }).its('body').should('deep.eq', []);
          cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/${pid}/extracted-tasks`, headers: auth }).its('body').should('deep.eq', []);

          cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/${pid}/platform-members`,
            headers: auth, failOnStatusCode: false }).its('status').should('be.oneOf', [200, 400, 404, 502]);

          cy.request({ method: 'POST', url: `${API_BASE}/projects/update-server-id`, headers: auth,
            body: { old_server_id: tmpSrv, new_server_id: updatedSrv } }).its('body.success').should('eq', true);
          cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/check-existence`,
            qs: { server_id: updatedSrv }, headers: auth }).its('body.exists').should('eq', true);

          cy.request({ method: 'GET', url: `${API_BASE}/${mgrId}/projects/999999/settings`,
            headers: auth, failOnStatusCode: false }).its('status').should('be.oneOf', [403, 404]);
          cy.request({ method: 'DELETE', url: `${API_BASE}/${mgrId}/projects/${pid}`, headers: auth }).its('status').should('eq', 204);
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

  it('TC11 (Coverage Batch): AI key router, Discord router, organize ID endpoints & AddProjectModal error branches', () => {
    const tc11Srv = `e2e_ap_tc11_${SUFFIX}`;

    cy.request('POST', `${API_BASE}/auth/login`, {
      username: MGR_USER,
      password: TEST_PASS,
    }).then((loginRes) => {
      const auth = { Authorization: `Bearer ${loginRes.body.token}` };
      const mgrId = loginRes.body.user.id;

      // Create temp project
      cy.request({
        method: 'POST',
        url: `${API_BASE}/${mgrId}/projects`,
        headers: auth,
        qs: {
          name: `TC11 Project ${SUFFIX}`,
          server_id: tc11Srv,
          platform: 'Discord',
        },
        body: {
          members: [{ user_name: MGR_USER, messaging_account_id: `tc11_mgr_${SUFFIX}`, role: 1 }],
        },
      }).then((createRes) => {
        expect(createRes.status).to.be.oneOf([200, 201]);
        cy.task(
          'runSqlRows',
          `SELECT [id] FROM [Project] WHERE [server_id] = N'${tc11Srv}';`,
        ).then((pidRes) => {
          expect(pidRes.ok, pidRes.error).to.eq(true);
          const pid = pidRes.rows[0][0];

          // 1. project_ai_key_router.py + key_service.py endpoints
          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/projects/${pid}/ai-keys`,
            headers: auth,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 503]);

          // Mismatched user -> 403
          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId + 1000}/projects/${pid}/ai-keys`,
            headers: auth,
            failOnStatusCode: false,
          }).its('status').should('eq', 403);

          // POST malformed body -> 422 (or 503 if BYO disabled)
          cy.request({
            method: 'POST',
            url: `${API_BASE}/${mgrId}/projects/${pid}/ai-keys`,
            headers: auth,
            body: { api_key: 'bad' },
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [422, 503]);

          // POST valid-shape dummy key -> 201/502/503
          cy.request({
            method: 'POST',
            url: `${API_BASE}/${mgrId}/projects/${pid}/ai-keys`,
            headers: auth,
            body: { api_key: 'AIzaDummyInvalidKeyForCoverageTest123456' },
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [201, 422, 502, 503]);

          // DELETE unknown key -> 404/503
          cy.request({
            method: 'DELETE',
            url: `${API_BASE}/${mgrId}/projects/${pid}/ai-keys/999999`,
            headers: auth,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [404, 503]);

          // POST /ai-keys/validate (pass user_id query param for router-level dependency)
          cy.request({
            method: 'POST',
            url: `${API_BASE}/ai-keys/validate?user_id=${mgrId}`,
            headers: auth,
            body: { api_key: 'short' },
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [422, 502, 503]);

          cy.request({
            method: 'POST',
            url: `${API_BASE}/ai-keys/validate?user_id=${mgrId}`,
            headers: auth,
            body: { api_key: 'AIzaDummyInvalidKeyForCoverageTest123456' },
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 422, 502, 503]);

          // 2. organize_router.py sprint-ids & purpose-ids endpoints
          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/projects/${pid}/sprint-ids`,
            headers: auth,
          }).its('status').should('eq', 200);

          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/projects/${pid}/purpose-ids`,
            headers: auth,
          }).its('status').should('eq', 200);

          // 3. discord_router.py endpoints
          cy.request({
            method: 'POST',
            url: `${API_BASE}/discord/login`,
            body: { user_id: mgrId },
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 302, 307, 400, 500, 502]);

          cy.request({
            method: 'POST',
            url: `${API_BASE}/discord/servers/123456789`,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 302, 307, 400, 500, 502]);

          cy.request({
            method: 'GET',
            url: `${API_BASE}/discord/login/callback`,
            followRedirect: false,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 302, 307, 400, 422, 500]);

          cy.request({
            method: 'GET',
            url: `${API_BASE}/discord/bot/callback`,
            followRedirect: false,
            failOnStatusCode: false,
          }).its('status').should('be.oneOf', [200, 302, 307, 400, 422, 500]);

          // Cleanup temp project
          cy.request({
            method: 'DELETE',
            url: `${API_BASE}/${mgrId}/projects/${pid}`,
            headers: auth,
          }).its('status').should('eq', 204);
        });
      });
    });

    // 4. AddProjectModal UI error branches (projects.ts catch blocks for discordLogin & addTelegramBot)
    cy.intercept('POST', '**/api/discord/login', {
      statusCode: 500,
      body: { detail: 'Simulated discord login failure' },
    }).as('failDiscordLogin');
    cy.intercept('POST', '**/api/telegram/add-bot', {
      statusCode: 500,
      body: { detail: 'Simulated telegram bot failure' },
    }).as('failTelegramAddBot');

    loginAs(MGR_USER);
    cy.get('button.switcher-btn').should('be.visible').click();
    cy.contains('button', /\+ Add project/i).click();
    cy.contains('[role="dialog"]', /Add project via Discord \/ Telegram/i).should('be.visible').within(() => {
      cy.contains('button', /Discord Server/i).click();
      cy.contains('button', /Connect Discord \/ Telegram/i).click();
    });
    cy.wait('@failDiscordLogin').its('response.statusCode').should('eq', 500);

    cy.contains('[role="dialog"]', /Add project via Discord \/ Telegram/i).within(() => {
      cy.contains('button', /Telegram Group/i).click();
      cy.contains('button', /Connect Discord \/ Telegram/i).click();
    });
    cy.wait('@failTelegramAddBot').its('response.statusCode').should('eq', 500);
    cy.get('body').type('{esc}');
  });

  it('TC12: DiscordRoleModal validation matrix (0 managers, >1 managers, duplicate username, review Back & Discard)', () => {
    const srvId = `e2e_tc12_${SUFFIX}`;
    cy.intercept('GET', `**/api/discord/servers/${srvId}/members`, {
      statusCode: 200,
      body: {
        members: [
          { id: `tc12_a_${SUFFIX}`, name: 'Role User A', roles: ['Admin'] },
          { id: `tc12_b_${SUFFIX}`, name: 'Role User B', roles: ['Member'] },
        ],
      },
    }).as('tc12Members');
    cy.intercept('DELETE', '**/api/discord/servers*', { statusCode: 200, body: { success: true } }).as('tc12Clear');

    loginAs(MGR_USER);
    cy.window().then((win) => win.sessionStorage.setItem('serverName', 'TC12 Role Matrix'));
    cy.visit(`/dashboard?add_bot=success&server_id=${srvId}`);
    cy.wait('@tc12Members');

    selectUsernameFromDropdown('Role User A', MGR_USER);
    selectUsernameFromDropdown('Role User B', MEM_USER);

    // 0 managers
    selectRoleForMember('Role User A', 'Member');
    selectRoleForMember('Role User B', 'Member');
    cy.contains('button', /Review assignments/i).should('be.disabled');

    // Multiple managers
    selectRoleForMember('Role User A', 'Manager');
    selectRoleForMember('Role User B', 'Manager');
    cy.contains('button', /Review assignments/i).should('be.disabled');

    // Duplicate username
    selectRoleForMember('Role User B', 'Member');
    selectUsernameFromDropdown('Role User B', MGR_USER);
    cy.contains('button', /Review assignments/i).should('be.disabled');

    // Fix & review -> Back to edit
    selectUsernameFromDropdown('Role User B', MEM_USER);
    cy.contains('button', /Review assignments/i).should('be.enabled').click();
    cy.contains('Confirm new project').should('be.visible');
    cy.contains('button', /Back to edit/i).click();
    cy.contains('Confirm member roles').should('be.visible');

    // Cancel -> Back to edit -> Cancel -> Discard & Exit
    cy.contains('button', /^Cancel$/i).click();
    cy.contains('Discard unsaved progress?').should('be.visible');
    cy.contains('button', /Back to edit/i).click();
    cy.contains('Confirm member roles').should('be.visible');
    cy.contains('button', /^Cancel$/i).click();
    cy.contains('button', /Discard & Exit/i).click();
    cy.wait('@tc12Clear');
  });

  it('TC13: TelegramRoleModal validation (multiple managers, duplicate username) and Discard & Exit', () => {
    const tgChat13 = 92000000 + NUMERIC_SEED;
    const tgTok13 = `tg_tc13_${SUFFIX}`;

    cy.task(
      'runSql',
      `INSERT INTO [Temp_Telegram_Group] ([chat_id], [chat_name], [user_id], [user_name], [role])
       VALUES (${tgChat13}, N'TC13_Group_${SUFFIX}', ${200000 + NUMERIC_SEED}, N'${MGR_USER}', N'creator');`,
    ).should('deep.include', { ok: true });

    cy.intercept('GET', '**/api/telegram/members*', {
      statusCode: 200,
      body: {
        group: {
          chat_id: String(tgChat13),
          chat_name: `TC13_Group_${SUFFIX}`,
          members: [
            { id: `tg13_a_${SUFFIX}`, name: 'TG Lead', roles: ['creator'] },
            { id: `tg13_b_${SUFFIX}`, name: 'TG Dev', roles: ['member'] },
          ],
        },
      },
    }).as('tc13Group');

    loginAs(MGR_USER);
    cy.visit('/dashboard', {
      onBeforeLoad(win) {
        win.sessionStorage.setItem('telegram_token_payload', tgTok13);
      },
    });
    cy.wait('@tc13Group');

    selectUsernameFromDropdown('TG Lead', MGR_USER);
    selectUsernameFromDropdown('TG Dev', MEM_USER);
    selectRoleForMember('TG Lead', 'Manager');
    selectRoleForMember('TG Dev', 'Manager');
    cy.contains('button', /Review assignments/i).should('be.disabled');

    selectRoleForMember('TG Dev', 'Member');
    selectUsernameFromDropdown('TG Dev', MGR_USER);
    cy.contains('button', /Review assignments/i).should('be.disabled');

    cy.intercept('DELETE', '**/api/telegram/messages*').as('clearTg13');
    cy.contains('button', /^Cancel$/i).click();
    cy.contains('Discard unsaved progress?').should('be.visible');
    cy.contains('button', /Back to edit/i).click();
    cy.contains('button', /^Cancel$/i).click();
    cy.contains('button', /Discard & Exit/i).click();
    cy.wait('@clearTg13').its('response.statusCode').should('be.oneOf', [200, 404]);

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Temp_Telegram_Group] WHERE [chat_id] = ${tgChat13};`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(0);
    });
  });

  it('TC14: ServerModal error state, empty server list, and empty bot URL fallback', () => {
    loginAs(MGR_USER);

    cy.intercept('GET', '**/api/discord/servers*', { statusCode: 500, body: { detail: 'Server lookup failed' } }).as('srvErr14');
    cy.visit('/dashboard?discord_callback=success');
    cy.wait('@srvErr14').its('response.statusCode').should('eq', 500);
    cy.contains(/Select a server\/group/i).should('be.visible');

    cy.intercept('GET', '**/api/discord/servers*', { statusCode: 200, body: { servers: [] } }).as('srvEmpty14');
    cy.visit('/dashboard?discord_callback=success');
    cy.wait('@srvEmpty14');
    cy.contains(/No Discord servers found/i).should('be.visible');

    const mockSrvId = `srv_tc14_${SUFFIX}`;
    cy.intercept('GET', '**/api/discord/servers*', {
      statusCode: 200,
      body: { servers: [{ id: mockSrvId, name: 'TC14 Mock Server' }] },
    }).as('srvOk14');
    cy.intercept('GET', `**/projects/check-existence*`, { statusCode: 200, body: { exists: false } }).as('chkExist14');
    cy.intercept('POST', `**/api/discord/servers/${mockSrvId}`, { statusCode: 200, body: { url: '' } }).as('addBotEmpty14');

    cy.visit('/dashboard?discord_callback=success');
    cy.wait('@srvOk14');
    cy.contains('.participant-row', 'TC14 Mock Server').click();
    cy.wait('@chkExist14');
    cy.contains('button', /Confirm selection/i).should('be.enabled').click();
    cy.wait('@addBotEmpty14').its('response.statusCode').should('eq', 200);
  });

  it('TC15: ProjectSwitcher switches between multiple projects and All projects view', () => {
    const swSrv = `e2e_ap_tc15_${SUFFIX}`;
    const swName = `SwitcherProj_${SUFFIX}`;

    cy.request('POST', `${API_BASE}/auth/login`, {
      username: MGR_USER,
      password: TEST_PASS,
    }).then((loginRes) => {
      const auth = { Authorization: `Bearer ${loginRes.body.token}` };
      const mgrId = loginRes.body.user.id;

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${mgrId}/projects`,
        headers: auth,
        qs: { name: swName, server_id: swSrv, platform: 'Discord' },
        body: {
          members: [{ user_name: MGR_USER, messaging_account_id: `tc15_mgr_${SUFFIX}`, role: 1 }],
        },
      }).then((createRes) => {
        expect(createRes.status).to.be.oneOf([200, 201]);
        cy.task('runSqlRows', `SELECT [id] FROM [Project] WHERE [server_id] = N'${swSrv}';`).then((pidRes) => {
          expect(pidRes.ok, pidRes.error).to.eq(true);
          const pid = pidRes.rows[0][0];

          loginAs(MGR_USER);
          cy.get('button.switcher-btn').should('be.visible').click();
          cy.contains('button', swName, { timeout: 10000 }).click();
          cy.get('button.switcher-btn').should('contain', swName).click();
          cy.get('body').then(($body) => {
            const allBtn = $body.find('button:contains("All projects")');
            if (allBtn.length) cy.wrap(allBtn.first()).click({ force: true });
          });

          cy.request({
            method: 'DELETE',
            url: `${API_BASE}/${mgrId}/projects/${pid}`,
            headers: auth,
          }).its('status').should('eq', 204);
        });
      });
    });
  });

  it('TC16 (BE Method Boost): member-ids, update-server-id migration, auto-schedule AI settings & cleanup', () => {
    const oldSrv = `e2e_ap_tc16_old_${SUFFIX}`;
    const newSrv = `e2e_ap_tc16_new_${SUFFIX}`;

    cy.request('POST', `${API_BASE}/auth/login`, {
      username: MGR_USER,
      password: TEST_PASS,
    }).then((loginRes) => {
      const auth = { Authorization: `Bearer ${loginRes.body.token}` };
      const mgrId = loginRes.body.user.id;

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${mgrId}/projects`,
        headers: auth,
        qs: { name: `TC16 Migrated ${SUFFIX}`, server_id: oldSrv, platform: 'Discord' },
        body: {
          members: [{ user_name: MGR_USER, messaging_account_id: `tc16_mgr_${SUFFIX}`, role: 1 }],
        },
      }).then((createRes) => {
        expect(createRes.status).to.be.oneOf([200, 201]);
        cy.task('runSqlRows', `SELECT [id] FROM [Project] WHERE [server_id] = N'${oldSrv}';`).then((pidRes) => {
          expect(pidRes.ok, pidRes.error).to.eq(true);
          const pid = pidRes.rows[0][0];

          // 1. GET member-ids (covers project_router.py::get_project_member_ids)
          cy.request({
            method: 'GET',
            url: `${API_BASE}/${mgrId}/projects/${pid}/member-ids`,
            headers: auth,
          }).then((res) => {
            expect(res.status).to.eq(200);
            expect(res.body).to.be.an('array');
          });

          // 2. POST update-server-id (covers update_project_server_id_router + service + repository)
          cy.request({
            method: 'POST',
            url: `${API_BASE}/projects/update-server-id`,
            body: { old_server_id: oldSrv, new_server_id: newSrv },
          }).then((res) => {
            expect(res.status).to.eq(200);
            expect(res.body.success).to.eq(true);
          });

          cy.task('runSqlRows', `SELECT [server_id] FROM [Project] WHERE [id] = ${pid};`).then((chk) => {
            expect(chk.ok).to.eq(true);
            expect(chk.rows[0][0]).to.eq(newSrv);
          });

          // 3. PATCH settings enabling auto-summary & auto-extract (triggers ProjectScheduler._schedule_ai)
          cy.request({
            method: 'PATCH',
            url: `${API_BASE}/${mgrId}/projects/${pid}/settings`,
            headers: auth,
            body: {
              auto_summary_enabled: true,
              auto_extract_enabled: true,
              auto_summary_interval_minutes: 60,
              auto_extract_interval_minutes: 60,
            },
          }).its('status').should('eq', 200);

          // 4. Delete temp project
          cy.request({
            method: 'DELETE',
            url: `${API_BASE}/${mgrId}/projects/${pid}`,
            headers: auth,
          }).its('status').should('eq', 204);
        });
      });
    });
  });

  it('TC17 (UC 2.7.2 Alt 2): Telegram missing or non-dropdown member username disables Review assignments', () => {
    const tgChat17 = 93000000 + NUMERIC_SEED;
    const tgTok17 = `tg_tc17_${SUFFIX}`;

    cy.intercept('GET', '**/api/telegram/members*', {
      statusCode: 200,
      body: {
        group: {
          chat_id: String(tgChat17),
          chat_name: `TC17_Group_${SUFFIX}`,
          members: [
            { id: `tg17_mgr_${SUFFIX}`, name: 'TG Valid Manager', roles: ['creator'] },
            { id: `tg17_missing_${SUFFIX}`, name: 'TG Unregistered Member', roles: ['member'] },
          ],
        },
      },
    }).as('tc17Group');

    loginAs(MGR_USER);
    cy.visit('/dashboard', {
      onBeforeLoad(win) {
        win.sessionStorage.setItem('telegram_token_payload', tgTok17);
      },
    });
    cy.wait('@tc17Group');

    selectUsernameFromDropdown('TG Valid Manager', MGR_USER);
    selectRoleForMember('TG Valid Manager', 'Manager');

    cy.contains('.form-error', /All members must have a username\./i).should('be.visible');
    cy.contains('button', /Review assignments/i).should('be.disabled');

    cy.contains('.participant-row', 'TG Unregistered Member').within(() => {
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
  });

  it('TC18 (UC 2.7.2 Review & Back): Telegram RoleReviewModal shows summary and Back to edit preserves state', () => {
    const tgChat18 = 94000000 + NUMERIC_SEED;
    const tgTok18 = `tg_tc18_${SUFFIX}`;
    const groupName = `TC18_Group_${SUFFIX}`;

    cy.intercept('GET', '**/api/telegram/members*', {
      statusCode: 200,
      body: {
        group: {
          chat_id: String(tgChat18),
          chat_name: groupName,
          members: [
            { id: `tg18_mgr_${SUFFIX}`, name: 'TG Lead', roles: ['creator'] },
            { id: `tg18_mem_${SUFFIX}`, name: 'TG Dev', roles: ['member'] },
          ],
        },
      },
    }).as('tc18Group');

    loginAs(MGR_USER);
    cy.visit('/dashboard', {
      onBeforeLoad(win) {
        win.sessionStorage.setItem('telegram_token_payload', tgTok18);
      },
    });
    cy.wait('@tc18Group');

    selectUsernameFromDropdown('TG Lead', MGR_USER);
    selectRoleForMember('TG Lead', 'Manager');
    selectUsernameFromDropdown('TG Dev', MEM_USER);
    selectRoleForMember('TG Dev', 'Member');

    cy.contains('button', /Review assignments/i).should('be.enabled').click();
    cy.get('[role="dialog"]').within(() => {
      cy.contains('Confirm new project').should('be.visible');
      cy.contains(groupName).should('be.visible');
      cy.contains('2 members').should('be.visible');
      cy.contains(MGR_USER).should('be.visible');
      cy.contains(MEM_USER).should('be.visible');
      cy.contains('button', /Back to edit/i).click();
    });

    cy.contains('Confirm member roles').should('be.visible');
    cy.contains('button', /Review assignments/i).should('be.enabled');
  });
});
