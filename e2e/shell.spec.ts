import { expect, test, type Page } from '@playwright/test';

function moduleButton(page: Page, name: string) {
  return page.getByRole('navigation', { name: '一级模块' }).getByRole('button', { name, exact: true });
}

test('一级模块、二级目录与全局工具联动，返回后保留工作台筛选', { tag: '@desktop' }, async ({ page }) => {
  await page.goto('/');
  await expect(moduleButton(page, '每日计划')).toHaveAttribute('aria-current', 'page');
  const search = page.getByRole('textbox', { name: '搜索卡片' });
  await search.fill('校对');
  const daily = page.getByRole('region', { name: '每日计划快捷视图' });
  const statuses = page.getByRole('group', { name: '任务分区' });
  const late = daily.getByRole('button', { name: /已逾期分区/ });
  await late.click();
  await expect(statuses.getByRole('button', { name: /已逾期/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(late.locator('strong')).toHaveText(await statuses.getByRole('button', { name: /已逾期/ }).locator('span').innerText());
  await daily.getByRole('button', { name: '仅看今日任务' }).click();
  await expect(page.getByRole('button', { name: '只看今天' })).toHaveAttribute('aria-pressed', 'true');

  for (const [name, entries] of [
    ['随心记', ['全部随心记', '#灵感', '#日记', '待整理']],
    ['卡片夹', ['全部卡片', '常用模板', '已完成归档']],
    ['AI助手', ['新对话', '每日复盘', '生成规则']],
  ] as const) {
    await moduleButton(page, name).click();
    await expect(moduleButton(page, name)).toHaveAttribute('aria-current', 'page');
    const directory = page.getByRole('region', { name: name + '目录' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(entries[0]);
    for (const entry of entries) {
      const button = directory.getByRole('button', { name: entry, exact: true });
      await button.click();
      await expect(button).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(entry);
    }
  }

  for (const name of ['打开任务助手', '外观预设', '操作说明与数据管理', '云同步']) {
    const button = page.getByRole('button', { name, exact: true });
    await button.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
  }
  await page.getByRole('button', { name: '折叠侧栏' }).click();
  await expect(page.getByRole('region', { name: 'AI助手目录' })).toBeHidden();
  await expect(moduleButton(page, '每日计划')).toBeVisible();
  await page.getByRole('button', { name: '展开侧栏' }).click();
  await moduleButton(page, '每日计划').click();
  await expect(search).toHaveValue('校对');
  await expect(late).toHaveAttribute('aria-pressed', 'true');
  await expect(daily.getByRole('button', { name: '仅看今日任务' })).toHaveAttribute('aria-pressed', 'true');
});

test('窄屏抽屉可用键盘关闭，选择模块和快捷视图后归还焦点', { tag: '@mobile' }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const toggle = page.getByRole('button', { name: '展开侧栏' });
  const drawer = page.getByRole('dialog', { name: '日序导航' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(moduleButton(page, '随心记')).toBeHidden();
  await toggle.click();
  await expect(drawer.getByRole('button', { name: '关闭侧栏' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await toggle.click();
  await moduleButton(page, '随心记').click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('全部随心记');
  await toggle.click();
  await drawer.getByRole('button', { name: '#灵感' }).click();
  await expect(toggle).toBeFocused();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('#灵感');
  await toggle.click();
  await moduleButton(page, '每日计划').click();
  await toggle.click();
  await drawer.getByRole('button', { name: /已完成分区/ }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('group', { name: '任务分区' }).getByRole('button', { name: /已完成/ })).toHaveAttribute('aria-pressed', 'true');
});

test('卡片可拖叠，占位模块内可导出当前空间备份并恢复', { tag: '@desktop' }, async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: '开始使用' }).click();
  for (const title of ['寄出样书', '整理书目']) {
    await page.getByRole('button', { name: '新建卡片', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('任务名').fill(title);
    await dialog.getByLabel('截止日期', { exact: true }).fill('2099-04-05');
    await dialog.getByRole('button', { name: '保存卡片' }).click();
  }

  const piles = page.locator('.group');
  await expect(piles).toHaveCount(2);
  await page.getByRole('button', { name: /^寄出样书，/ }).dragTo(page.getByRole('button', { name: /^整理书目，/ }));
  await expect(piles).toHaveCount(1);
  await expect(piles.locator('.task')).toHaveCount(2);

  await moduleButton(page, '卡片夹').click();
  const help = page.getByRole('button', { name: '操作说明与数据管理' });
  await help.click();
  const dialog = page.getByRole('dialog');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '导出备份' }).click();
  const backup = testInfo.outputPath('cards.json');
  await (await download).saveAs(backup);
  await dialog.getByRole('button', { name: '查看示例工作台' }).click();
  await help.click();
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: '覆盖恢复' }).click();
  await (await chooser).setFiles(backup);
  await expect(dialog).toBeHidden();
  await moduleButton(page, '每日计划').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('示例工作台');
  await expect(piles).toHaveCount(1);
  await expect(piles.locator('.task')).toHaveCount(2);
  await expect(piles).toContainText('整理书目');
});
