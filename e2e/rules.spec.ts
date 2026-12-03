import { expect, test } from '@playwright/test';
import { THEMES } from '../src/domain/constants';
import { GenerationRuleDraftSchema, GenerationRuleSchema, RuleUpdateSchema, type GenerationRule } from '../src/domain/agent/rules';

test.use({ serviceWorkers:'block' });
test('生成规则面板和对话共用已确认的云端偏好', async ({page}) => {
  const user = {id:'96a0bd8a-731b-47c9-bcdd-5dc20514007c',username:'测试'};
  const rules: GenerationRule[] = [];
  let writes = 0;
  let failNextUpdate = true;
  await page.addInitScript(user => localStorage.setItem('rixu.cloud.profile', JSON.stringify({slot:user.id,user})),user);
  await page.route('**/api/auth/me', route=>route.fulfill({json:{user}}));
  await page.route('**/api/sync', route=>route.fulfill({json:{since:null,serverTime:new Date().toISOString(),cards:[],presets:[],presetsUpdatedAt:null,events:[]}}));
  await page.route('**/api/agent/status',route=>route.fulfill({json:{available:true}}));
  await page.route('**/api/rules**', async route=>{
    const req = route.request();
    if (req.method() === 'POST') {
      const draft = GenerationRuleDraftSchema.parse(req.postDataJSON());
      rules.push({...draft,id:crypto.randomUUID(),updatedAt:new Date().toISOString()});
      writes++;
    } else if (req.method() === 'PUT') {
      if (failNextUpdate) {
        failNextUpdate = false;
        return route.fulfill({ status: 503, json: { error: '规则暂未保存，请重试。' } });
      }
      const i = rules.findIndex(r=>req.url().endsWith(r.id));
      const patch = RuleUpdateSchema.parse(req.postDataJSON());
      rules[i] = GenerationRuleSchema.parse(Object.fromEntries(Object.entries({...rules[i],...patch}).filter(([,v])=>v!==null)));
      writes++;
    } else if (req.method() === 'DELETE') {
      rules.splice(rules.findIndex(r=>req.url().endsWith(r.id)),1);
      writes++;
    }
    await route.fulfill({json:rules});
  });
  await page.route('**/api/agent/chat',route=>route.fulfill({json:{reply:'请确认规则。',toolTrace:[],proposals:[
    {type:'upsert_generation_rule',rule:{name:'训练卡',trigger:'运动时',enabled:true,presetName:'夜航'}},
    {type:'create_card',title:'训练',deadline:'2099-01-01'}]}}));
  await page.goto('/');
  await page.getByRole('button',{name:'开始使用'}).click();
  await page.getByRole('button',{name:'任务助手'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab',{name:'生成规则'}).click();
  await dialog.getByRole('button',{name:'新建规则'}).click();
  await dialog.getByLabel('规则名称').fill('科研卡');
  page.once('dialog', confirmation => confirmation.dismiss());
  await dialog.getByRole('tab', { name: '对话' }).click();
  await expect(dialog.getByLabel('规则名称')).toHaveValue('科研卡');
  page.once('dialog', confirmation => confirmation.dismiss());
  await page.keyboard.press('Escape');
  await expect(dialog.getByLabel('规则名称')).toHaveValue('科研卡');
  await dialog.getByLabel('适用场景').fill('整理文献');
  await dialog.getByLabel('外观预设').selectOption({label:'草木展签'});
  await dialog.getByRole('button',{name:'保存规则'}).click();
  await expect(dialog.getByText('生成规则已保存。')).toBeVisible();
  const enabled = dialog.getByRole('checkbox', { name: '启用规则「科研卡」' });
  await expect(enabled).toBeChecked();
  const swatch = dialog.locator('.rule-card .rule-swatch');
  const expectedColor = await page.evaluate(hex => {
    const color = document.createElement('span').style;
    color.backgroundColor = hex;
    return color.backgroundColor;
  }, THEMES.sage.light);
  await expect(swatch).toHaveCSS('background-color', expectedColor);
  await enabled.click();
  await expect(dialog.getByText('规则暂未保存，请重试。')).toBeVisible();
  await expect(enabled).toBeChecked();
  await enabled.click();
  await expect(enabled).not.toBeChecked();
  await expect(dialog.getByText('规则已停用。')).toBeVisible();
  expect(rules[0]).toMatchObject({presetName:'草木展签',enabled:false});
  await dialog.getByRole('button',{name:'编辑'}).click();
  await dialog.getByLabel('默认地点').fill('实验室');
  await dialog.getByRole('button',{name:'保存规则'}).click();
  await expect(dialog.getByRole('button',{name:'编辑'})).toBeVisible();
  expect(rules[0]?.defaultPlace).toBe('实验室');
  page.once('dialog',alert=>alert.accept());
  await dialog.getByRole('button',{name:'删除科研卡',exact:true}).click();
  await expect(dialog.getByText('还没有生成规则。')).toBeVisible();
  await dialog.getByRole('tab',{name:'对话'}).click();
  await dialog.getByRole('button',{name:/记住我的生成偏好/}).click();
  await expect(dialog.locator('#prompt')).toBeFocused();
  await expect(dialog.locator('#prompt')).toHaveValue('记住我的生成偏好：');
  await page.keyboard.insertText('运动时用夜航');
  await dialog.getByRole('button',{name:'发送'}).click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(2);
  expect(writes).toBe(4);
  await dialog.getByRole('button',{name:'应用所选（2 项）'}).click();
  await dialog.getByRole('button',{name:'撤销本轮卡片改动'}).click();
  await expect(page.locator('#total')).toHaveText('共 0 张');
  await dialog.getByRole('tab',{name:'生成规则'}).click();
  await expect(dialog.getByRole('heading',{name:'训练卡'})).toBeVisible();
  await dialog.getByRole('tab',{name:'对话'}).click();
  await expect(dialog.getByRole('button',{name:/应用所选/})).toHaveCount(0);
  expect(writes).toBe(5);
});
test('未登录时规则入口保留本地对话',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'任务助手'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab',{name:'生成规则'}).click();
  await expect(dialog.getByText('登录云同步后即可跨设备保存自定义生成规则。')).toBeVisible();
  await dialog.getByRole('tab',{name:'对话'}).click();
  await expect(dialog.getByLabel('本地指令',{exact:true})).toBeVisible();
});
