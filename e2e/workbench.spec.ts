import { test as base, expect, type Locator, type Page } from '@playwright/test';

const test = base.extend({
  page: async ({ page }, runTest) => {
    const errors: string[] = [];
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', error => errors.push(error.stack ?? error.message));
    await runTest(page);
    expect(errors, '浏览器控制台与未捕获异常').toEqual([]);
  },
});

async function createCard(page: Page, title: string, date: string) {
  await page.getByRole('button', { name: '新建卡片', exact: true }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('任务名').fill(title);
  await editor.getByLabel('截止日期', { exact: true }).fill(date);
  await editor.getByRole('button', { name: '保存卡片' }).click();
  await expect(editor).toHaveCount(0);
}

test('个人卡片从创建、筛选、顺延到更换外观与撤销删除', { tag: '@desktop' }, async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-05-14T12:00:00+08:00'));
  await page.goto('/');
  await page.getByRole('button', { name: '开始使用' }).click();
  await createCard(page, '校对五月刊', '2026-05-14');
  await createCard(page, '寄送样书', '2026-05-15');
  await page.reload();

  const card = page.getByRole('button', { name: /^校对五月刊，/ });
  const other = page.getByRole('button', { name: /^寄送样书，/ });
  await expect(card).toBeVisible();
  await expect(other).toBeVisible();

  await page.getByLabel('搜索卡片').fill('样书');
  await expect(card).toHaveCount(0);
  await expect(other).toBeVisible();
  await page.getByRole('button', { name: '清空搜索' }).click();
  const today = page.getByRole('button', { name: '只看今天' });
  await today.click();
  await expect(card).toBeVisible();
  await expect(other).toHaveCount(0);
  await today.click();
  await expect(other).toBeVisible();

  await card.click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('顺延天数').fill('2');
  await editor.getByRole('button', { name: '顺延', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await card.click();
  await expect(editor.getByLabel('截止日期', { exact: true })).toHaveValue('2026-05-16');
  await editor.getByRole('button', { name: '取消' }).click();

  const pile = page.locator('.group').filter({ has: card });
  await pile.getByRole('button', { name: '更换前景卡外观' }).click();
  const wasTicket = await card.getAttribute('data-edition') === 'ticket';
  const preset = pile.getByRole('button', { name: wasTicket ? '晨雾' : '晚场票根', exact: true });
  await preset.click();
  await expect(preset).toHaveAttribute('aria-pressed', 'true');
  await expect(card).toHaveAttribute('data-edition', wasTicket ? 'glass' : 'ticket');
  await page.keyboard.press('Escape');

  await card.click();
  await editor.getByRole('button', { name: '删除', exact: true }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole('status').getByRole('button', { name: '撤销' }).click();
  await expect(card).toBeVisible();
});

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test('抽卡和拖拽使用静止卡位，停手后拖影回正', { tag: '@desktop' }, async ({ page }) => {
  await page.goto('/');
  const deck = page.locator('.deck:has(.task:not(.front))').first();
  const rear = deck.locator('.task:not(.front)').first();
  const front = deck.locator('.front');
  await front.hover({ position: { x: 35, y: 35 } });
  await expect(front).toHaveAttribute('data-lit', '');
  const tilt = await front.evaluate(el => parseFloat(el.style.getPropertyValue('--tilt-y')));
  expect(tilt).toBeLessThan(0);
  expect(tilt).toBeGreaterThanOrEqual(-2.2);

  const originalId = await rear.getAttribute('data-id');
  const rest = await rear.boundingBox();
  if (!originalId || !rest) throw new Error('找不到后排卡位');
  await page.mouse.move(rest.x + 50, rest.y + 15);
  await expect.poll(() => rear.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).f)).toBe(-5);
  await page.mouse.down();
  await page.mouse.up();
  await expect(front).toHaveAttribute('data-id', originalId);
  await expect(deck).not.toHaveAttribute('data-lifted-deck', '');

  const grip = await front.locator('.sort-grip').boundingBox();
  if (!grip) throw new Error('找不到卡片拖柄');
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 90, y + 20, { steps: 4 });
  const ghost = page.locator('.sort-ghost');
  await expect(ghost).toBeVisible();
  await expect(rear).toHaveCSS('transform', 'none');
  await expect(front).toHaveCSS('transform', 'none');
  await expect.poll(() => ghost.evaluate(el => {
    const m = new DOMMatrix(getComputedStyle(el).transform);
    return [m.a, m.b];
  })).toEqual([1.025, 0]);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(ghost).toHaveCount(0);
});

test('跨摞插入后排时从完整卡面连续收至卡边', { tag: '@desktop' }, async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await page.goto('/');
  const source = page.locator('.group:not(:has(.task:not(.front))) .task.front').first();
  const target = page.locator('.deck > .task:not(.front)').first();
  const id = await source.getAttribute('data-id');
  if (!id) throw new Error('找不到待移动的卡片');
  const [release] = await Promise.all([
    page.evaluate(id => new Promise(resolve => {
      window.addEventListener('pointerup', () => {
        const card = document.querySelector(`.deck > .task[data-id="${CSS.escape(id)}"]`);
        const face = card?.querySelector('.face');
        resolve(face && { visible: getComputedStyle(face).visibility, opacity: getComputedStyle(face).opacity,
          behind: !card?.classList.contains('front') });
      }, { once: true });
    }), id),
    source.dragTo(target, { targetPosition: { x: 80, y: 18 } }),
  ]);
  expect(release).toEqual({ visible: 'visible', opacity: '1', behind: true });
  const inserted = target.locator('..').locator(`.task[data-id="${id}"]`);
  await expect(inserted.locator('.face')).toHaveCSS('visibility', 'hidden');
  await expect(inserted.locator('.edge')).toBeVisible();
  await expect(inserted).not.toHaveAttribute('data-lifted', '');
});

test('减弱动态时保留抽卡和空格长按完成', { tag: '@desktop' }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const deck = page.locator('.deck:has(.task:not(.front))').first();
  const card = deck.locator('.task:not(.front)').first();
  await card.hover({ position: { x: 50, y: 15 } });
  await expect(card).toHaveCSS('transform', 'none');
  const id = await card.getAttribute('data-id');
  await card.focus();
  await page.keyboard.press('Enter');
  const promoted = page.locator(`.deck > .front[data-id="${id}"]`);
  await expect(promoted).toBeFocused();
  await promoted.hover();
  await expect(promoted).not.toHaveAttribute('data-lit', '');
  await page.keyboard.down('Space');
  await expect(promoted).toHaveClass(/holding/);
  await expect(promoted).toHaveCSS('transform', 'none');
  await expect(promoted).toHaveCount(0);
  await page.keyboard.up('Space');
  await expect(page.getByRole('status')).toContainText('已移入已完成');
});

async function expectSaveInView(button: Locator) {
  // Check before tapping: Playwright can otherwise scroll a clipped button into view.
  await expect(button).toBeInViewport({ ratio: 1 });
  await button.tap();
}

test('手机工作台及两个编辑抽屉可在视口内保存', { tag: '@mobile' }, async ({ page }) => {
  await page.goto('/');
  const front = page.locator('.deck > .front').first();
  await expect(front).toBeVisible();
  await expectNoOverflow(page);
  await front.tap();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('任务名').fill('手机上修改的任务');
  await expectNoOverflow(page);
  await expectSaveInView(dialog.getByRole('button', { name: '保存卡片' }));
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^手机上修改的任务，/ })).toBeVisible();

  await page.getByRole('button', { name: '外观预设', exact: true }).tap();
  await dialog.getByRole('button', { name: '新建预设' }).tap();
  await dialog.getByLabel('预设名称').fill('手机排版');
  await expectNoOverflow(page);
  await expectSaveInView(dialog.getByRole('button', { name: '保存预设' }));
  await expect(dialog.getByRole('button', { name: '编辑手机排版' })).toBeVisible();
});
