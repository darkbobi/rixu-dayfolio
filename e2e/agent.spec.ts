import { expect, test } from '@playwright/test';
import { z } from 'zod';
import { CardEventSchema, SyncRequestSchema, type CardEvent } from '../src/domain/sync';

test.use({ serviceWorkers: 'block' });
test('勾选提案后才改动，撤销也进入本机同步记录', async ({ page }) => {
  const user = { id: '96a0bd8a-731b-47c9-bcdd-5dc20514007c', username:'测试' };
  await page.addInitScript(user => {
    localStorage.setItem('rixu.cloud.profile', JSON.stringify({ slot: user.id, user }));
  }, user);
  await page.route('**/api/auth/me', route => route.fulfill({ json:{ user } }));
  const receivedEvents: CardEvent[] = [];
  await page.route('**/api/sync', route => {
    receivedEvents.push(...SyncRequestSchema.parse(route.request().postDataJSON()).events);
    return route.fulfill({ json:{ since:null, serverTime:new Date().toISOString(),
      cards:[],presets:[],presetsUpdatedAt:null,events:[] } });
  });
  await page.route('**/api/agent/status', route => route.fulfill({ json:{ available:true, remainingToday:10 } }));
  let sends = 0;
  await page.route('**/api/agent/chat/stream', route => { sends++; return route.fulfill({ contentType:'text/event-stream',body:
    'event: status\ndata: {"text":"正在检查排期"}\n\nevent: delta\ndata: {"text":"请确认"}\n\nevent: done\ndata: '+
    JSON.stringify({reply:'请确认这两项安排。',toolTrace:['已检查时间冲突'],proposals:['读书','散步'].map(title=>({type:'create_card',title,deadline:'2099-12-01'}))})+'\n\n' }); });
  await page.goto('/');
  await page.getByRole('button', {name:'开始使用'}).click();
  await page.getByRole('button', {name:'任务助手'}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText('智能助手');
  const input = dialog.locator('#prompt');
  await input.fill('安排读书');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
  await input.press('Shift+Enter');
  await expect(input).toHaveValue('安排读书\n');
  expect(sends).toBe(0);
  await page.keyboard.insertText('和散步');
  await input.press('Enter');
  await expect(dialog.getByRole('checkbox')).toHaveCount(2);
  await expect(page.locator('#total')).toHaveText('共 0 张');
  await dialog.getByRole('checkbox',{name:/散步/}).uncheck();
  await dialog.getByRole('button',{name:'应用所选（1 项）'}).click();
  await expect(page.locator('#total')).toHaveText('共 1 张');
  await dialog.getByRole('button',{name:'撤销本轮改动'}).click();
  await expect(page.locator('#total')).toHaveText('共 0 张');
  await expect(dialog.getByText('已撤销本轮改动')).toBeVisible();
  const stored = await page.evaluate(id => localStorage.getItem('rixu.cloud.workspace.' + id), user.id);
  const local = z.object({ pendingEvents: z.array(CardEventSchema) }).parse(JSON.parse(stored ?? 'null'));
  const events = [...local.pendingEvents, ...receivedEvents];
  expect(events.filter(event => event.title === '读书').map(event => event.type)).toEqual(expect.arrayContaining(['created', 'deleted']));
  expect(events.some(event => event.title === '散步')).toBe(false);
  await expect(dialog.getByText('卡片改动已撤销')).toBeVisible();
  expect(sends).toBe(1);
  await dialog.getByRole('button', { name: '清空对话' }).click();
  await expect(dialog.getByRole('log')).toBeEmpty();
  await expect(dialog.getByText('想怎样安排手上的卡片？')).toBeVisible();
  await dialog.getByRole('button', { name: '今天怎么安排更顺手' }).click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(2);
  expect(sends).toBe(2);
});
test('游客可离线使用本地指令', async ({page, context}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'任务助手'}).click();
  await context.setOffline(true);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText('本地指令');
  await dialog.getByText('查看支持的本地指令').click();
  await expect(dialog.getByText('改正文 任务名 为 新正文')).toBeVisible();
  await dialog.getByLabel('任务日期').fill('2099-04-05');
  await expect(dialog.getByRole('log')).toContainText('2099-04-05');
  await dialog.locator('#prompt').fill('新增 14:00 离线整理');
  await dialog.getByRole('button',{name:'执行'}).click();
  await expect(dialog.getByText(/已新建「离线整理」/)).toBeVisible();
});

test('四个标签支持键盘导航，弹窗和工具栏适应视口', async ({ page, viewport }) => {
  await page.goto('/');
  const opener = page.getByRole('button', { name: '任务助手' });
  await opener.click();
  const dialog = page.getByRole('dialog');
  const tablist = dialog.getByRole('tablist');
  await expect(tablist.getByRole('tab')).toHaveCount(4);
  const chat = tablist.getByRole('tab', { name: '对话' });
  await chat.focus();
  for (const name of ['对话', '复盘', '生成规则', '快捷收件箱']) {
    const active = tablist.getByRole('tab', { selected: true });
    await expect(active).toHaveText(name);
    await expect(active).toBeFocused();
    const panel = dialog.getByRole('tabpanel', { name, exact: true });
    await expect(panel).toBeVisible();
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await dialog.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    await active.press('ArrowRight');
  }
  await expect(chat).toBeFocused();
  await chat.press('ArrowLeft');
  await expect(tablist.getByRole('tab', { name: '快捷收件箱' })).toBeFocused();
  await page.keyboard.press('Home');
  await expect(chat).toBeFocused();
  const bounds = await dialog.boundingBox();
  if (viewport && viewport.width <= 640) {
    expect(bounds?.width).toBe(viewport.width);
    expect(bounds?.height).toBe(viewport.height);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  for (const name of ['操作说明与数据管理', '外观预设', '云同步']) {
    const trigger = page.getByRole('button', { name, exact: true });
    await trigger.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
  const tools = page.getByRole('navigation', { name: '工作台工具' }).getByRole('button');
  const rects = await tools.evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().toJSON()));
  const first = rects[0];
  expect(first).toBeDefined();
  for (const rect of rects) {
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(viewport?.width ?? 1280);
    expect(rect.height).toBeGreaterThanOrEqual(36);
    expect(rect.y + rect.height / 2).toBeCloseTo(first.y + first.height / 2, 0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('流式回复跟随底部，翻看历史时保留位置', async ({ page }) => {
  const user = { id: '96a0bd8a-731b-47c9-bcdd-5dc20514007c', username: '流式测试' };
  await page.addInitScript(user => {
    localStorage.setItem('rixu.cloud.profile', JSON.stringify({ slot: user.id, user }));
    const nativeFetch = window.fetch;
    window.fetch = async (input, init) => {
      if (!String(input).endsWith('/api/agent/chat/stream')) return nativeFetch(input, init);
      const encoder = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          const push = (event: string, payload: object) =>
            controller.enqueue(encoder.encode('event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n'));
          const first = Array.from({length: 60}, (_, i) => '- 第 ' + (i + 1) + ' 张卡').join('\n');
          push('status', { text: '正在梳理卡片' });
          push('delta', { text: first });
          window.addEventListener('next-chunk', () => push('delta', { text: '\n- 继续整理' }), { once: true });
          window.addEventListener('finish-stream', () => {
            push('done', { reply: first + '\n- 整理完成', proposals: [], toolTrace: [] });
            controller.close();
          }, { once: true });
        },
      });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    };
  }, user);
  await page.route('**/api/auth/me', r => r.fulfill({ json: { user } }));
  await page.route('**/api/sync', r => r.fulfill({ json: { since:null, serverTime:new Date().toISOString(),
    cards:[],presets:[],presetsUpdatedAt:null,events:[] } }));
  await page.route('**/api/agent/status', r => r.fulfill({ json: { available: true } }));
  await page.goto('/');
  await page.getByRole('button', { name: '任务助手' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '今天怎么安排更顺手' }).click();
  const log = dialog.locator('#conversation');
  const gap = () => log.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight);
  await expect(dialog.getByText('第 60 张卡', { exact: true })).toBeInViewport();
  await expect.poll(gap).toBeLessThanOrEqual(2);
  await log.evaluate(el => { el.scrollTop = 30; });
  const back = dialog.getByRole('button', { name: /回到底部/ });
  await expect(back).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('next-chunk')));
  await expect(log.getByText('继续整理', { exact: true })).toBeAttached();
  expect(await log.evaluate(el => el.scrollTop)).toBe(30);
  await back.click();
  await expect.poll(gap).toBeLessThanOrEqual(2);
  await page.evaluate(() => window.dispatchEvent(new Event('finish-stream')));
  await expect(log.getByText('整理完成')).toBeInViewport();
  await expect(dialog.getByRole('button', { name: '发送' })).toBeInViewport();
  await page.keyboard.press('Escape');
  await page.context().setOffline(true);
  const status = page.getByRole('button', { name: '离线待同步' });
  await expect(status).toBeInViewport();
  const nav = page.getByRole('navigation', { name: '工作台工具' });
  expect(await nav.evaluate(el => el.getBoundingClientRect().right <= innerWidth)).toBe(true);
  expect(await status.locator('span').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});
