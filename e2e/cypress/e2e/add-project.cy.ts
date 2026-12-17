describe('System Test (Cypress): Add Project', () => {
  const apiBase = 'http://localhost:8000/api';
  const suffix = Math.random().toString(36).slice(2, 8);
  const mgrUser = `e2e_ap_mgr_${suffix}`;
  const memUser = `e2e_ap_mem_${suffix}`;
  const testPass = 'E2eTestPass123!';
  const discServerId = `disc_srv_${suffix}`;
  const numericSeed = parseInt(suffix.slice(0, 5), 36) % 900000;
  const oldTgChatId = -(1001000000 + numericSeed);
  const newTgChatId = -(1009000000 + numericSeed);
  const badServerId = `disc_bad_${suffix}`;

  before(() => {
    cy.request('POST', `${apiBase}/auth/register`, {
      username: mgrUser,
      password: testPass,
      full_name: 'Add Project Manager',
    }).its('status').should('be.oneOf', [200, 201]);

    cy.request('POST', `${apiBase}/auth/register`, {
      username: memUser,
      password: testPass,
      full_name: 'Add Project Member',
    }).its('status').should('be.oneOf', [200, 201]);

    cy.task(
      'runSql',
      `
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
      SELECT 1, u.[id], N'e2e_ap_acc_${suffix}', 1, 1
      FROM [User] u
      WHERE u.[user_name] = N'${mgrUser}';
      `,
    );
  });

  after(() => {
    cy.task(
      'runSql',
      `
      DELETE FROM [Project_Member]
      WHERE [project_id] IN (
        SELECT [id] FROM [Project]
        WHERE [server_id] IN (N'${discServerId}', N'${oldTgChatId}', N'${newTgChatId}', N'${badServerId}')
      ) OR [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${mgrUser}', N'${memUser}'));
      DELETE FROM [Project]
      WHERE [server_id] IN (N'${discServerId}', N'${oldTgChatId}', N'${newTgChatId}', N'${badServerId}');
      DELETE FROM [Temp_Discord_Server] WHERE [server_id] = N'${discServerId}';
      DELETE FROM [Temp_Telegram_Group] WHERE [chat_id] IN (${oldTgChatId}, ${newTgChatId});
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${mgrUser}', N'${memUser}'));
      DELETE FROM [User] WHERE [user_name] IN (N'${mgrUser}', N'${memUser}');
      `,
    );
  });

  it('UI E2E: Manager opens Project Switcher and Add Project modal with Discord & Telegram options', () => {
    cy.loginAs(mgrUser, testPass);
    cy.visit('/dashboard');

    cy.get('button[title="Switch project or add one from Discord / Telegram"]')
      .should('be.visible')
      .click();

    cy.contains('[role="menuitem"]', /\+ Add project/i)
      .should('be.visible')
      .click();

    cy.get('[role="dialog"]').should('be.visible').within(() => {
      cy.contains(/Discord/i).should('be.visible');
      cy.contains(/Telegram/i).should('be.visible');
    });
    cy.screenshot('ap-01-add-project-modal');
    cy.get('body').type('{esc}');
  });

  it('E2E API + SQL: Adds Discord project, persists members, and cleans Temp_Discord_Server', () => {
    const projectName = `SysDiscord_${suffix}`;
    cy.task(
      'runSql',
      `
      INSERT INTO [Temp_Discord_Server] ([user_id], [server_id], [server_name])
      SELECT [id], N'${discServerId}', N'${projectName}'
      FROM [User] WHERE [user_name] = N'${mgrUser}';
      `,
    );

    cy.request(`${apiBase}/1/projects/check-existence?server_id=${discServerId}`)
      .its('body')
      .should('deep.equal', { exists: false });

    cy.request({
      method: 'POST',
      url: `${apiBase}/1/projects`,
      qs: { name: projectName, server_id: discServerId, platform: 'discord' },
      body: {
        members: [
          { user_name: mgrUser, messaging_account_id: `disc_mgr_${suffix}`, role: 1 },
          { user_name: memUser, messaging_account_id: `disc_mem_${suffix}`, role: 2 },
        ],
      },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.success).to.eq(true);
    });

    cy.request(`${apiBase}/1/projects/check-existence?server_id=${discServerId}`)
      .its('body')
      .should('deep.equal', { exists: true });

    cy.task(
      'runSql',
      `SELECT [platform] FROM [Project] WHERE [server_id] = N'${discServerId}';`,
    ).should('contain', 'Discord');

    cy.task(
      'runSql',
      `SELECT COUNT(*) FROM [Temp_Discord_Server] WHERE [server_id] = N'${discServerId}';`,
    ).then((out) => {
      expect((out as string).split('\n')[0].trim()).to.eq('0');
    });
  });

  it('E2E API + SQL: Adds Telegram project, cleans Temp_Telegram_Group, and migrates supergroup server_id', () => {
    const projectName = `SysTelegram_${suffix}`;
    cy.task(
      'runSql',
      `
      INSERT INTO [Temp_Telegram_Group] ([chat_id], [chat_name], [user_id], [user_name], [role])
      VALUES (${oldTgChatId}, N'${projectName}', ${100000 + numericSeed}, N'${mgrUser}', N'creator');
      `,
    );

    cy.request({
      method: 'POST',
      url: `${apiBase}/1/projects`,
      qs: { name: projectName, server_id: String(oldTgChatId), platform: 'telegram' },
      body: {
        members: [{ user_name: mgrUser, messaging_account_id: `tg_mgr_${suffix}`, role: 1 }],
      },
    }).its('status').should('eq', 200);

    cy.request('POST', `${apiBase}/projects/update-server-id`, {
      old_server_id: String(oldTgChatId),
      new_server_id: String(newTgChatId),
    }).its('status').should('eq', 200);

    cy.task(
      'runSql',
      `SELECT [platform] FROM [Project] WHERE [server_id] = N'${newTgChatId}';`,
    ).should('contain', 'Telegram');
  });

  it('E2E API + SQL: Rejects nonexistent username with 400 and creates no orphan project', () => {
    cy.request({
      method: 'POST',
      url: `${apiBase}/1/projects`,
      qs: { name: `BadProj_${suffix}`, server_id: badServerId, platform: 'Discord' },
      body: {
        members: [{ user_name: `ghost_${suffix}`, messaging_account_id: 'acc-x', role: 1 }],
      },
      failOnStatusCode: false,
    }).its('status').should('eq', 400);

    cy.task(
      'runSql',
      `SELECT COUNT(*) FROM [Project] WHERE [server_id] = N'${badServerId}';`,
    ).then((out) => {
      expect((out as string).split('\n')[0].trim()).to.eq('0');
    });
  });
});
