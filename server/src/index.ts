import { randomBytes, randomUUID } from 'node:crypto';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { bodyLimit } from 'hono/body-limit';
import pg from 'pg';
import { z } from 'zod';
import {
  AccountSchema,
  CredentialsSchema,
  RegistrationSchema,
  SessionSchema,
  SyncRequestSchema,
  ErrorSchema,
  HealthSchema,
} from '../../src/domain/sync';
import { inboxRoutes } from './inbox';
import { reviewRoutes, startReviewScheduler, type ReviewDependencies } from './reviews';
import { loadRules, ruleRoutes } from './rules';
import { AgentConfig, agentRoutes } from './agent';
import { agentQuota, ddl, synchronize } from './database';
import { digest, hashPassword, verifyPassword } from './auth';

const env = z
  .object({
    DATABASE_URL: z.string().optional(),
    PGHOST: z.string().optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    STATIC_DIR: z.string().default('../out'),
    CORS_ORIGIN: z.string().url().optional(),
    INVITE_CODE: z.string().optional(),
    COOKIE_SECURE: z.enum(['true', 'false']).optional(),
    REVIEW_SCHEDULER_ENABLED: z.enum(['true','false']).default('true'),
    NODE_ENV: z.string().optional(),
  })
  .parse(process.env);
const pool = new pg.Pool({ connectionString: env.DATABASE_URL });
const app = new Hono();
const cookie = 'dayfolio_session';
const cookieOptions = {
  path: '/',
  httpOnly: true,
  sameSite: 'Lax' as const,
  secure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : env.NODE_ENV === 'production',
};
const lifetime = 30 * 86400;
app.onError((error, c) => {
  if (error instanceof HTTPException)
    return c.json(ErrorSchema.parse({ error: error.message }), error.status);
  if (error instanceof SyntaxError || error instanceof z.ZodError)
    return c.json(ErrorSchema.parse({ error: '提交的数据格式有误，请检查后重试。' }), 400);
  console.error('请求处理失败', error.name);
  return c.json(ErrorSchema.parse({ error: '服务暂时不可用，请稍后重试。' }), 500);
});
if (env.CORS_ORIGIN)
  app.use(
    '/api/*',
    cors({
      origin: env.CORS_ORIGIN,
      credentials: true,
      allowHeaders: ['Content-Type', 'X-Dayfolio-Account'],
    }),
  );
app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (['POST', 'PUT'].includes(c.req.method) && c.req.header('content-type')?.split(';')[0] !== 'application/json')
    throw new HTTPException(415, { message: '请使用 JSON 格式。' });
  await next();
});
app.use(
  '/api/*',
  bodyLimit({
    maxSize: 16 * 1024 * 1024,
    onError: (c) => c.json(ErrorSchema.parse({ error: '本次同步数据过大。' }), 413),
  }),
);
app.get('/api/health', async (c) => {
  try {
    await pool.query('SELECT 1');
    return c.json(HealthSchema.parse({ database: 'connected' }));
  } catch {
    return c.json(HealthSchema.parse({ database: 'unavailable' }), 503);
  }
});
async function current(token?: string) {
  if (!token) return null;
  const result = await pool.query(
    `SELECT u.id,u.username FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE token_hash=$1 AND expires_at>now()`,
    [digest(token)],
  );
  return result.rows.length ? AccountSchema.parse(result.rows[0]) : null;
}
app.get('/api/auth/me', async (c) =>
  c.json(SessionSchema.parse({ user: await current(getCookie(c, cookie)) })),
);
for (const mode of ['login', 'register'] as const) {
  app.post('/api/auth/' + mode, async (c) => {
    const raw: unknown = await c.req.json();
    const { username, password } = CredentialsSchema.parse(raw);
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      let user;
      if (mode === 'register') {
        const { inviteCode } = RegistrationSchema.parse(raw);
        if (env.INVITE_CODE && inviteCode !== env.INVITE_CODE)
          throw new HTTPException(403, { message: '邀请码不正确。' });
        const result = await db.query(
          `INSERT INTO users(id,username,password_hash) VALUES($1,$2,$3)
        ON CONFLICT(username) DO NOTHING RETURNING id,username`,
          [randomUUID(), username, await hashPassword(password)],
        );
        if (!result.rowCount) throw new HTTPException(409, { message: '这个账号已注册。' });
        user = AccountSchema.parse(result.rows[0]);
      } else {
        const result = await db.query('SELECT id,username,password_hash FROM users WHERE username=$1', [
          username,
        ]);
        const row = result.rows[0];
        if (!row || !(await verifyPassword(password, z.string().parse(row.password_hash))))
          throw new HTTPException(401, { message: '账号或密码不正确。' });
        user = AccountSchema.parse(row);
      }
      const token = randomBytes(32).toString('base64url');
      await db.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)', [
        digest(token),
        user.id,
        new Date(Date.now() + lifetime * 1000),
      ]);
      await db.query('COMMIT');
      setCookie(c, cookie, token, { ...cookieOptions, maxAge: lifetime });
      return c.json(SessionSchema.parse({ user }));
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
  });
}
app.post('/api/auth/logout', async (c) => {
  z.object({})
    .strict()
    .parse(await c.req.json());
  await pool.query('DELETE FROM sessions WHERE token_hash=$1', [digest(getCookie(c, cookie) ?? '')]);
  deleteCookie(c, cookie, cookieOptions);
  return c.json(SessionSchema.parse({ user: null }));
});
app.post('/api/sync', async (c) => {
  const user = await current(getCookie(c, cookie));
  if (!user) throw new HTTPException(401, { message: '请重新登录云端账号。' });
  const expected = c.req.header('X-Dayfolio-Account');
  if (expected && expected !== user.id) throw new HTTPException(409, { message: '当前账号已切换。' });
  const input = SyncRequestSchema.parse(await c.req.json());
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await synchronize(db, user.id, input);
    await db.query('COMMIT');
    return c.json(result);
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
});
const sessionUserId = async (c: Context) => (await current(getCookie(c, cookie)))?.id ?? null;
const reviewDeps: ReviewDependencies = {
  db: pool, userId: sessionUserId, config: AgentConfig.parse(process.env),
  async transaction(work) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const result = await work(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
  },
};
app.route('/api/rules', ruleRoutes(reviewDeps));
app.route('/api/inbox', inboxRoutes(reviewDeps));
app.route('/api/reviews', reviewRoutes(reviewDeps));
app.route('/api/agent', agentRoutes(reviewDeps.config, {
  userId: sessionUserId,
  enabledRules: user => loadRules(pool, user, true),
  quota: (user, reserve, limit) => agentQuota(pool, user, reserve, limit),
}));
app.all('/api/*', (c) => c.json(ErrorSchema.parse({ error: '接口不存在。' }), 404));
app.use('*', serveStatic({ root: env.STATIC_DIR }));
await pool.query(ddl);
const server = serve({ fetch: app.fetch, port: env.PORT });
const stopSchedule = env.REVIEW_SCHEDULER_ENABLED === 'true' ? startReviewScheduler(reviewDeps) : undefined;
process.once('SIGTERM', () => {
  const pending = stopSchedule?.();
  server.close(() => { void Promise.resolve(pending).then(() => pool.end()); });
});
