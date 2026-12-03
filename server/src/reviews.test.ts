import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { AgentConfig } from './agent';
import { ddl } from './database';
import { reviewRoutes, runReviewSchedule, type ReviewDependencies } from './reviews';
import { ReviewRecordSchema, ReviewSettingsSchema } from '../../src/domain/agent/reviews';
import { upsertCard } from '../../src/domain/cards';

const db = new PGlite();
const clock = Date.parse('2026-12-06T14:10Z'); // Sunday, 22:10 in Shanghai
const a = randomUUID(),
  b = randomUUID(),
  scheduled = randomUUID();
const card = upsertCard(
  [],
  null,
  { title: '读书', deadline: '2026-12-05', body: '只在工作台可见' },
  { now: clock - 86400000 },
).card;
const other = randomUUID();
const fetcher = vi.fn<typeof fetch>();
const deps: ReviewDependencies = {
  db,
  transaction: (work) => db.transaction((tx) => work(tx)),
  config: AgentConfig.parse({}),
  userId: async (c) => c.req.header('test-session') ?? null,
  now: () => clock,
  fetcher,
};
function call(user: string | null, method: string, path: string, body?: unknown, override = deps) {
  return reviewRoutes(override).request(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(user ? { 'test-session': user } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function generate(user: string, kind: string, override = deps, date?: string) {
  const r = await call(user, 'POST', '/generate', { kind, date }, override);
  expect(r.status).toBe(200);
  return ReviewRecordSchema.parse(await r.json());
}
beforeAll(async () => {
  await db.exec(ddl);
  for (const user of [a, b, scheduled])
    await db.query("INSERT INTO users(id,username,password_hash) VALUES($1,$2,'x')", [user, user]);
  for (const [owner, id] of [
    [a, card.id],
    [b, other],
  ] as const)
    await db.query('INSERT INTO cards(user_id,id,updated_at,data,changed_at) VALUES($1,$2,now(),$3,now())', [
      owner,
      id,
      JSON.stringify({ ...card, id }),
    ]);
  await db.query(
    "INSERT INTO card_events(user_id,id,card_id,type,at,title,changed_at) VALUES($1,'event',$2,'postponed',$3,'读书',now())",
    [a, card.id, new Date(clock - 3600000)],
  );
}, 30000);
afterAll(() => db.close());

it('历史、设置、生成与删除均需会话', async () => {
  for (const [method, path] of [
    ['GET', '/'],
    ['GET', '/settings'],
    ['PUT', '/settings'],
    ['POST', '/generate'],
    ['DELETE', '/' + a],
  ] as const)
    expect((await call(null, method, path)).status).toBe(401);
});
it('偏好独立保存、统计降级、限频和账号隔离', async () => {
  const pref = ReviewSettingsSchema.parse({ timezone: 'America/New_York', dailyHour: 19 });
  expect(await (await call(b, 'PUT', '/settings', pref)).json()).toEqual(pref);
  expect(await (await call(b, 'GET', '/settings')).json()).toEqual(pref);
  expect(await (await call(a, 'GET', '/settings')).json()).toEqual(ReviewSettingsSchema.parse({}));
  const r = await generate(a, 'daily');
  expect(r.content).toMatchObject({ mode: 'stats_only', metrics: { lateCount: 1, postponedCount: 1 } });
  expect(await (await call(b, 'GET', '/')).json()).toEqual([]);
  expect((await call(b, 'DELETE', '/' + r.id)).status).toBe(404);
  expect((await call(a, 'POST', '/generate', { kind: 'monthly' })).status).toBe(429);
});
it('模型收到近期记忆与精简卡片，丢弃外部卡号及规则操作，统计始终来自事件', async () => {
  const history = await generate(a, 'daily', { ...deps, now: () => clock + 60001 });
  const llm = { ...deps, now: () => clock + 120002, config: AgentConfig.parse({ LLM_API_KEY: randomUUID() }) };
  const note = '可观察读书安排是否延续。';
  const answer = {
    title: '给阅读留些余地',
    metrics: { ...history.content.metrics, postponedCount: 999 },
    summary: ['阅读安排有过调整。', '可以再看看适合的时段。'],
    highlights: [],
    frictionPoints: [],
    memoryNotes: [note],
    proposals: [
      { type: 'postpone_card', cardId: card.id, days: 1 },
      { type: 'organize_piles', cardIds: [card.id, other], pileName: '阅读' },
      { type: 'delete_generation_rule', ruleId: a },
    ],
  };
  fetcher.mockResolvedValueOnce(
    Response.json({ choices: [{ message: { content: JSON.stringify(answer) } }] }),
  );
  const r = await generate(a, 'weekly', llm);
  expect(r.content).toMatchObject({
    mode: 'llm',
    memoryNotes: [note],
    metrics: { postponedCount: 1 },
    proposals: [answer.proposals[0]],
  });
  const body = fetcher.mock.calls[0]?.[1]?.body;
  expect(body).toContain('暂时保留观察');
  expect(body).not.toContain(card.body);
  expect(body).not.toContain(other);
  fetcher.mockRejectedValueOnce(new Error('timeout'));
  const regenerated = await generate(a, 'weekly', { ...llm, now: () => clock + 180003 });
  expect(regenerated.id).toBe(r.id);
  expect(regenerated.content.mode).toBe('stats_only');
  expect((await call(a, 'DELETE', '/' + r.id)).status).toBe(200);
});
it('按本地星期和小时触发，重复和并发扫描均不重复生成', async () => {
  await call(
    scheduled,
    'PUT',
    '/settings',
    ReviewSettingsSchema.parse({ dailyEnabled: true, weeklyEnabled: true }),
  );
  await runReviewSchedule({ ...deps, now: () => Date.parse('2026-12-06T12:59Z') });
  expect(await (await call(scheduled, 'GET', '/')).json()).toEqual([]);
  const notify=vi.fn(async()=>{throw new Error('未送达');});
  const pushDeps={...deps,notify,validateWebhook:async()=>({url:new URL('https://example.org/'),host:'example.org',address:'8.8.8.8'})};
  await call(scheduled,'PUT','/settings',ReviewSettingsSchema.parse({dailyEnabled:true,weeklyEnabled:true,webhookEnabled:true,webhookUrl:'https://example.org/'}),pushDeps);
  await Promise.all([runReviewSchedule(pushDeps), runReviewSchedule(pushDeps)]);
  expect(notify).toHaveBeenCalledTimes(2);
  const result = await db.query(
    "SELECT content->>'kind' AS kind FROM reviews WHERE user_id=$1 ORDER BY kind",
    [scheduled],
  );
  expect(result.rows).toEqual([{ kind: 'daily' }, { kind: 'weekly' }]);
});
