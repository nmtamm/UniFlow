const API_BASE = Cypress.expose('apiBaseUrl') || 'http://localhost:8000/api';
const TEST_PASS = 'E2eTestPass123!';
const SUFFIX = Math.random().toString(36).slice(2, 8);

const MGR_USER = `nfr_mgr_${SUFFIX}`;
const MEM_USER = `nfr_mem_${SUFFIX}`;
const OUTSIDER_USER = `nfr_out_${SUFFIX}`;
const NFR_SERVER_ID = `e2e_nfr_srv_${SUFFIX}`;
const NFR_PROJECT_NAME = `Cypress NFR Project ${SUFFIX}`;
const DISC_ERR_SERVER_ID = `nfr_err_srv_${SUFFIX}`;
const DISC_KEY_SERVER_ID = `nfr_key_srv_${SUFFIX}`;
const XSS_CYCLE_NAME = `NFR XSS Cycle ${SUFFIX}`;

function loginAs(username) {
  cy.visit('/login');
  cy.get('#login-username').clear().type(username);
  cy.get('#login-password').clear().type(TEST_PASS, { log: false });
  cy.contains('button', /^Log in$/).click();
  cy.location('pathname', { timeout: 15000 }).should('not.eq', '/login');
}

describe('Non-Functional Tests: Add Project, Performance Review & In-Chat Commands', () => {
  let projectId = 0;
  let mgrToken = '';
  let mgrId = 0;
  let memToken = '';
  let memId = 0;
  let outToken = '';
  let outId = 0;
  let xssCycleId = 0;

  before(() => {
    for (const [u, fn] of [
      [MGR_USER, 'NFR Manager'],
      [MEM_USER, 'NFR Member'],
      [OUTSIDER_USER, 'NFR Outsider'],
    ]) {
      cy.request('POST', `${API_BASE}/auth/register`, {
        username: u,
        password: TEST_PASS,
        full_name: fn,
      })
        .its('status')
        .should('be.oneOf', [200, 201]);
    }

    cy.task(
      'runSql',
      `
      INSERT INTO [Project] ([name], [server_id], [platform])
      VALUES (N'${NFR_PROJECT_NAME}', N'${NFR_SERVER_ID}', N'Discord');
      `,
    ).should('deep.include', { ok: true });

    cy.task(
      'runSqlRows',
      `SELECT [id] FROM [Project] WHERE [server_id] = N'${NFR_SERVER_ID}';`,
    ).then((res) => {
      expect(res.ok, res.error).to.eq(true);
      projectId = res.rows[0][0];
      cy.task(
        'runSql',
        `
        INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
        SELECT ${projectId}, u.[id], N'nfr_mgr_acc_${SUFFIX}', 1, 1, 0 FROM [User] u WHERE u.[user_name] = N'${MGR_USER}';
        INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind], [pending_accept])
        SELECT ${projectId}, u.[id], N'nfr_mem_acc_${SUFFIX}', 2, 1, 0 FROM [User] u WHERE u.[user_name] = N'${MEM_USER}';
        `,
      ).should('deep.include', { ok: true });
    });

    cy.request('POST', `${API_BASE}/auth/login`, { username: MGR_USER, password: TEST_PASS }).then(
      (res) => {
        mgrToken = res.body.token;
        mgrId = res.body.user.id;
      },
    );
    cy.request('POST', `${API_BASE}/auth/login`, { username: MEM_USER, password: TEST_PASS }).then(
      (res) => {
        memToken = res.body.token;
        memId = res.body.user.id;
      },
    );
    cy.request('POST', `${API_BASE}/auth/login`, {
      username: OUTSIDER_USER,
      password: TEST_PASS,
    }).then((res) => {
      outToken = res.body.token;
      outId = res.body.user.id;
    });
  });

  after(() => {
    const delCycle = xssCycleId
      ? `DELETE FROM [Performance_Cycle] WHERE [id] = ${xssCycleId};`
      : '';
    const projectCleanup = projectId
      ? `
      DELETE FROM [Performance_Cycle] WHERE [project_id] = ${projectId};
      DELETE FROM [Notification_User]
      WHERE [notification_id] IN (SELECT [id] FROM [Notification] WHERE [project_id] = ${projectId});
      DELETE FROM [Notification] WHERE [project_id] = ${projectId};
      DELETE FROM [Project_Member] WHERE [project_id] = ${projectId};
      DELETE FROM [Project] WHERE [id] = ${projectId} AND [server_id] = N'${NFR_SERVER_ID}';
      `
      : '';
    cy.task(
      'runSql',
      `
      ${delCycle}
      DELETE FROM [Performance_Cycle] WHERE [name] = N'${XSS_CYCLE_NAME}';
      DELETE FROM [Temp_Discord_Server]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}', N'${OUTSIDER_USER}'));
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}', N'${OUTSIDER_USER}'));
      ${projectCleanup}
      DELETE FROM [Project] WHERE [server_id] IN (N'${NFR_SERVER_ID}', N'${DISC_ERR_SERVER_ID}', N'${DISC_KEY_SERVER_ID}');
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}', N'${OUTSIDER_USER}'));
      DELETE FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}', N'${OUTSIDER_USER}');
      `,
    );
  });

  // =========================================================================
  // 2.2.1 SECURITY
  // =========================================================================

  it('NFR-SEC-01 (RBAC Audit): All Manager-only Performance Review endpoints reject Unauth (401), Member (403), and Outsider (403)', () => {
    const today = new Date();
    const startDate = new Date(today.getTime() - 14 * 86400_000).toISOString().slice(0, 10);
    const endDate = today.toISOString().slice(0, 10);
    const deadline = new Date(today.getTime() + 3 * 86400_000)
      .toISOString()
      .replace(/\.\d+Z$/, 'Z');
    const longMd =
      '## Security Audit\nEvaluating RBAC enforcement across all manager-only performance review endpoints.';

    const endpoints = [
      {
        method: 'POST',
        path: '',
        body: {
          name: `Blocked ${SUFFIX}`,
          preset: 'custom',
          startDate,
          endDate,
          deadline,
          assignments: [{ revieweeId: String(memId), peerIds: [], excluded: false }],
        },
      },
      { method: 'PATCH', path: '/1/deadline', body: { extendedDeadline: deadline, skippedReviewerIds: [] } },
      { method: 'POST', path: '/1/skip-pending', body: { reviewerIds: [] } },
      { method: 'PUT', path: `/1/reviewees/${memId}/draft`, body: { markdown: longMd, rating: 4 } },
      { method: 'POST', path: `/1/reviewees/${memId}/publish`, body: { rating: 5, markdown: longMd } },
      { method: 'POST', path: '/1/complete' },
      { method: 'GET', path: `/1/reviewees/${mgrId}/export?format=markdown` },
      { method: 'DELETE', path: '/1' },
    ];

    for (const ep of endpoints) {
      // Unauthenticated -> 401
      cy.request({
        method: ep.method,
        url: `${API_BASE}/${memId}/projects/${projectId}/performance-cycles${ep.path}`,
        body: ep.body,
        failOnStatusCode: false,
      })
        .its('status')
        .should('eq', 401);

      // Member -> 403
      cy.request({
        method: ep.method,
        url: `${API_BASE}/${memId}/projects/${projectId}/performance-cycles${ep.path}`,
        headers: { Authorization: `Bearer ${memToken}` },
        body: ep.body,
        failOnStatusCode: false,
      })
        .its('status')
        .should('eq', 403);

      // Outsider -> 403
      cy.request({
        method: ep.method,
        url: `${API_BASE}/${outId}/projects/${projectId}/performance-cycles${ep.path}`,
        headers: { Authorization: `Bearer ${outToken}` },
        body: ep.body,
        failOnStatusCode: false,
      })
        .its('status')
        .should('eq', 403);
    }
  });

  it('NFR-SEC-02 (SQL Injection Resilience): Parameterized queries safely reject SQLi payloads on In-Chat & Add Project APIs without 500', () => {
    const sqliPayloads = [
      "' OR '1'='1",
      "1; DROP TABLE [User]; --",
      "' UNION SELECT password FROM [User] --",
    ];

    for (const payload of sqliPayloads) {
      cy.request({
        url: `${API_BASE}/tasks`,
        qs: { messaging_account_id: payload, server_id: payload },
        failOnStatusCode: false,
      }).then((res) => {
        expect(res.status).to.not.eq(500);
        expect(String(res.body)).to.include('not associated');
      });

      cy.request({
        url: `${API_BASE}/summaries`,
        qs: { messaging_account_id: payload, server_id: payload },
        failOnStatusCode: false,
      })
        .its('status')
        .should('be.oneOf', [403, 404]);

      cy.request({
        url: `${API_BASE}/${mgrId}/projects/check-existence`,
        qs: { server_id: payload },
        failOnStatusCode: false,
      }).then((res) => {
        expect(res.status).to.eq(200);
        expect(res.body).to.deep.equal({ exists: false });
      });

      cy.request({
        method: 'POST',
        url: `${API_BASE}/users/autocomplete`,
        qs: { query: payload },
        failOnStatusCode: false,
      }).then((res) => {
        expect(res.status).to.eq(200);
        const list = Array.isArray(res.body) ? res.body : res.body?.usernames ?? [];
        expect(list).to.deep.equal([]);
      });
    }
  });

  it('NFR-SEC-03 (XSS Neutralization): Script/img-onerror payloads in Performance Review markdown do NOT execute in browser', () => {
    const today = new Date();
    const startDate = new Date(today.getTime() - 7 * 86400_000).toISOString().slice(0, 10);
    const endDate = today.toISOString().slice(0, 10);
    const deadline = new Date(today.getTime() + 2 * 86400_000)
      .toISOString()
      .replace(/\.\d+Z$/, 'Z');
    const xssPayload =
      '## XSS Probe\n<script>window.__xssExecuted = true;</script><img src=x onerror="window.__xssExecuted = true" /> Delivered sprint work safely and cleanly.';

    cy.request({
      method: 'POST',
      url: `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles`,
      headers: { Authorization: `Bearer ${mgrToken}` },
      body: {
        name: XSS_CYCLE_NAME,
        preset: 'custom',
        startDate,
        endDate,
        deadline,
        assignments: [{ revieweeId: String(memId), peerIds: [], excluded: false }],
      },
    }).then((res) => {
      expect(res.status).to.eq(201);
      xssCycleId = Number(res.body.id);

      cy.request({
        method: 'POST',
        url: `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles/${xssCycleId}/skip-pending`,
        headers: { Authorization: `Bearer ${mgrToken}` },
        body: { reviewerIds: [] },
      });
      cy.request({
        method: 'POST',
        url: `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles/${xssCycleId}/reviewees/${memId}/publish`,
        headers: { Authorization: `Bearer ${mgrToken}` },
        body: { rating: 5, markdown: xssPayload },
      });
      cy.request({
        method: 'POST',
        url: `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles/${xssCycleId}/reviewees/${mgrId}/publish`,
        headers: { Authorization: `Bearer ${mgrToken}` },
        body: { rating: 5, markdown: xssPayload },
      });
      cy.request({
        method: 'POST',
        url: `${API_BASE}/${mgrId}/projects/${projectId}/performance-cycles/${xssCycleId}/complete`,
        headers: { Authorization: `Bearer ${mgrToken}` },
      });

      loginAs(MGR_USER);
      cy.visit('/performance-review');
      cy.contains('article', XSS_CYCLE_NAME).within(() => {
        cy.contains('button', /View final report/i).click();
      });
      cy.contains('XSS Probe').should('be.visible');
      cy.window().its('__xssExecuted').should('be.undefined');
    });
  });

  // =========================================================================
  // 2.2.2 RELIABILITY
  // =========================================================================

  it('NFR-REL-01 (Third-Party API Failure Recovery): Add Project handles Discord 500 error gracefully without creating orphan DB records', () => {
    cy.intercept('GET', `**/api/discord/servers/${DISC_ERR_SERVER_ID}/members`, {
      statusCode: 500,
      body: { detail: 'Discord Gateway temporarily unavailable' },
    }).as('discordFail');

    loginAs(MGR_USER);
    cy.window().then((win) => {
      win.sessionStorage.setItem('serverName', 'Disconnected Discord Server');
    });
    cy.visit(`/dashboard?add_bot=success&server_id=${DISC_ERR_SERVER_ID}`);
    cy.wait('@discordFail');

    cy.get('.form-error').should('have.length.at.least', 1);
    cy.contains('button', /Review assignments/i).should('be.disabled');

    cy.task(
      'runSqlRows',
      `SELECT COUNT(*) FROM [Project] WHERE [server_id] = N'${DISC_ERR_SERVER_ID}';`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq(0);
    });
  });

  it('NFR-REL-02 (State Integrity): Completed Performance Review cycle rejects late self-review edits (409) without mutating DB', () => {
    cy.request({
      method: 'PUT',
      url: `${API_BASE}/${memId}/projects/${projectId}/performance-cycles/${xssCycleId}/reviews/self`,
      headers: { Authorization: `Bearer ${memToken}` },
      body: {
        targetUserId: String(memId),
        kind: 'self',
        markdown: '## Late Edit Attempt\nTrying to overwrite a completed review cycle after lock.',
        submit: true,
      },
      failOnStatusCode: false,
    })
      .its('status')
      .should('eq', 409);

    cy.task(
      'runSqlRows',
      `SELECT [status] FROM [Performance_Cycle] WHERE [id] = ${xssCycleId};`,
    ).then((res) => {
      expect(res.ok).to.eq(true);
      expect(res.rows[0][0]).to.eq('completed');
    });
  });

  // =========================================================================
  // 2.2.4 USABILITY (Keyboard Navigation & ARIA Semantics)
  // =========================================================================

  it('NFR-USA-01 (Keyboard & ARIA): Modals support Escape/Enter keyboard controls and expose accessible ARIA attributes', () => {
    cy.task(
      'runSql',
      `
      INSERT INTO [Temp_Discord_Server] ([user_id], [server_id], [server_name])
      SELECT [id], N'${DISC_KEY_SERVER_ID}', N'Keyboard Test Server'
      FROM [User] WHERE [user_name] = N'${MGR_USER}';
      `,
    ).should('deep.include', { ok: true });

    loginAs(MGR_USER);
    cy.visit('/dashboard?discord_callback=success');

    // ServerModal accessible dialog + Cancel -> Enter confirms Discard & Exit
    cy.contains('Select a server/group').should('exist');
    cy.get('[role="dialog"]').should('exist');
    cy.contains('button', /^Cancel$/i).click({ force: true });
    cy.contains('Discard unsaved progress?').should('exist');
    cy.get('body').type('{enter}');
    cy.contains('Select a server/group').should('not.exist');

    // Performance Review Create Cycle modal opens with [role="dialog"] and closes with Escape
    cy.visit('/performance-review');
    cy.contains('button', /Create Review Cycle/i).click();
    cy.get('[role="dialog"]').should('exist');
    cy.get('body').type('{esc}');
    cy.get('[role="dialog"]').should('not.exist');
  });

  // =========================================================================
  // 2.2.5 COMPATIBILITY (Responsive Viewports)
  // =========================================================================

  it('NFR-CMP-01 (Responsive Viewports): Performance Review and Add Project modal render cleanly across Desktop, Tablet, and Mobile viewports', () => {
    const viewports = [
      { name: 'Desktop', width: 1440, height: 900 },
      { name: 'Tablet', width: 768, height: 1024 },
      { name: 'Mobile', width: 390, height: 844 },
    ];

    loginAs(MGR_USER);

    for (const vp of viewports) {
      cy.viewport(vp.width, vp.height);
      cy.visit('/performance-review');
      cy.contains('h1', /Performance review/i).should('be.visible');
      cy.contains('button', /Create Review Cycle/i).should('be.visible');
      cy.document().then((doc) => {
        const overflow = doc.documentElement.scrollWidth - doc.documentElement.clientWidth;
        expect(overflow, `${vp.name} horizontal overflow`).to.be.lte(20);
      });
    }
  });

  it('NFR-CMP-02 (Multi-Page Responsive Matrix): Public and authenticated routes render without horizontal overflow across Desktop, Laptop, Tablet, and Mobile', () => {
    const publicRoutes = [
      { path: '/login', check: () => cy.get('#login-username').should('be.visible') },
      { path: '/register', check: () => cy.get('button[type="submit"]').should('be.visible') },
    ];
    const publicViewports = [
      { name: 'Desktop-1440', width: 1440, height: 900 },
      { name: 'Tablet-768', width: 768, height: 1024 },
      { name: 'Mobile-390', width: 390, height: 844 },
      { name: 'Mobile-360', width: 360, height: 800 },
    ];
    const authRoutes = [
      '/dashboard',
      '/tasks',
      '/extraction',
      '/summary',
      '/notifications',
      '/account',
      '/project-settings',
    ];
    const authViewports = [
      { name: 'Desktop-1440', width: 1440, height: 900 },
      { name: 'Laptop-1280', width: 1280, height: 720 },
      { name: 'Tablet-768', width: 768, height: 1024 },
      { name: 'Mobile-390', width: 390, height: 844 },
      { name: 'Mobile-360', width: 360, height: 800 },
    ];

    const overflows = [];

    for (const vp of publicViewports) {
      cy.viewport(vp.width, vp.height);
      for (const route of publicRoutes) {
        cy.visit(route.path);
        route.check();
        cy.document().then((doc) => {
          const overflow = doc.documentElement.scrollWidth - doc.documentElement.clientWidth;
          cy.log(`[${vp.name}] ${route.path}: overflow=${overflow}px`);
          if (overflow > 20) {
            overflows.push(`${route.path} @ ${vp.name} (${vp.width}x${vp.height}): +${overflow}px`);
          }
        });
      }
    }

    loginAs(MGR_USER);
    for (const vp of authViewports) {
      cy.viewport(vp.width, vp.height);
      for (const route of authRoutes) {
        cy.visit(route);
        cy.location('pathname', { timeout: 15000 }).should('eq', route);
        cy.get('main, #root', { timeout: 15000 }).should('be.visible');
        cy.wait(150);
        cy.document().then((doc) => {
          const overflow = doc.documentElement.scrollWidth - doc.documentElement.clientWidth;
          cy.log(`[${vp.name}] ${route}: overflow=${overflow}px`);
          if (overflow > 20) {
            overflows.push(`${route} @ ${vp.name} (${vp.width}x${vp.height}): +${overflow}px`);
          }
        });
      }
    }

    cy.then(() => {
      expect(overflows, `Horizontal overflow detected:\n${overflows.join('\n')}`).to.deep.equal([]);
    });
  });

  it('NFR-CMP-03 (Modal & Orientation Compatibility): Critical modals fit within Mobile Portrait (390x844) and Mobile Landscape (844x390)', () => {
    const viewports = [
      { name: 'Mobile-Portrait', width: 390, height: 844 },
      { name: 'Mobile-Landscape', width: 844, height: 390 },
    ];
    const issues = [];

    loginAs(MGR_USER);
    for (const vp of viewports) {
      cy.viewport(vp.width, vp.height);
      cy.visit('/dashboard');
      cy.contains('h1, .page-title, .mobile-bar', /Dashboard|UniFlow/i, { timeout: 15000 }).should('be.visible');
      cy.get('body').then(($body) => {
        const menuBtn = $body.find('button[aria-label="Open menu"]');
        if (menuBtn.length && menuBtn.is(':visible')) {
          cy.wrap(menuBtn.first()).click();
        }
      });
      cy.get('button.switcher-btn', { timeout: 15000 }).should('be.visible').click({ force: true });
      cy.contains('button', /\+ Add project/i).click({ force: true });
      cy.contains('[role="dialog"]', /Add project via Discord \/ Telegram/i, { timeout: 10000 })
        .should('be.visible')
        .then(($dlg) => {
          const rect = $dlg[0].getBoundingClientRect();
          if (rect.left < -2 || rect.right > vp.width + 2) {
            issues.push(`AddProjectModal @ ${vp.name}: left=${Math.round(rect.left)}, right=${Math.round(rect.right)}, vpW=${vp.width}`);
          }
        })
        .within(() => {
          cy.contains('button', /Discord Server/i).should('exist');
          cy.contains('button', /Telegram Group/i).should('exist');
          cy.contains('button', /^Cancel$/i).click({ force: true });
        });

      cy.visit('/performance-review');
      cy.contains('button', /Create Review Cycle/i, { timeout: 15000 }).click({ force: true });
      cy.get('[role="dialog"]:visible', { timeout: 10000 })
        .first()
        .then(($dlg) => {
          const rect = $dlg[0].getBoundingClientRect();
          if (rect.left < -2 || rect.right > vp.width + 2) {
            issues.push(`CreateCycleModal @ ${vp.name}: left=${Math.round(rect.left)}, right=${Math.round(rect.right)}, vpW=${vp.width}`);
          }
        });
      cy.get('body').type('{esc}');
      cy.get('[role="dialog"]').should('not.exist');
    }

    cy.then(() => {
      expect(issues, `Modal viewport clipping detected:\n${issues.join('\n')}`).to.deep.equal([]);
    });
  });

  it('NFR-CMP-04 (Storage, Deep-Link Reload & UTF-8 API Compatibility): Session persists across SPA deep links, hard reload, and JSON/UTF-8 responses', () => {
    loginAs(MGR_USER);
    cy.window().then((win) => {
      const raw = win.sessionStorage.getItem('uniflow.session');
      expect(raw, 'uniflow.session in sessionStorage').to.be.a('string').and.not.be.empty;
      const parsed = JSON.parse(raw);
      expect(parsed.token).to.be.a('string').and.not.be.empty;
    });

    for (const route of ['/tasks', '/summary', '/performance-review', '/account']) {
      cy.visit(route);
      cy.location('pathname', { timeout: 15000 }).should('eq', route);
      cy.get('#root', { timeout: 15000 }).should('be.visible');
    }

    cy.visit('/performance-review');
    cy.reload();
    cy.location('pathname', { timeout: 15000 }).should('eq', '/performance-review');
    cy.contains('h1', /Performance review/i, { timeout: 15000 }).should('be.visible');

    cy.request(`${API_BASE}/roles`).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.headers['content-type']).to.include('application/json');
    });

    cy.request({
      url: `${API_BASE}/${mgrId}/projects`,
      headers: { Authorization: `Bearer ${mgrToken}` },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.headers['content-type']).to.include('application/json');
      const names = (res.body || []).map((p) => p.name);
      expect(names).to.include(NFR_PROJECT_NAME);
    });
  });

  it('NFR-SEC-04 (Token Hardening & AI Activity): Rejects missing/malformed/bad-sig/demo tokens and exposes private ai/activity', () => {
    const activityUrl = `${API_BASE}/ai/activity`;
    const keyRoute = `${API_BASE}/${mgrId}/projects/${projectId}/ai-keys`;

    // Missing, empty bearer, no dot, bad signature -> 401
    for (const headers of [
      {},
      { Authorization: 'Bearer ' },
      { Authorization: 'Bearer invalidnodot' },
      { Authorization: 'Bearer e30.invalidsignature' },
    ]) {
      cy.request({ method: 'GET', url: activityUrl, headers, failOnStatusCode: false })
        .its('status').should('eq', 401);
    }

    // Expired/negative-sub-shaped valid-format check + demo token rules
    cy.request({
      method: 'GET', url: activityUrl,
      headers: { Authorization: 'Bearer sprint-demo-user-1' },
      failOnStatusCode: false,
    }).its('status').should('eq', 200);

    cy.request({
      method: 'GET', url: keyRoute,
      headers: { Authorization: 'Bearer sprint-demo-user-1' },
      failOnStatusCode: false,
    }).its('status').should('eq', 401);

    // Valid signed token -> 200 with Cache-Control: no-store
    cy.request({
      method: 'GET', url: activityUrl,
      headers: { Authorization: `Bearer ${mgrToken}` },
    }).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.headers['cache-control']).to.include('no-store');
      expect(res.body).to.be.an('array');
    });
  });
});
