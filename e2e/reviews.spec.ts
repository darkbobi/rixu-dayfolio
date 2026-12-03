import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  buildFallbackReviewContent,
  computeReviewMetrics,
  ReviewRecordSchema,
  ReviewSettingsSchema,
} from '../src/domain/agent/reviews';

test.use({ serviceWorkers: 'block' });
test('在复盘中保存定时设置、生成手记、确认整理建议并撤销', async ({ page }) => {
  const user = { id: randomUUID(), username: '复盘测试' };
  const day = '2026-12-01';
  const metrics = computeReviewMetrics([], [], day, day, Date.now());
  const record = ReviewRecordSchema.parse({
    id: randomUUID(),
    periodStart: day,
    periodEnd: day,
    createdAt: new Date().toISOString(),
    content: {
      ...buildFallbackReviewContent('daily', day, day, metrics),
      mode: 'llm',
      title: '阅读手记',
      proposals: [{ type: 'create_card', title: '整理读书笔记', deadline: '2099-12-01' }],
    },
  });
  let prefs = ReviewSettingsSchema.parse({});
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
  await page.route('**/api/reviews', (r) => r.fulfill({ json: [] }));
  await page.route('**/api/reviews/settings', (r) => {
    if (r.request().method() === 'PUT') prefs = ReviewSettingsSchema.parse(r.request().postDataJSON());
    return r.fulfill({ json: prefs });
  });
  await page.route('**/api/reviews/webhook/test',r=>r.fulfill({json:{message:'测试消息已送达。'}}));
  await page.route('**/api/reviews/generate', (r) => r.fulfill({ json: record }));
  await page.route('**/api/reviews/' + record.id, (r) => r.fulfill({ json: { id: record.id } }));
  await page.goto('/');
  await page.getByRole('button', { name: '开始使用' }).click();
  await page.getByRole('button', { name: '任务助手' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: '复盘', exact: true }).click();
  await expect(dialog.getByLabel('每日自动复盘')).toBeHidden();
  await dialog.getByText('定时与推送', { exact: true }).click();
  await dialog.getByLabel('每日自动复盘').check();
  await dialog.getByLabel('复盘推送', { exact: true }).check();
  await dialog.getByLabel('推送地址').fill('https://example.org/hook');
  page.once('dialog', confirmation => confirmation.dismiss());
  await dialog.getByRole('button', { name: '关闭' }).click();
  await expect(dialog.getByLabel('推送地址')).toHaveValue('https://example.org/hook');
  await dialog.getByLabel('推送平台').selectOption('generic');
  await dialog.getByRole('button', { name: '保存定时设置' }).click();
  await expect(dialog.getByText('定时设置已保存。')).toBeVisible();
  expect(prefs).toMatchObject({dailyEnabled:true,webhookEnabled:true,webhookProvider:'generic'});
  await dialog.getByRole('button',{name:'发送测试消息'}).click();
  await expect(dialog.getByText('测试消息已送达。')).toBeVisible();
  await dialog.getByRole('button', { name: '生成今日复盘' }).click();
  await expect(dialog.getByRole('heading', { name: '阅读手记' })).toBeVisible();
  await expect(dialog.locator('.review-metrics dt')).toHaveText(['完成数', '完成率', '顺延次数', '逾期数']);
  await expect(dialog.getByRole('navigation', { name: '历史复盘' }).getByRole('button', { pressed: true })).toContainText('阅读手记');
  await expect(page.locator('#total')).toHaveText('共 0 张');
  await dialog.getByRole('button', { name: '应用所选（1 项）' }).click();
  await expect(page.locator('#total')).toHaveText('共 1 张');
  await dialog.getByRole('button', { name: '撤销本轮改动' }).click();
  await expect(page.locator('#total')).toHaveText('共 0 张');
  page.once('dialog', (d) => d.accept());
  await dialog.getByRole('button', { name: '删除复盘' }).click();
  await expect(dialog.getByText('还没有复盘，可以从今天开始。')).toBeVisible();
  await dialog.getByLabel('推送地址').fill('https://example.org/discard');
  page.once('dialog', confirmation => confirmation.accept());
  await dialog.getByRole('tab', { name: '对话' }).click();
  await dialog.getByRole('tab', { name: '复盘' }).click();
  await dialog.getByText('定时与推送', { exact: true }).click();
  await expect(dialog.getByLabel('推送地址')).toHaveValue('https://example.org/hook');
});
