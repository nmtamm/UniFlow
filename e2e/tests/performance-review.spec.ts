import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const API_BASE = 'http://localhost:8000/api';
const SCREENSHOT_DIR = path.resolve(__dirname, '../screenshots');
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MGR_USER = `e2e_pr_mgr_${SUFFIX}`;
const MEM_USER = `e2e_pr_mem_${SUFFIX}`;
const TEST_PASS = 'E2eTestPass123!';

function runSql(query: string): void {
  execFileSync(
    'docker',
    [
      'exec',
      'local-mssql',
      '/opt/mssql-tools18/bin/sqlcmd',
      '-S',
      'localhost',
      '-U',
      'sa',
      '-P',
      'LocalStrongPassword123!',
      '-C',
      '-I',
      '-d',
      'UniFlowDB',
      '-b',
      '-Q',
      query,
    ],
    { stdio: 'pipe' },
  );
}

async function registerAndAttach(username: string, fullname: string, roleId: 1 | 2): Promise<void> {
  const res = await fetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username,
      password: TEST_PASS,
      full_name: fullname,
    }),
  });
  if (!res.ok) {
    throw new Error(`Register failed for ${username}: ${res.status} ${await res.text()}`);
  }
  runSql(`
    INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
    SELECT 1, u.[id], N'e2e_acc_${username}', ${roleId}, 1
    FROM [User] u
    WHERE u.[user_name] = N'${username}';
  `);
}

async function loginAs(page: Page, username: string): Promise<void> {
  await page.goto('/login');
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(TEST_PASS);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 });

  // Dismiss proactive reminder check-in dialog if it pops up on login
  const skipBtn = page.getByRole('button', { name: /continue|dismiss|close|skip|got it/i }).first();
  if (await skipBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
    await skipBtn.click().catch(() => {});
  }
}

test.describe('Browser E2E System Test: Performance Review', () => {
  test.beforeAll(async () => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    await registerAndAttach(MGR_USER, 'Test Manager', 1);
    await registerAndAttach(MEM_USER, 'Test Member', 2);
  });

  test.afterAll(() => {
    runSql(`
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}'));
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}'));
      DELETE FROM [User]
      WHERE [user_name] IN (N'${MGR_USER}', N'${MEM_USER}');
    `);
  });

  test('Manager logs in, views cycles, opens Tracking/Calibration, and views Final Report', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await loginAs(page, MGR_USER);
    await page.goto('/performance-review');

    // Verify Manager sees Performance Review overview & Create Review Cycle button
    await expect(page.getByRole('button', { name: /Create Review Cycle/i })).toBeVisible();
    await expect(page.getByText(/Q3 2026 Performance Review|Test Cycle/i).first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'pr-01-manager-overview.png'), fullPage: true });

    // Open an active cycle via Track / Review / Calibrate button
    const trackOrReview = page.getByRole('button', { name: /^(Track|Review|Calibrate)$/i }).first();
    await expect(trackOrReview).toBeVisible();
    await trackOrReview.click();

    await expect(page.getByText(/Cycle Tracking & Calibration/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'pr-02-manager-tracking.png'), fullPage: true });

    // Return to overview
    await page.getByRole('button', { name: /Return to cycle overview/i }).click();
    await expect(page.getByRole('button', { name: /Create Review Cycle/i })).toBeVisible();

    // Open a completed cycle's Final Report if available
    const reportBtn = page.getByRole('button', { name: /View Report|Final Report|View/i }).first();
    if (await reportBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await reportBtn.click();
      await page.waitForTimeout(800);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'pr-03-manager-final-report.png'), fullPage: true });
    }

    expect(pageErrors, `Uncaught browser page errors: ${pageErrors.join('; ')}`).toEqual([]);
  });

  test('Manager opens Create Review Cycle modal and fills cycle form', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await loginAs(page, MGR_USER);
    await page.goto('/performance-review');

    await page.getByRole('button', { name: /Create Review Cycle/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const nameInput = dialog.getByLabel(/Cycle Name/i);
    await expect(nameInput).toBeVisible();
    await nameInput.fill(`E2E Browser Cycle ${SUFFIX}`);
    await expect(nameInput).toHaveValue(`E2E Browser Cycle ${SUFFIX}`);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'pr-04-create-cycle-modal.png'), fullPage: true });

    await dialog.getByRole('button', { name: /Cancel|Close/i }).first().click();
    await expect(dialog).toBeHidden();
    expect(pageErrors).toEqual([]);
  });

  test('Member logs in and does NOT see Manager-only Create Review Cycle button (RBAC)', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await loginAs(page, MEM_USER);
    await page.goto('/performance-review');

    await expect(page.getByRole('heading', { name: /Performance review/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Create Review Cycle/i })).toHaveCount(0);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'pr-05-member-overview.png'), fullPage: true });
    expect(pageErrors).toEqual([]);
  });
});
