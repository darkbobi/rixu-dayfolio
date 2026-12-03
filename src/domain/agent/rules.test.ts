import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { applyAgentProposals, describeAgentAction } from './executor';
import { AgentActionSchema } from './schemas';
import { GenerationRuleDraftSchema, GenerationRuleListSchema, GenerationRuleSchema, RuleUpdateSchema } from './rules';

const draft = { name: '健身卡', trigger: '训练时', presetName: '夜航', defaultPileName: '运动',
  bodyTemplate: '动作\n时长', defaultPlace: '公园', defaultMood: '期待', instructions: '先热身', enabled: true };
const rule = { ...draft, id: randomUUID(), updatedAt: new Date().toISOString() };
it('校验名称、时间、字段边界和嵌套外观', () => {
  expect(GenerationRuleSchema.parse(rule)).toEqual(rule);
  for (const patch of [{ id:'错' }, {updatedAt:'今天'}, {name:' '}, {trigger:' '.repeat(3)}, {name:'卡'.repeat(25)},
    {instructions:'卡'.repeat(301)}, {enabled:'是'}, {unknown:1}, {look:{theme:'blue',pattern:'orbit',extra:true}}])
    expect(GenerationRuleSchema.safeParse({...rule,...patch}).success).toBe(false);
  expect(GenerationRuleDraftSchema.safeParse(rule).success).toBe(false);
  expect(RuleUpdateSchema.safeParse({}).success).toBe(false);
});
it('每个账号最多三十条', () => {
  const rules = Array.from({length:30}, () => ({...rule,id:randomUUID()}));
  expect(GenerationRuleListSchema.safeParse(rules).success).toBe(true);
  expect(GenerationRuleListSchema.safeParse([...rules,rule]).success).toBe(false);
});
it('规则提案在确认前展示生成偏好，不进入卡片执行器', () => {
  const action = AgentActionSchema.parse({type:'upsert_generation_rule', rule:draft});
  const description = describeAgentAction(action, []);
  expect(description).toMatchObject({ kind: '新建云端规则', title: draft.name });
  for (const value of [draft.trigger,draft.defaultPileName,draft.bodyTemplate,draft.instructions,draft.presetName])
    expect(description.detail).toContain(value);
  expect(describeAgentAction({type:'delete_generation_rule',ruleId:rule.id},[],[rule])).toEqual({ kind: '删除云端规则', title: '健身卡' });
  expect(applyAgentProposals([],[],[action],Date.now(),randomUUID)).toMatchObject({records:[],appliedCount:0});
});
