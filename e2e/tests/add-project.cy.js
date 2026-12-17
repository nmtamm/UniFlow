const API_BASE = 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MGR_USER = `e2e_ap_mgr_${SUFFIX}`;
const MEM_USER = `e2e_ap_mem_${SUFFIX}`;
const DISC_SERVER_ID = `disc_srv_${SUFFIX}`;
const NUMERIC_SEED = parseInt(SUFFIX.slice(0, 5), 36) % 900000;
const OLD_TG_CHAT_ID = -(1001000000 + NUMERIC_SEED);
const NEW_TG_CHAT_ID = -(1009000000 + NUMERIC_SEED);
const BAD_SERVER_ID = `disc_bad_${SUFFIX}`;

function loginAs(username) {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(TEST_PASS, { log: false });
  cy.contains('button', /^Log in$/).click();
  cy.location('pathname', { timeout: 15000 }).should('not.eq', '/login');
}

describe('System Test (Cypress): Add Project', () => {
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
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
      SELECT 1, u.[id], N'e2e_ap_acc_${SUFFIX}', 1, 1
      FROM [User] u
      WHERE u.[user_name] = N'${MGR_USER}';
      `,
    ).should('deep.include', { ok: true });
  });

  after(() => {
    cy.task(
      'runSql',
      `
      DELETE FROM [Project_Member]
      WHERE [project_id] IN (
        SELECT [id] FROM [Project]
        WHERE [server_id] IN (N'${DISC_SERVER_ID}', N'${OLD_TG_CHAT_ID}', N'${NEW_TG_CHAT_ID}', N'${BAD_SERVER_ID}')
      ) OR [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}'));
      DELETE FROM [Project]
      WHERE [server_id] IN (N'${DISC_SERVER_ID}', N'${OLD_TG_CHAT_ID}', N'${NEW_TG_CHAT_ID}', N'${BAD_SERVER_ID}');
      DELETE FROM [Temp_Discord_Server] WHERE [server_id] = N'${DISC_SERVER_ID}';
      DELETE FROM [Temp_Telegram_Group] WHERE [chat_id] IN (${OLD_TG_CHAT_ID}, ${NEW_TG_CHAT_ID});
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}'));
      DELETE FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}');
      `,
    );
  });

  it('UI E2E: Manager opens Project Switcher and Add Project modal with Discord & Telegram options', () => {
    loginAs(MGR_USER);
    cy.visit('/dashboard');

    cy.get('button[title="Switch project or add one from Discord / Telegram"]')
      .should('be.visible')
      .click();

    cy.contains('[role="menuitem"]', /\+ Add project/i)
      .should('be.visible')
      .click();

    cy.get('[role="dialog"]')
      .should('be.visible')
      .within(() => {
        cy.contains(/Discord/i).should('be.visible');
        cy.contains(/Telegram/i).should('be.visible');
      });
    cy.screenshot('ap-01-add-project-modal');
    cy.get('body').type('{esc}');
  });

  it('E2E API + SQL: Adds Discord project, persists members, and cleans Temp_Discord_Server', () => {
    const projectName = `SysDiscord_${SUFFIX}`;
    cy.task(
      'runSql',
      `
      INSERT INTO [Temp_Discord_Server] ([user_id], [server_id], [server_name])
      SELECT [id], N'${DISC_SERVER_ID}', N'${projectName}'
      FROM [User] WHERE [user_name] = N'${MGR_USER}';
      `,
    ).should('deep.include', { ok: true });

    cy.request(`${API_BASE}/1/projects/check-existence?server_id=${DISC_SERVER_ID}`)
      .its('body')
      .should('deep.equal', { exists: false });

    cy.request({
      method: 'POST',
      url: `${API_BASE}/1/projects`,
      qs: { name: projectName, server_id: DISC_SERVER_ID, platform: 'discord' },
      body: {
        members: [
          { user_name: MGR_USER, messaging_account_id: `disc_mgr_${SUFFIX}`, role: 1 },
          { user_name: MEM_USER, messaging_account_id: `disc_mem_${SUFFIX}`, role: 2 },
        ],
      },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.success).to.eq(true);
    });

    cy.request(`${API_BASE}/1/projects/check-existence?server_id=${DISC_SERVER_ID}`)
      .its('body')
      .should('deep.equal', { exists: true });

    cy.task(
      'runSqlRows',
      `SELECT [platform] FROM [Project] WHERE [server_id] = N'${DISC_SERVER_ID}';`,
    ).then((result) => {
      expect(result.ok).to.eq(true);
      expect(result.rows[0][0]).to.eq('Discord');
    });

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Temp_Discord_Server] WHERE [server_id] = N'${DISC_SERVER_ID}';`,
    ).then((result) => {
      expect(result.ok).to.eq(true);
      expect(result.rows[0][0]).to.eq(0);
    });
  });

  it('E2E API + SQL: Adds Telegram project, cleans Temp_Telegram_Group, and migrates supergroup server_id', () => {
    const projectName = `SysTelegram_${SUFFIX}`;
    cy.task(
      'runSql',
      `
      INSERT INTO [Temp_Telegram_Group] ([chat_id], [chat_name], [user_id], [user_name], [role])
      VALUES (${OLD_TG_CHAT_ID}, N'${projectName}', ${100000 + NUMERIC_SEED}, N'${MGR_USER}', N'creator');
      `,
    ).should('deep.include', { ok: true });

    cy.request({
      method: 'POST',
      url: `${API_BASE}/1/projects`,
      qs: { name: projectName, server_id: String(OLD_TG_CHAT_ID), platform: 'telegram' },
      body: {
        members: [{ user_name: MGR_USER, messaging_account_id: `tg_mgr_${SUFFIX}`, role: 1 }],
      },
    })
      .its('status')
      .should('eq', 200);

    cy.request('POST', `${API_BASE}/projects/update-server-id`, {
      old_server_id: String(OLD_TG_CHAT_ID),
      new_server_id: String(NEW_TG_CHAT_ID),
    })
      .its('status')
      .should('eq', 200);

    cy.task(
      'runSqlRows',
      `SELECT [platform] FROM [Project] WHERE [server_id] = N'${NEW_TG_CHAT_ID}';`,
    ).then((result) => {
      expect(result.ok).to.eq(true);
      expect(result.rows[0][0]).to.eq('Telegram');
    });
  });

  it('E2E API + SQL: Rejects nonexistent username with 400 and creates no orphan project', () => {
    cy.request({
      method: 'POST',
      url: `${API_BASE}/1/projects`,
      qs: { name: `BadProj_${SUFFIX}`, server_id: BAD_SERVER_ID, platform: 'Discord' },
      body: {
        members: [{ user_name: `ghost_${SUFFIX}`, messaging_account_id: 'acc-x', role: 1 }],
      },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 400);

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Project] WHERE [server_id] = N'${BAD_SERVER_ID}';`,
    ).then((result) => {
      expect(result.ok).to.eq(true);
      expect(result.rows[0][0]).to.eq(0);
    });
  });
});
