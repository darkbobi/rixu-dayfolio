import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { expect, it, vi } from 'vitest';
import { inboxRoutes } from './inbox';
import { digest } from './auth';
import { AgentConfig } from './agent';
import { ddl, synchronize } from './database';
import { InboxCaptureResponseSchema, RotatedTokenSchema } from '../../src/domain/agent/inbox';
it('令牌仅展示一次，重置与吊销使旧令牌失效；建卡推进云端同步与事件', async () => {
  const db = new PGlite(),
    user = randomUUID(),
    other = randomUUID(),
    fetcher = vi.fn<typeof fetch>();
  const config = AgentConfig.parse({});
  const app = inboxRoutes({
    db,
    config,
    fetcher,
    transaction: (work) => db.transaction((tx) => work(tx)),
    userId: async (c) => c.req.header('test-user') ?? null,
  });
  const manage = (path: string, method: string, owner = user) =>
    app.request(path, {
      method,
      headers: { 'test-user': owner },
      body: method === 'POST' ? '{}' : undefined,
    });
  const capture = (token: string) =>
    app.request('/', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'test-user': other },
      body: JSON.stringify({ text: '下班拿快递', defaultDay: '2099-01-01' }),
    });
  try {
    await db.exec(ddl);
    for (const id of [user, other])
      await db.query("INSERT INTO users(id,username,password_hash) VALUES($1,$2,'x')", [id, id]);
    expect((await app.request('/token')).status).toBe(401);
    expect((await capture('invalid')).status).toBe(401);
    const first = RotatedTokenSchema.parse(await (await manage('/token/rotate', 'POST')).json()).token;
    expect(await (await manage('/token', 'GET')).text()).not.toContain(first);
    const token = RotatedTokenSchema.parse(await (await manage('/token/rotate', 'POST')).json()).token;
    expect((await capture(first)).status).toBe(401);
    const row = await db.query('SELECT token_hash FROM inbox_tokens WHERE user_id=$1', [user]);
    expect(row.rows).toEqual([{ token_hash: digest(token) }]);
    const empty = { since: null, cards: [], events: [], presets: [], presetsUpdatedAt: null };
    const before = await db.transaction((tx) => synchronize(tx, user, empty));
    const result = InboxCaptureResponseSchema.parse(await (await capture(token)).json());
    expect(result.cards).toMatchObject([{ title: '下班拿快递', deadline: '2099-01-01' }]);
    expect((await capture(token)).status).toBe(429);
    await db.query("UPDATE inbox_tokens SET last_used_at=now()-interval '10 seconds' WHERE user_id=$1", [
      user,
    ]);
    config.LLM_API_KEY = randomUUID();
    fetcher.mockResolvedValueOnce(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                actions: [
                  {
                    type: 'create_deck',
                    pileName: '杂事',
                    cards: ['取件', '买牛奶'].map((title) => ({ title, deadline: '2099-01-01' })),
                  },
                ],
              }),
            },
          },
        ],
      }),
    );
    expect(InboxCaptureResponseSchema.parse(await (await capture(token)).json()).cards).toHaveLength(2);
    const delta = await db.transaction((tx) => synchronize(tx, user, { ...empty, since: before.serverTime }));
    expect(delta.cards).toHaveLength(3);
    expect(delta.events.map((e) => e.type)).toEqual(['created', 'created', 'created']);
    expect((await db.transaction((tx) => synchronize(tx, other, empty))).cards).toEqual([]);
    await db.query('UPDATE inbox_tokens SET last_used_at=null WHERE user_id=$1', [user]);
    fetcher.mockResolvedValueOnce(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                actions: [
                  { type: 'create_card', title: '不得部分写入', deadline: '2099-01-01' },
                  { type: 'soft_delete_card', cardId: result.cards[0]?.id },
                ],
              }),
            },
          },
        ],
      }),
    );
    expect((await capture(token)).status).toBe(502);
    expect((await db.query('SELECT count(*)::int AS n FROM cards WHERE user_id=$1', [user])).rows).toEqual([
      { n: 3 },
    ]);
    await db.query('UPDATE inbox_tokens SET last_used_at=null WHERE user_id=$1', [user]);
    config.LLM_MAX_DAILY_REQUESTS = 0;
    expect((await capture(token)).status).toBe(429);
    expect((await manage('/token', 'DELETE')).status).toBe(200);
    expect((await capture(token)).status).toBe(401);
  } finally {
    await db.close();
  }
}, 30000);
