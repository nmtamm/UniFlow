const {
  createManualTaskContext,
  seedManualTaskProject,
  cleanupManualTaskProject,
  loginAs,
  getLoggedInSession,
} = require('../support/manualTaskHelpers');

const ctx = createManualTaskContext('apikey');

describe('System Test (Cypress): UC 2.8 Add API Key (7 TCs)', () => {
  before(() => {
    seedManualTaskProject(ctx);
  });

  beforeEach(() => {
    cy.task(
      'runSql',
      `
      DELETE FROM [Project_Api_Key] WHERE [project_id] = ${ctx.projectId};
      UPDATE [Project] SET [ai_limits_unlocked] = 0 WHERE [id] = ${ctx.projectId};
      `,
    ).should('deep.include', { ok: true });
    loginAs(ctx.MANAGER, '/project-settings');
    cy.get('#project-name').should('have.value', ctx.MT_PROJECT_NAME);
  });

  after(() => {
    cy.task(
      'runSql',
      `DELETE FROM [Project_Api_Key] WHERE [project_id] = ${ctx.projectId};`,
    ).should('deep.include', { ok: true });
    cleanupManualTaskProject(ctx);
  });

  it('TC1 (Basic Flow): adds a valid key (normalized from .env format), masks hint, and removes it', () => {
    const key = 'AQ.synthetic-project-settings-test-1234';
    const keysUrl = `**/projects/${ctx.projectId}/ai-keys`;

    cy.intercept('POST', '**/ai-keys/validate*', (req) => {
      const valid = req.body.api_key === key;
      req.reply({
        body: {
          valid,
          detail: valid ? 'Google accepted this key.' : 'Google did not accept this key.',
        },
      });
    }).as('validateKey');
    cy.intercept('POST', keysUrl, {
      statusCode: 201,
      body: { limits_unlocked: true, keys: [{ id: 1, key_hint: 'AQ.s…1234' }] },
    }).as('addKey');
    cy.intercept('DELETE', `${keysUrl}/*`, { statusCode: 204 }).as('removeKey');
    cy.intercept('GET', keysUrl, {
      body: { limits_unlocked: false, keys: [] },
    });

    cy.get('#project-api-key').clear().type(`GEMINI_API_KEY="${key}"`);
    cy.contains('button', 'Add key').click();
    cy.wait('@validateKey');
    cy.wait('@addKey');

    cy.get('.api-key-hint').should('have.text', 'AQ.s…1234');
    cy.get('#project-api-key').should('have.value', '');
    cy.contains('.api-key-source', /Using your project/i).scrollIntoView().should('be.visible');

    cy.get('.api-key-remove').click();
    cy.wait('@removeKey');
    cy.contains('.api-key-source', /Using UniFlow.*shared keys/i).scrollIntoView().should('be.visible');
    cy.get('.api-key-item').should('not.exist');
  });

  it('TC2 (Alt 1): rejects empty and short (< 20 chars) API keys locally', () => {
    cy.contains('button', 'Add key').click();
    cy.get('#project-api-key-error')
      .should('be.visible')
      .and('contain.text', 'Paste the key from Google AI Studio.');

    cy.get('#project-api-key').type('short');
    cy.contains('button', 'Add key').click();
    cy.get('#project-api-key-error')
      .should('be.visible')
      .and('contain.text', 'part of the key is missing');
    cy.get('.api-key-item').should('not.exist');
  });

  it('TC3 (Alt 2): shows non-blocking hint when key does not start with AIza or AQ.', () => {
    cy.get('#project-api-key').clear().type('zzzz-not-google-format-123456');
    cy.contains(
      '.setting-hint',
      'This does not look like a Google AI Studio key (those start with AIza or AQ.)',
    ).should('be.visible');
  });

  it('TC4 (Alt 3): live provider validation rejects fake AIza key without stubbing', () => {
    const fakeGoogleKey = 'AIzaSyDummyInvalidKeyForCypressCheck123';
    cy.intercept('POST', '**/api/ai-keys/validate*').as('liveValidate');

    cy.get('#project-api-key').clear().type(fakeGoogleKey);
    cy.contains('button', 'Add key').click();
    cy.wait('@liveValidate').then(({ response }) => {
      expect([200, 502, 503]).to.include(response.statusCode);
      if (response.statusCode === 200) {
        expect(response.body.valid).to.eq(false);
      }
    });

    cy.get('[role="alert"]').should('be.visible');
    cy.get('.api-key-item').should('not.exist');

    getLoggedInSession().then((session) => {
      const mgrId = session.member.id;
      cy.request({
        method: 'POST',
        url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/ai-keys`,
        headers: { Authorization: `Bearer ${session.token}` },
        body: { api_key: fakeGoogleKey },
        failOnStatusCode: false,
      })
        .its('status')
        .should('be.oneOf', [400, 422, 502, 503]);
    });
  });

  it('TC5 (Validation & Cap): blocks whitespace/invalid chars and disables input at 10-key cap', () => {
    cy.get('#project-api-key').clear().type('AIzaSy12345 678901234567890');
    cy.contains('button', 'Add key').click();
    cy.get('#project-api-key-error')
      .should('be.visible')
      .and('contain.text', 'no spaces');

    cy.get('#project-api-key').clear().type('AIzaSy12345@678901234567890');
    cy.contains('button', 'Add key').click();
    cy.get('#project-api-key-error')
      .should('be.visible')
      .and('contain.text', 'only letters, digits, dots, hyphens and underscores');

    const tenKeys = Array.from({ length: 10 }, (_, idx) => ({
      id: idx + 1,
      key_hint: `AIza…${String(idx).padStart(2, '0')}99`,
    }));
    cy.intercept('GET', `**/projects/${ctx.projectId}/ai-keys`, {
      statusCode: 200,
      body: { limits_unlocked: true, keys: tenKeys },
    }).as('fullKeys');

    cy.reload();
    cy.wait('@fullKeys');
    cy.get('#project-api-key').should('be.disabled');
    cy.contains('.setting-hint', 'at most 10 keys').should('be.visible');
  });

  it('TC6 (API RBAC & Persistence Lifecycle): enforces manager/user guards and lists/deletes seeded key', () => {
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
          method: 'GET',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/ai-keys`,
          headers: mgrAuth,
        })
          .its('status')
          .should('eq', 200);

        cy.request({
          method: 'POST',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/ai-keys`,
          headers: mgrAuth,
          body: { api_key: 'short' },
          failOnStatusCode: false,
        })
          .its('status')
          .should('be.oneOf', [400, 422]);

        cy.request({
          method: 'POST',
          url: `${ctx.API_BASE}/${mgrId + 1000}/projects/${ctx.projectId}/ai-keys`,
          headers: mgrAuth,
          body: { api_key: 'AIzaSyDummyInvalidKeyForCypressCheck123' },
          failOnStatusCode: false,
        })
          .its('status')
          .should('eq', 403);

        cy.request({
          method: 'POST',
          url: `${ctx.API_BASE}/${memId}/projects/${ctx.projectId}/ai-keys`,
          headers: memAuth,
          body: { api_key: 'AIzaSyDummyInvalidKeyForCypressCheck123' },
          failOnStatusCode: false,
        })
          .its('status')
          .should('be.oneOf', [400, 403, 422]);

        cy.request({
          method: 'DELETE',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/ai-keys/999999`,
          headers: mgrAuth,
          failOnStatusCode: false,
        })
          .its('status')
          .should('be.oneOf', [400, 404]);

        cy.task(
          'runSql',
          `INSERT INTO [Project_Api_Key] ([project_id], [key_ciphertext], [key_fingerprint], [key_hint]) VALUES (${ctx.projectId}, 0x01020304, HASHBYTES('SHA2_256', 'e2e_ak_${ctx.tag}'), N'AIza…99');`,
        ).should('deep.include', { ok: true });

        cy.request({
          method: 'GET',
          url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/ai-keys`,
          headers: mgrAuth,
        }).then((res) => {
          expect(res.status).to.eq(200);
          expect(res.body.keys).to.have.length(1);
          const kid = res.body.keys[0].id;
          cy.request({
            method: 'DELETE',
            url: `${ctx.API_BASE}/${mgrId}/projects/${ctx.projectId}/ai-keys/${kid}`,
            headers: mgrAuth,
          })
            .its('status')
            .should('eq', 204);
        });
      });
    });
  });

  it('TC7 (BVA): API key length boundaries (19 & 501 chars rejected 422; 20 & 500 chars pass format validation)', () => {
    getLoggedInSession().then((mgrSession) => {
      const mgrId = mgrSession.member.id;
      const mgrAuth = { Authorization: `Bearer ${mgrSession.token}` };
      const validateUrl = `${ctx.API_BASE}/ai-keys/validate`;

      cy.request({
        method: 'POST',
        url: validateUrl,
        qs: { user_id: mgrId },
        headers: mgrAuth,
        body: { api_key: `AIza${'a'.repeat(15)}` }, // 19 chars
        failOnStatusCode: false,
      }).then((res) => {
        expect(res.status).to.eq(422);
        expect(res.body.code).to.eq('api_key_malformed');
      });

      cy.request({
        method: 'POST',
        url: validateUrl,
        qs: { user_id: mgrId },
        headers: mgrAuth,
        body: { api_key: `AIza${'a'.repeat(497)}` }, // 501 chars
        failOnStatusCode: false,
      }).then((res) => {
        expect(res.status).to.eq(422);
        expect(res.body.code).to.eq('api_key_malformed');
      });

      cy.request({
        method: 'POST',
        url: validateUrl,
        qs: { user_id: mgrId },
        headers: mgrAuth,
        body: { api_key: `AIza${'a'.repeat(16)}` }, // 20 chars
        failOnStatusCode: false,
      }).its('status').should('be.oneOf', [200, 502, 503]);

      cy.request({
        method: 'POST',
        url: validateUrl,
        qs: { user_id: mgrId },
        headers: mgrAuth,
        body: { api_key: `AIza${'a'.repeat(496)}` }, // 500 chars
        failOnStatusCode: false,
      }).its('status').should('be.oneOf', [200, 502, 503]);
    });
  });
});
