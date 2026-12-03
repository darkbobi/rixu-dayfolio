import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { assertSafeWebhookUrl, webhookPayload } from './notify';
import { reviewRoutes, type ReviewDependencies } from './reviews';
import { AgentConfig } from './agent';
import {
  buildFallbackReviewContent,
  computeReviewMetrics,
  ReviewSettingsSchema,
} from '../../src/domain/agent/reviews';

it('拒绝明文、保留地址、内网解析与混合解析，保留通过校验的地址供连接', async () => {
  const publicDns = vi.fn(async () => [{ address: '8.8.8.8', family: 4 }]);
  for (const raw of [
    'http://example.org',
    'https://localhost',
    'https://127.0.0.1',
    'https://192.168.1.1',
    'https://10.0.0.1',
    'https://172.17.0.1',
    'https://169.254.1.2',
    'https://[::1]',
    'https://[::ffff:10.0.0.1]',
  ])
    await expect(assertSafeWebhookUrl(raw, publicDns)).rejects.toThrow();
  await expect(
    assertSafeWebhookUrl('https://example.org', async () => [
      { address: '8.8.8.8', family: 4 },
      { address: '192.168.1.2', family: 4 },
    ]),
  ).rejects.toThrow();
  expect((await assertSafeWebhookUrl('https://example.org', publicDns)).address).toBe('8.8.8.8');
});
it('按平台输出复盘摘要和通用 JSON', () => {
  const day = '2026-12-01',
    metrics = computeReviewMetrics([], [], day, day, Date.now());
  const review = {
    id: randomUUID(),
    periodStart: day,
    periodEnd: day,
    createdAt: new Date().toISOString(),
    content: buildFallbackReviewContent('daily', day, day, metrics),
  };
  expect(webhookPayload('feishu', review)).toMatchObject({
    msg_type: 'text',
    content: { text: expect.stringContaining('完成率 0%') },
  });
  for (const provider of ['wecom', 'dingtalk'] as const)
    expect(webhookPayload(provider, review)).toMatchObject({
      msgtype: 'text',
      text: { content: expect.stringContaining(day) },
    });
  expect(webhookPayload('generic', review)).toEqual({ app: 'rixu-dayfolio', type: 'review', review });
});
it('测试消息只发往登录账号已保存的地址，发送失败返回中文结果', async () => {
  const settings = ReviewSettingsSchema.parse({ webhookUrl: 'https://example.org/hook' });
  const notify = vi.fn(async () => {});
  const user = randomUUID(),
    db = { query: vi.fn(async () => ({ rows: [{ settings }] })) };
  const deps: ReviewDependencies = {
    db,
    userId: async (c) => c.req.header('user') ?? null,
    config: AgentConfig.parse({}),
    notify,
    transaction: (work) => work(db),
  };
  const request = (headers: Record<string, string>) =>
    reviewRoutes(deps).request('/webhook/test', { method: 'POST', headers, body: '{}' });
  expect((await request({})).status).toBe(401);
  expect((await request({ user })).status).toBe(200);
  expect(db.query).toHaveBeenCalledWith(expect.any(String), [user]);
  expect(notify).toHaveBeenCalledWith(settings);
  notify.mockRejectedValueOnce(new Error());
  expect((await request({ user })).status).toBe(502);
});
