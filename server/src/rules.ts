import { randomUUID } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import {
  GenerationRuleDraftSchema, GenerationRuleListSchema, GenerationRuleSchema,
  MAX_GENERATION_RULES, RuleUpdateSchema, type GenerationRuleDraft, type RuleUpdate,
} from '../../src/domain/agent/rules';
import type { Database } from './database';

export async function loadRules(db: Database, user: string, enabledOnly = false) {
  const result = await db.query(
    `SELECT rule FROM generation_rules WHERE user_id=$1 ${enabledOnly ? 'AND enabled=true' : ''}
     ORDER BY created_at, id`, [user]);
  return GenerationRuleListSchema.parse(result.rows.map(row => row.rule));
}

type Change = { kind: 'create'; draft: GenerationRuleDraft }
  | { kind: 'update'; id: string; patch: RuleUpdate }
  | { kind: 'delete'; id: string };

async function changeRule(db: Database, user: string, change: Change) {
  // Serialize the count and name checks with the write, including concurrent API instances.
  await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
  const rules = await loadRules(db, user);
  const existing = change.kind === 'create' ? undefined : rules.find(rule => rule.id === change.id);
  if (change.kind !== 'create' && !existing)
    throw new HTTPException(404, { message: '找不到这条生成规则，请刷新列表。' });
  if (change.kind === 'delete') {
    await db.query('DELETE FROM generation_rules WHERE user_id=$1 AND id=$2', [user, change.id]);
  } else {
    if (change.kind === 'create' && rules.length >= MAX_GENERATION_RULES)
      throw new HTTPException(409, { message: '最多可保存三十条生成规则。' });
    const fields = change.kind === 'create' ? change.draft : { ...existing, ...change.patch };
    const rule = GenerationRuleSchema.parse({
      ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null)),
      id: existing?.id ?? randomUUID(), updatedAt: new Date().toISOString(),
    });
    if (rules.some(other => other.name === rule.name && other.id !== rule.id))
      throw new HTTPException(409, { message: '这个规则名称已被使用，请换一个。' });
    await db.query(
      `INSERT INTO generation_rules(user_id,id,rule,enabled) VALUES($1,$2,$3,$4)
       ON CONFLICT(user_id,id) DO UPDATE SET rule=excluded.rule, enabled=excluded.enabled`,
      [user, rule.id, JSON.stringify(rule), rule.enabled]);
  }
  return loadRules(db, user);
}

interface Dependencies {
  db: Database;
  userId(c: Context): Promise<string | null>;
  transaction<T>(work: (db: Database) => Promise<T>): Promise<T>;
}
export function ruleRoutes(deps: Dependencies) {
  const routes = new Hono<{ Variables: { user: string } }>();
  routes.use('*', async (c, next) => {
    const user = await deps.userId(c);
    if (!user) throw new HTTPException(401, { message: '请登录云同步后管理生成规则。' });
    const expected = c.req.header('X-Dayfolio-Account');
    if (expected && expected !== user) throw new HTTPException(409, { message: '当前账号已切换。' });
    c.set('user', user);
    await next();
  });
  routes.get('/', async c => c.json(await loadRules(deps.db, c.get('user'))));
  routes.post('/', async c => {
    const draft = GenerationRuleDraftSchema.parse(await c.req.json());
    return c.json(await deps.transaction(db => changeRule(db, c.get('user'), { kind: 'create', draft })), 201);
  });
  routes.put('/:id', async c => {
    const id = z.uuid().parse(c.req.param('id'));
    const patch = RuleUpdateSchema.parse(await c.req.json());
    return c.json(await deps.transaction(db => changeRule(db, c.get('user'), { kind: 'update', id, patch })));
  });
  routes.delete('/:id', async c => {
    const id = z.uuid().parse(c.req.param('id'));
    return c.json(await deps.transaction(db => changeRule(db, c.get('user'), { kind: 'delete', id })));
  });
  return routes;
}
