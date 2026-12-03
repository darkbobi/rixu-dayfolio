import { expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { readEvents } from '../../src/lib/eventStream';
import { loadRules } from './rules';
import { agentQuota, ddl } from './database';
import { AgentConfig, agentRoutes } from './agent';
import { upsertCard } from '../../src/domain/cards';
import { AgentChatResponseSchema } from '../../src/domain/agent/schemas';

const card = upsertCard([], null, {title:'读书', deadline:'2026-12-01', body:'私密正文'}).card;
const input = {messages:[{role:'user',content:'整理读书卡'}], scopeDay:'2026-12-01',
  clientTime:'2026-12-01T10:00:00+08:00', cards:[card], presets:[]};
const post = {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(input)};
function message(name?: string, args?: unknown) {
  return Response.json({choices:[{message:{role:'assistant',content:name ? null : '请确认提案。',
    tool_calls:name ? [{id:randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}] : undefined}}]});
}
function setup(user: string | null, key: string = randomUUID(), remaining = 10) {
  const fetcher = vi.fn<typeof fetch>();
  const routes = agentRoutes(AgentConfig.parse({LLM_API_KEY:key}), {userId:async()=>user, enabledRules:async()=>[],
    quota:async(_,reserve)=>reserve ? --remaining : remaining, fetcher});
  return {routes,fetcher};
}
it('鉴权、缺少密钥降级、今日限额', async () => {
  expect((await setup(null).routes.request('/chat',post)).status).toBe(401);
  const {routes,fetcher} = setup('user','');
  expect(await (await routes.request('/status')).json()).toEqual({available:false});
  expect((await routes.request('/chat',post)).status).toBe(503);
  expect((await setup('user',randomUUID(),0).routes.request('/chat',post)).status).toBe(429);
  expect(fetcher).not.toHaveBeenCalled();
});
it('先检索，再纠正非法工具参数，最后返回待确认更新', async () => {
  const {routes,fetcher} = setup('user');
  fetcher.mockResolvedValueOnce(message('list_cards',{keyword:'读书'}))
    .mockResolvedValueOnce(message('update_card',{cardId:card.id, changes:{title:''}}))
    .mockResolvedValueOnce(message('update_card',{cardId:card.id, changes:{title:'精读'}}))
    .mockResolvedValueOnce(message());
  const response = await routes.request('/chat',post);
  expect(response.status).toBe(200);
  const result = AgentChatResponseSchema.parse(await response.json());
  expect(result.proposals).toEqual([{type:'update_card',cardId:card.id,changes:{title:'精读'}}]);
  expect(fetcher.mock.calls[0]?.[1]?.body).not.toContain(card.body);
  expect(fetcher.mock.calls[1]?.[1]?.body).toContain('tool_call_id');
  expect(fetcher.mock.calls[2]?.[1]?.body).toContain('changes.title');
  expect(card.title).toBe('读书');
});
it('最多请求五次模型', async () => {
  const {routes,fetcher} = setup('user');
  fetcher.mockImplementation(async () => message('list_cards',{}));
  const response = await routes.request('/chat',post);
  expect(AgentChatResponseSchema.parse(await response.json()).reply).toContain('上限');
  expect(fetcher).toHaveBeenCalledTimes(5);
});
it('对话从库中读取本账号启用的规则，记忆偏好只产出提案', async () => {
  const db = new PGlite();
  const user = randomUUID(), other = randomUUID();
  const draft = { name:'健身卡', trigger:'运动时', enabled:true, presetName:'夜航', defaultPileName:'训练' };
  try {
    await db.exec(ddl);
    for (const owner of [user, other]) await db.query("INSERT INTO users(id,username,password_hash) VALUES($1,$2,'x')",[owner,owner]);
    for (const [owner, name, enabled] of [[user,'正在使用的规则',true],[user,'停用的规则',false],[other,'另一个账号的规则',true]] as const) {
      const rule = {...draft,name,enabled,id:randomUUID(),updatedAt:new Date().toISOString()};
      await db.query('INSERT INTO generation_rules(user_id,id,rule,enabled) VALUES($1,$2,$3,$4)',[owner,rule.id,JSON.stringify(rule),enabled]);
    }
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(message('upsert_generation_rule',{rule:draft}))
      .mockResolvedValueOnce(message());
    const routes = agentRoutes(AgentConfig.parse({LLM_API_KEY:randomUUID()}),{userId:async()=>user,
      quota:async()=>10,enabledRules:id=>loadRules(db,id,true),fetcher});
    const response = await routes.request('/chat',{...post,body:JSON.stringify({...input,messages:[{role:'user',content:'记住我的运动偏好'}]})});
    expect(AgentChatResponseSchema.parse(await response.json()).proposals).toEqual([{type:'upsert_generation_rule',rule:draft}]);
    const sent = fetcher.mock.calls[0]?.[1]?.body;
    expect(sent).toContain('正在使用的规则');
    expect(sent).not.toContain('停用的规则');
    expect(sent).not.toContain('另一个账号的规则');
    expect(await loadRules(db,user)).toHaveLength(2);
  } finally { await db.close(); }
},30000);
it('流式路径实时报告工具、拼接文本，只在 done 交付提案',async()=>{
  const {routes,fetcher}=setup('user');
  const stream=(deltas:unknown[])=>new Response(deltas.map(delta=>'data: '+JSON.stringify({choices:[{delta}]})+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
  fetcher.mockResolvedValueOnce(stream([{tool_calls:[{index:0,id:'call',function:{name:'complete_card',arguments:'{"cardId":'}}]},
    {tool_calls:[{index:0,function:{arguments:JSON.stringify(card.id)+'}'}}]}]));
  fetcher.mockResolvedValueOnce(stream([{content:'请'},{content:'确认。'}]));
  const res=await routes.request('/chat/stream',post);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  if(!res.body) throw new Error();
  const events=[];
  for await(const frame of readEvents(res.body,new AbortController().signal)) events.push(frame);
  expect(events.filter(e=>e.event==='delta').map(e=>JSON.parse(e.data))).toEqual([{text:'请'},{text:'确认。'}]);
  expect(events.some(e=>e.event==='status' && e.data.includes('已加入待确认提案'))).toBe(true);
  expect(events.at(-1)?.event).toBe('done');
  expect(AgentChatResponseSchema.parse(JSON.parse(events.at(-1)?.data ?? '')).proposals).toEqual([{type:'complete_card',cardId:card.id}]);
  expect(fetcher.mock.calls[0]?.[1]?.body).toContain('"stream":true');
});
it('不支持流式时退回完整回复，上游失败或取消不交付提案',async()=>{
  const {routes,fetcher}=setup('user');
  fetcher.mockResolvedValueOnce(new Response('',{status:415})).mockResolvedValueOnce(message());
  expect(await (await routes.request('/chat/stream',post)).text()).toContain('event: delta');
  fetcher.mockRejectedValueOnce(new Error());
  const failed=await (await routes.request('/chat/stream',post)).text();
  expect(failed).toContain('event: error');expect(failed).not.toContain('event: done');
  const abort=new AbortController();
  let started!:()=>void;
  const ready=new Promise<void>(resolve=>{started=resolve;});
  fetcher.mockImplementationOnce(async(_,options)=>{
    started();
    return new Promise<Response>((_,reject)=>options?.signal?.addEventListener('abort',()=>reject(new Error()),{once:true}));
  });
  const response=await routes.request('/chat/stream',{...post,signal:abort.signal});
  const reading=response.text();
  await ready;abort.abort();
  expect(await reading).not.toContain('event: done');
});
it('数据库额度按账号原子预留并跨日恢复', async () => {
  const db = new PGlite();
  try {
    await db.exec(ddl);
    const a = randomUUID(), b = randomUUID();
    for (const user of [a,b]) await db.query("INSERT INTO users(id,username,password_hash) VALUES($1,$2,'x')",[user,user]);
    expect(await Promise.all([agentQuota(db,a,true,1),agentQuota(db,a,true,1)])).toEqual([0,-1]);
    expect(await agentQuota(db,b,false,1)).toBe(1);
    await db.query("UPDATE agent_daily_usage SET day=day-1 WHERE user_id=$1",[a]);
    expect(await agentQuota(db,a,true,1)).toBe(0);
  } finally { await db.close(); }
},30000);
