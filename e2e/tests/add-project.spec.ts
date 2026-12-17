import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const API_BASE = 'http://localhost:8000/api';
const SCREENSHOT_DIR = path.resolve(__dirname, '../screenshots');
const SUFFIX = Math.random().toString(36).slice(2, 8);
const MGR_USER = `e2e_ap_mgr_${SUFFIX}`;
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

async function loginAs(page: Page, username: string): Promise<void> {
  await page.goto('/login');
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(TEST_PASS);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 });

  const skipBtn = page.getByRole('button', { name: /continue|dismiss|close|skip|got it/i }).first();
  if (await skipBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
    await skipBtn.click().catch(() => {});
  }
}

test.describe('Browser E2E System Test: Add Project', () => {
  test.beforeAll(async () => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: MGR_USER,
        password: TEST_PASS,
        full_name: 'Add Project Tester',
      }),
    });
    if (!res.ok) {
      throw new Error(`Register failed: ${res.status} ${await res.text()}`);
    }
    runSql(`
      INSERT INTO [Project_Member] ([project_id], [user_id], [messaging_account_id], [role_id], [is_read_remind])
      SELECT 1, u.[id], N'e2e_ap_acc_${SUFFIX}', 1, 1
      FROM [User] u
      WHERE u.[user_name] = N'${MGR_USER}';
    `);
  });

  test.afterAll(() => {
    runSql(`
      DELETE FROM [Notification_User]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] = N'${MGR_USER}');
      DELETE FROM [Project_Member]
      WHERE [user_id] IN (SELECT [id] FROM [User] WHERE [user_name] = N'${MGR_USER}');
      DELETE FROM [User]
      WHERE [user_name] = N'${MGR_USER}';
    `);
  });

  test('User opens Project Switcher and launches Add Project modal with Discord & Telegram platforms', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await loginAs(page, MGR_USER);
    await page.goto('/dashboard');

    // Open Project Switcher in sidebar
    const switcher = page.locator('button[title="Switch project or add one from Discord / Telegram"]');
    await expect(switcher).toBeVisible();
    await switcher.click();

    // Verify existing project and "+ Add project" action appear
    const addProjectBtn = page.getByRole('menuitem', { name: /\+ Add project/i });
    await expect(addProjectBtn).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'ap-01-project-switcher.png'), fullPage: true });

    // Click "+ Add project" -> verify Add Project modal renders Discord & Telegram choices
    await addProjectBtn.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Discord/i).first()).toBeVisible();
    await expect(dialog.getByText(/Telegram/i).first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'ap-02-add-project-modal.png'), fullPage: true });

    // Close modal cleanly
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(pageErrors).toEqual([]);
  });
});
