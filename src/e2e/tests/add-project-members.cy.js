const {
  createManualTaskContext,
  seedManualTaskProject,
  cleanupManualTaskProject,
  loginAs,
  getLoggedInSession,
} = require('../support/manualTaskHelpers');

const ctx = createManualTaskContext('addmem');

describe('System Test (Cypress): UC 2.10 Add Project Members (7 TCs)', () => {
  before(() => {
    seedManualTaskProject(ctx);
  });

  after(() => {
    cleanupManualTaskProject(ctx);
  });

  beforeEach(() => {
    loginAs(ctx.MANAGER, '/project-settings');
    cy.get('#project-name').should('have.value', ctx.MT_PROJECT_NAME);
  });

  it('TC1 (Basic Flow UI): reviews an invitation, retries a 409 conflict, and shows pending member', () => {
    const project = `**/projects/${ctx.projectId}`;
    const member = {
      user_id: 9001,
      username: 'test_invitee',
      fullname: 'Test Invitee',
      messaging_account_id: 'test_discord',
      role: 'member',
    };

    cy.intercept('GET', `${project}/platform-members`, {
      body: [{ id: member.messaging_account_id, name: 'Team guest', roles: ['Member'] }],
    });
    cy.intercept('POST', '**/users/autocomplete*', { body: [member.username] });
    cy.intercept('POST', `${project}/members`, { statusCode: 201, body: [member] }).as('invite');
    cy.intercept(
      { method: 'POST', url: `${project}/members`, times: 1 },
      { statusCode: 409, body: { detail: 'Invitation conflict' } },
    ).as('conflict');

    cy.contains('button', 'Invite member').click();
    cy.get('[aria-label="Add Team guest"]').check().uncheck().check();
    cy.contains('button', 'Review assignments').should('be.disabled');
    cy.get('input[placeholder="Enter username"]').type(member.username);
    cy.contains('button.username-dropdown-item', member.username).click();
    cy.contains('button', 'Review assignments').click();
    cy.contains('button', 'Send invitations').click();
    cy.wait('@conflict');
    cy.contains('Invitation conflict').should('be.visible');

    cy.intercept('GET', `${project}/invitations`, { body: [member] });
    cy.contains('button', 'Send invitations').click();
    cy.wait('@invite')
      .its('request.body.members')
      .should('deep.equal', [
        { username: member.username, messaging_account_id: member.messaging_account_id },
      ]);
    cy.get('[aria-label="Pending invitations"]').should('contain', member.username);
  });

  it('TC2 (Alt 1 — No new members): notifies when no new members exist in Discord server or Telegram group', () => {
    cy.intercept('GET', `**/projects/${ctx.projectId}/platform-members`, { body: [] }).as('emptyDiscord');
    cy.contains('button', 'Invite member').click();
    cy.wait('@emptyDiscord');
    cy.contains('[role="dialog"]', 'No new members were found in this Discord server.').should(
      'be.visible',
    );
    cy.get('body').type('{esc}');

    cy.task(
      'runSql',
      `UPDATE [Project] SET [platform] = N'Telegram' WHERE [id] = ${ctx.projectId};`,
    ).should('deep.include', { ok: true });

    cy.reload();
    cy.intercept('GET', `**/projects/${ctx.projectId}/platform-members`, { body: [] }).as('emptyTelegram');
    cy.contains('button', 'Invite member').click();
    cy.wait('@emptyTelegram');
    cy.contains('[role="dialog"]', 'No new members were found in this Telegram group.').should(
      'be.visible',
    );
    cy.get('body').type('{esc}');

    cy.task(
      'runSql',
      `UPDATE [Project] SET [platform] = N'Discord' WHERE [id] = ${ctx.projectId};`,
    ).should('deep.include', { ok: true });
  });

  it('TC3 (Alt 2 — Member does not exist): blocks unregistered username in UI and rejects in API', () => {
    const project = `**/projects/${ctx.projectId}`;
    cy.intercept('GET', `${project}/platform-members`, {
      body: [{ id: 'ghost_acc_1', name: 'Ghost Guest', roles: ['Member'] }],
    });
    cy.intercept('POST', '**/users/autocomplete*', { body: [] });

    cy.contains('button', 'Invite member').click();
    cy.get('[aria-label="Add Ghost Guest"]').check();
    cy.get('input[placeholder="Enter username"]').type(`nonexistent_${ctx.tag}`);
    cy.contains('.form-error', /select a username from the dropdown/i).should('be.visible');
    cy.contains('button', 'Review assignments').should('be.disabled');
    cy.get('body').type('{esc}');

    getLoggedInSession().then((mgrSession) => {
      cy.request({
        method: 'POST',
        url: `${ctx.API_BASE}/${mgrSession.member.id}/projects/${ctx.projectId}/members`,
        headers: { Authorization: `Bearer ${mgrSession.token}` },
        body: {
          members: [{ username: `ghost_user_${ctx.tag}`, messaging_account_id: `gh_${ctx.tag}` }],
        },
        failOnStatusCode: false,
      })
        .its('status')
        .should('be.oneOf', [400, 404]);
    });
  });

  it('TC4 (Platform Lookup Failure): displays alert when platform-members returns 500', () => {
    cy.intercept('GET', `**/projects/${ctx.projectId}/platform-members`, {
      statusCode: 500,
      body: { detail: 'Platform lookup unavailable' },
    }).as('platErr');

    cy.contains('button', 'Invite member').click();
    cy.wait('@platErr').its('response.statusCode').should('eq', 500);
    cy.contains('[role="alert"]', /Platform lookup unavailable|Could not retrieve members/i).should(
      'be.visible',
    );
  });

  it('TC5 (Real DB Lifecycle): invites two users, lists pending, accepts one, and declines the other', () => {
    const accUser = `e2e_am_acc_${ctx.tag}`;
    const decUser = `e2e_am_dec_${ctx.tag}`;

    getLoggedInSession().then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };

      for (const u of [accUser, decUser]) {
        cy.request('POST', `${ctx.API_BASE}/auth/register`, {
          username: u,
          password: ctx.TEST_PASS,
          full_name: 'Invite Lifecycle Probe',
        })
          .its('status')
          .should('eq', 201);
      }

      cy.request('POST', `${ctx.API_BASE}/auth/login`, {
        username: accUser,
        password: ctx.TEST_PASS,
      }).then((accLogin) => {
        const accId = accLogin.body.user.id;
        const accAuth = { Authorization: `Bearer ${accLogin.body.token}` };

        cy.request('POST', `${ctx.API_BASE}/auth/login`, {
          username: decUser,
          password: ctx.TEST_PASS,
        }).then((decLogin) => {
          const decId = decLogin.body.user.id;
          const decAuth = { Authorization: `Bearer ${decLogin.body.token}` };

          cy.request({
            method: 'POST',
            url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/members`,
            headers: mgrAuth,
            body: {
              members: [
                { username: accUser, messaging_account_id: `acc_msg_${ctx.tag}` },
                { username: decUser, messaging_account_id: `dec_msg_${ctx.tag}` },
              ],
            },
          })
            .its('status')
            .should('eq', 201);

          cy.request({
            method: 'GET',
            url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/invitations`,
            headers: mgrAuth,
          }).then((invRes) => {
            expect(invRes.status).to.eq(200);
            const names = invRes.body.map((m) => m.username);
            expect(names).to.include(accUser).and.include(decUser);
          });

          cy.request({
            method: 'POST',
            url: `${ctx.API_BASE}/${accId}/projects/${ctx.projectId}/invitations/respond`,
            headers: accAuth,
            body: { decision: 'accept' },
          })
            .its('status')
            .should('eq', 200);

          cy.request({
            method: 'POST',
            url: `${ctx.API_BASE}/${decId}/projects/${ctx.projectId}/invitations/respond`,
            headers: decAuth,
            body: { decision: 'decline' },
          })
            .its('status')
            .should('eq', 200);

          cy.task(
            'runSqlRows',
            `SELECT [user_id], [pending_accept] FROM [Project_Member] WHERE [project_id] = ${ctx.projectId} AND [user_id] IN (${accId}, ${decId});`,
          ).then((res) => {
            expect(res.ok).to.eq(true);
            expect(res.rows).to.have.length(1);
            expect(res.rows[0][0]).to.eq(accId);
            expect(Number(res.rows[0][1])).to.eq(0);
          });

          cy.task(
            'runSql',
            `
            DELETE FROM [Notification_User] WHERE [user_id] IN (${accId}, ${decId});
            DELETE FROM [Project_Member] WHERE [user_id] IN (${accId}, ${decId});
            DELETE FROM [User] WHERE [id] IN (${accId}, ${decId});
            `,
          ).should('deep.include', { ok: true });
        });
      });
    });
  });

  it('TC6 (API RBAC & Validation Guards): blocks non-managers, duplicates, and invalid invitations', () => {
    getLoggedInSession().then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };

      cy.request('POST', `${ctx.API_BASE}/auth/login`, {
        username: ctx.MEMBER,
        password: ctx.TEST_PASS,
      }).then((memLogin) => {
        const memId = memLogin.body.user.id;
        const memAuth = { Authorization: `Bearer ${memLogin.body.token}` };

        cy.request({
          method: 'POST',
          url: `${ctx.API_BASE}/${mgrId + 999}/projects/${ctx.projectId}/members`,
          headers: mgrAuth,
          body: { members: [] },
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 403);

        cy.request({
          method: 'POST',
          url: `${ctx.API_BASE}/${memId}/projects/${ctx.projectId}/members`,
          headers: memAuth,
          body: { members: [{ username: 'any_user', messaging_account_id: 'any_id' }] },
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 403);

        cy.request({
          method: 'POST',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/members`,
          headers: mgrAuth,
          body: {},
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 422);

        cy.request({
          method: 'POST',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/members`,
          headers: mgrAuth,
          body: { members: [{ username: ctx.MANAGER, messaging_account_id: `dup_${ctx.tag}` }] },
          failOnStatusCode: false,
        })
          .its('status')
          .should('be.oneOf', [400, 409]);

        cy.request({
          method: 'POST',
          url: `${ctx.API_BASE}/${mgrId}/projects/999999/invitations/respond`,
          headers: mgrAuth,
          body: { decision: 'accept' },
          failOnStatusCode: false,
        })
          .its('status')
          .should('be.oneOf', [400, 404]);
      });
    });
  });

  it('TC7 (BVA): members list (0), username/messaging_account_id (0 & 101 rejected 422; 1 & 100-char messaging_account_id accepted 201)', () => {
    getLoggedInSession().then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };
      const membersUrl = `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/members`;

      const invalidPayloads = [
        { members: [] },
        { members: [{ username: '   ', messaging_account_id: 'valid_1' }] },
        { members: [{ username: 'u'.repeat(101), messaging_account_id: 'valid_1' }] },
        { members: [{ username: 'valid_user', messaging_account_id: '   ' }] },
        { members: [{ username: 'valid_user', messaging_account_id: 'm'.repeat(101) }] },
      ];
      invalidPayloads.forEach((body) => {
        cy.request({
          method: 'POST',
          url: membersUrl,
          headers: mgrAuth,
          body,
          failOnStatusCode: false,
        }).its('status').should('eq', 422);
      });

      const uMin = `bva_min_${ctx.tag}`;
      const uMax = `bva_max_${ctx.tag}`;
      cy.task(
        'runSqlRows',
        `
        SET NOCOUNT ON;
        DELETE FROM [Notification_User] WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${uMin}', N'${uMax}'));
        DELETE FROM [Project_Member] WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${uMin}', N'${uMax}'));
        DELETE FROM [User] WHERE [user_name] IN (N'${uMin}', N'${uMax}');
        INSERT INTO [User] ([user_name], [password], [fullname]) VALUES
          (N'${uMin}', N'DummyPlainPass12345!', N'BVA Min Member'),
          (N'${uMax}', N'DummyPlainPass12345!', N'BVA Max Member');
        SELECT [id] FROM [User] WHERE [user_name] IN (N'${uMin}', N'${uMax}') ORDER BY [id];
        `,
      ).then((rowsRes) => {
        expect(rowsRes.ok, rowsRes.error).to.eq(true);
        const ids = rowsRes.rows.map((r) => Number(r[0]));

        cy.request({
          method: 'POST',
          url: membersUrl,
          headers: mgrAuth,
          body: { members: [{ username: uMin, messaging_account_id: 'x' }] },
        }).its('status').should('eq', 201);

        cy.request({
          method: 'POST',
          url: membersUrl,
          headers: mgrAuth,
          body: { members: [{ username: uMax, messaging_account_id: 'm'.repeat(100) }] },
        }).its('status').should('eq', 201);

        cy.task(
          'runSql',
          `
          DELETE FROM [Notification_User] WHERE [user_id] IN (${ids.join(', ')});
          DELETE FROM [Project_Member] WHERE [user_id] IN (${ids.join(', ')});
          DELETE FROM [User] WHERE [id] IN (${ids.join(', ')});
          `,
        ).should('deep.include', { ok: true });
      });
    });
  });
});
