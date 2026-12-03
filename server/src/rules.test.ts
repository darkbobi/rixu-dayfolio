import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import { HTTPException } from 'hono/http-exception';
import { ddl } from './database';
import { loadRules, ruleRoutes } from './rules';
import { GenerationRuleListSchema } from '../../src/domain/agent/rules';

const db = new PGlite();
const first = randomUUID(), second = randomUUID(), limited = randomUUID();
const app = ruleRoutes({ db, userId: async c => c.req.header('test-session') ?? null,
  transaction: work => db.transaction(tx => work(tx)) });
app.onError((e,c) => c.text(e.message,e instanceof HTTPException ? e.status : e instanceof z.ZodError ? 400 : 500));
const draft = {name:'读书卡', trigger:'阅读时', enabled:true, defaultPlace:'书房'};
function call(user: string | null, method: string, path = '/', body?: unknown) {
  return app.request(path, {method, headers:{'Content-Type':'application/json', ...(user ? {'test-session':user} : {})},
    body:body === undefined ? undefined : JSON.stringify(body)});
}
beforeAll(async () => {
  await db.exec(ddl);
  for (const user of [first,second,limited]) await db.query("INSERT INTO users(id,username,password_hash) VALUES($1,$2,'x')",[user,user]);
}, 30000);
afterAll(() => db.close());

it('全部接口验证会话', async () => {
  for (const method of ['GET','POST','PUT','DELETE'])
    expect((await call(null,method,method === 'PUT' || method === 'DELETE' ? '/' + randomUUID() : '/')).status).toBe(401);
});
it('按账号增删改查、去重、启停与清除可选默认值', async () => {
  const response = await call(first,'POST','/',draft);
  expect(response.status).toBe(201);
  const [rule] = GenerationRuleListSchema.parse(await response.json());
  if (!rule) throw new Error('缺少已建规则');
  const path = '/' + rule.id;
  expect(await (await call(second,'GET')).json()).toEqual([]);
  expect((await call(second,'PUT',path,{enabled:false})).status).toBe(404);
  expect((await call(second,'DELETE',path)).status).toBe(404);
  expect((await call(second,'POST','/',draft)).status).toBe(201);
  expect((await call(first,'POST','/',{...draft,name:' 读书卡 '})).status).toBe(409);
  expect((await call(first,'POST','/',{...draft,user_id:second})).status).toBe(400);
  const patch = await call(first,'PUT',path,{name:'文献卡', enabled:false, defaultPlace:null});
  const [updated] = GenerationRuleListSchema.parse(await patch.json());
  expect(updated).toMatchObject({id:rule.id,name:'文献卡',trigger:draft.trigger,enabled:false});
  expect(updated).not.toHaveProperty('defaultPlace');
  expect(await loadRules(db,first,true)).toEqual([]);
  expect(await loadRules(db,second,true)).toHaveLength(1);
  expect(await (await call(first,'DELETE',path)).json()).toEqual([]);
  expect((await call(first,'DELETE',path)).status).toBe(404);
});
it('并发新增守住三十条上限，已满时可编辑', async () => {
  for (let i=0;i<29;i++) expect((await call(limited,'POST','/',{...draft,name:'规则'+i})).status).toBe(201);
  const writes = await Promise.all(['甲','乙'].map(name => call(limited,'POST','/',{...draft,name})));
  expect(writes.map(r=>r.status).sort()).toEqual([201,409]);
  const all = GenerationRuleListSchema.parse(await (await call(limited,'GET')).json());
  expect(all).toHaveLength(30);
  expect(all[0]?.name).toBe('规则0');
  expect((await call(limited,'PUT','/'+all[0]?.id,{enabled:false})).status).toBe(200);
});
