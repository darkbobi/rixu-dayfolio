import { expect, test } from '@playwright/test';
import { randomUUID, randomBytes } from 'node:crypto';
test.use({ serviceWorkers: 'block' });
test('快捷收件箱生成后仅在本次面板显示令牌，返回后可吊销', async ({ page, context }) => {
  const user = { id: randomUUID(), username: '收件箱测试' },
    token = 'rx_inbox_' + randomBytes(32).toString('base64url');
  let generated = false;
  const status = () => ({
    generated,
    createdAt: generated ? '2026-12-01T00:00:00.000Z' : null,
    lastUsedAt: null,
  });
  await page.addInitScript(
    (user) => localStorage.setItem('rixu.cloud.profile', JSON.stringify({ slot: user.id, user })),
    user,
  );
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: { user } }));
  await page.route('**/api/sync', (r) =>
    r.fulfill({
      json: {
        since: null,
        serverTime: new Date().toISOString(),
        cards: [],
        presets: [],
        presetsUpdatedAt: null,
        events: [],
      },
    }),
  );
  await page.route('**/api/agent/status', (r) => r.fulfill({ json: { available: false } }));
  await page.route('**/api/inbox/token', (r) => {
    if (r.request().method() === 'DELETE') generated = false;
    return r.fulfill({ json: status() });
  });
  await page.route('**/api/inbox/token/rotate', (r) => {
    generated = true;
    return r.fulfill({ json: { ...status(), token } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: '任务助手' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: '快捷收件箱' }).click();
  await dialog.getByRole('button', { name: '生成令牌' }).click();
  await expect(dialog.getByLabel('本次令牌')).toHaveValue(token);
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await dialog.getByRole('button', { name: '复制令牌', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '已复制' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(token);
  await expect(dialog.getByRole('button', { name: '复制令牌', exact: true })).toBeVisible();
  await dialog.getByText('配置快捷指令或脚本').click();
  expect(await dialog.locator('#panel-inbox').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole('tab', { name: '对话' }).click();
  await dialog.getByRole('tab', { name: '快捷收件箱' }).click();
  await expect(dialog.getByLabel('本次令牌')).toHaveCount(0);
  page.once('dialog', (d) => d.accept());
  await dialog.getByRole('button', { name: '吊销令牌' }).click();
  await expect(dialog.getByRole('button', { name: '生成令牌' })).toBeVisible();
});
