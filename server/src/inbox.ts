import { randomBytes, randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import {
  InboxCaptureRequestSchema,
  InboxCaptureResponseSchema,
  InboxTokenSchema,
  InboxTokenStatusSchema,
  RotatedTokenSchema,
} from '../../src/domain/agent/inbox';
import { writeTools } from '../../src/domain/agent/schemas';
import { applyAgentProposals } from '../../src/domain/agent/executor';
import { localReviewTime } from '../../src/domain/agent/reviews';
import { buildWorkspaceContext } from '../../src/domain/agent/tools';
import { initialPresets, LookLibrarySchema } from '../../src/domain/lookPresets';
import { TaskCardSchema } from '../../src/domain/schemas';
import { diffCardEvents } from '../../src/domain/sync';
import { agentQuota, synchronize, type Database } from './database';
import type { ReviewDependencies } from './reviews';
import { loadRules } from './rules';
import { digest } from './auth';

const allowed = z.discriminatedUnion('type', [
  writeTools.create_card.safeExtend({ type: z.literal('create_card') }),
  writeTools.create_deck.extend({ type: z.literal('create_deck') }),
]);
const plan = z.strictObject({ actions: z.array(allowed).min(1).max(5) });
const empty = { generated: false, createdAt: null, lastUsedAt: null };
const denied = () => new HTTPException(401, { message: '收件箱令牌无效或已吊销。' });
async function workspace(db: Database, user: string) {
  const rows = await db.query('SELECT data FROM cards WHERE user_id=$1 ORDER BY id', [user]);
  const library = await db.query('SELECT presets FROM user_presets WHERE user_id=$1', [user]);
  return {
    cards: z.array(TaskCardSchema).parse(rows.rows.map((r) => r.data)),
    presets: LookLibrarySchema.parse(library.rows[0]?.presets ?? initialPresets),
  };
}
export function inboxRoutes(deps: ReviewDependencies) {
  const app = new Hono<{ Variables: { user: string } }>();
  app.use('/token/*', async (c, next) => {
    const user = await deps.userId(c);
    if (!user) throw new HTTPException(401, { message: '请先登录云同步。' });
    const expected = c.req.header('X-Dayfolio-Account');
    if (expected && expected !== user) throw new HTTPException(409, { message: '当前账号已切换。' });
    c.set('user', user);
    await next();
  });
  app.get('/token', async (c) => {
    const result = await deps.db.query('SELECT created_at,last_used_at FROM inbox_tokens WHERE user_id=$1', [
      c.get('user'),
    ]);
    const row = result.rows[0];
    return c.json(
      InboxTokenStatusSchema.parse(
        row
          ? {
              generated: true,
              createdAt: z.date().parse(row.created_at).toISOString(),
              lastUsedAt: z.date().nullable().parse(row.last_used_at)?.toISOString() ?? null,
            }
          : empty,
      ),
    );
  });
  app.post('/token/rotate', async (c) => {
    z.strictObject({}).parse(await c.req.json());
    const token = 'rx_inbox_' + randomBytes(32).toString('base64url');
    const result = await deps.db.query(
      `INSERT INTO inbox_tokens(user_id,token_hash) VALUES($1,$2)
      ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,created_at=now(),last_used_at=null RETURNING created_at`,
      [c.get('user'), digest(token)],
    );
    return c.json(
      RotatedTokenSchema.parse({
        generated: true,
        createdAt: z.date().parse(result.rows[0]?.created_at).toISOString(),
        lastUsedAt: null,
        token,
      }),
    );
  });
  app.delete('/token', async (c) => {
    await deps.db.query('DELETE FROM inbox_tokens WHERE user_id=$1', [c.get('user')]);
    return c.json(InboxTokenStatusSchema.parse(empty));
  });
  app.post('/', async (c) => {
    const match = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '');
    const token = InboxTokenSchema.safeParse(match?.[1]);
    if (!token.success) throw denied();
    const hash = digest(token.data);
    const lookup = await deps.db.query('SELECT user_id FROM inbox_tokens WHERE token_hash=$1', [hash]);
    if (!lookup.rows.length) throw denied();
    const user = z.uuid().parse(lookup.rows[0]?.user_id);
    const input = InboxCaptureRequestSchema.parse(await c.req.json());
    const reserved = await deps.db.query(
      `UPDATE inbox_tokens SET last_used_at=clock_timestamp() WHERE token_hash=$1
      AND (last_used_at IS NULL OR last_used_at<=clock_timestamp()-interval '1 second') RETURNING user_id`,
      [hash],
    );
    if (!reserved.rows.length) throw new HTTPException(429, { message: '收件太快了，请稍后重试。' });
    const now = (deps.now ?? Date.now)(),
      local = localReviewTime(now, input.timezone ?? 'Asia/Shanghai');
    const day = input.defaultDay ?? local.slice(0, 10),
      wall = Date.parse(local);
    let actions: z.infer<typeof allowed>[] = [
      {
        type: 'create_card',
        title: input.text.slice(0, 100).replace(/[\uD800-\uDBFF]$/u, ''),
        body: input.text,
        deadline: day,
      },
    ];
    if ((await agentQuota(deps.db, user, true, deps.config.LLM_MAX_DAILY_REQUESTS)) < 0)
      throw new HTTPException(429, { message: '今日收件额度已用完。' });
    if (deps.config.LLM_API_KEY) {
      const { cards, presets } = await workspace(deps.db, user);
      const rules = await loadRules(deps.db, user, true);
      try {
        const r = await (deps.fetcher ?? fetch)(
          deps.config.LLM_BASE_URL.replace(/\/+$/, '') + '/chat/completions',
          {
            method: 'POST',
            headers: {
              Authorization: 'Bearer ' + deps.config.LLM_API_KEY,
              'Content-Type': 'application/json',
            },
            signal: AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(deps.config.LLM_TIMEOUT_MS)]),
            body: JSON.stringify({
              model: deps.config.LLM_MODEL,
              response_format: { type: 'json_object' },
              messages: [
                {
                  role: 'system',
                  content:
                    '将用户输入整理为新卡或卡摞。按用户当地时间理解相对日期，未指定日期时用默认日。匹配启用的生成规则。仅返回符合此结构的 JSON：' +
                    JSON.stringify(z.toJSONSchema(plan, { io: 'input' })),
                },
                {
                  role: 'user',
                  content: JSON.stringify({
                    text: input.text,
                    local,
                    day,
                    rules,
                    workspace: buildWorkspaceContext(cards, presets, wall, now),
                  }),
                },
              ],
            }),
          },
        );
        if (!r.ok) throw new Error();
        const envelope = z
          .object({
            choices: z.array(z.object({ message: z.object({ content: z.string().max(100000) }) })).min(1),
          })
          .parse(await r.json());
        actions = plan.parse(JSON.parse(envelope.choices[0]?.message.content ?? '')).actions;
      } catch {
        throw new HTTPException(502, { message: '未能整理这段文字，请稍后重试。' });
      }
    }
    return c.json(
      await deps.transaction(async (db) => {
        await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
        const valid = await db.query(
          'SELECT user_id FROM inbox_tokens WHERE user_id=$1 AND token_hash=$2 FOR SHARE',
          [user, hash],
        );
        if (!valid.rows.length) throw denied();
        const { cards, presets } = await workspace(db, user);
        const result = applyAgentProposals(cards, presets, actions, wall, randomUUID);
        if (result.errors.length)
          throw new HTTPException(422, { message: '卡片内容未能保存，请检查日期或外观预设。' });
        const ids = new Set(cards.map((card) => card.id)),
          at = new Date(now).toISOString();
        const added = result.records
          .filter((card) => !ids.has(card.id))
          .map((card) => ({ ...card, createdAt: at, updatedAt: at }));
        await synchronize(db, user, {
          since: at,
          cards: added,
          events: diffCardEvents([], added, now),
          presets: [],
          presetsUpdatedAt: null,
        });
        return InboxCaptureResponseSchema.parse({
          cards: added.map(({ id, title, start, deadline }) => ({ id, title, start, deadline })),
          message: '已收下 ' + added.length + ' 张卡片。',
        });
      }),
    );
  });
  return app;
}
