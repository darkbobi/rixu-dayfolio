import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import sharp from 'sharp';
import { createExportServer } from './serve-out.mjs';

const assets = 'docs/assets';
const editions = ['relief', 'gilt', 'glass', 'grid', 'ticket', 'foil'];
const viewport = { width: 1440, height: 900 };

async function ready(page) {
  await page.evaluate(async () => {
    const urls = new Set();
    for (const art of document.querySelectorAll('.art')) {
      const match = /^url\("(.*)"\)$/.exec(getComputedStyle(art).backgroundImage);
      if (match) urls.add(match[1]);
    }
    await Promise.all([...urls].map(url => {
      const image = new Image();
      image.src = url;
      return image.decode();
    }));
    await document.fonts.ready;
  });
}

async function save(name, screenshot, width) {
  const file = join(assets, name + '.png');
  const info = await sharp(screenshot).resize({ width }).png({
    palette: true, colours: 256, compressionLevel: 9, effort: 8, dither: 0.35,
  }).toFile(file);
  console.log(`${file} · ${info.width} × ${info.height} · ${Math.round(info.size / 1024)} KiB`);
}

await mkdir(assets, { recursive: true });
const server = createExportServer().listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2, locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce', serviceWorkers: 'block' });
  await page.clock.setFixedTime(new Date('2026-05-14T12:00:00+08:00'));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await expect(page.getByRole('heading', { name: '示例工作台' })).toBeVisible();
  await expect(page.locator('.deck .task:not(.front)').first()).toBeVisible();
  // The board scrolls inside the shell. Expand the viewport just enough to include its last pile.
  const extraHeight = await page.locator('.app-shell-main').evaluate(el => el.scrollHeight - el.clientHeight);
  await page.setViewportSize({ ...viewport, height: viewport.height + extraHeight });
  await ready(page);
  await save('hero-workbench', await page.screenshot(), viewport.width * 2);

  await page.getByRole('button', { name: '外观预设', exact: true }).click();
  const grid = page.getByRole('dialog').locator('.preset-grid');
  await expect(grid.locator('.task')).toHaveCount(editions.length);
  // Enlarge the existing preview tiles for print. Card markup and paint come from TaskCardView.
  await page.addStyleTag({ content: `
    .preset-settings { width: 1240px; max-height: 98vh; }
    .preset-settings .preset-grid { width: fit-content; grid-template-columns: repeat(3, 360px);
      padding: 32px; gap: 24px; background: var(--paper); }
    .preset-settings .preset-preview .task { transform: none; }
    .preset-settings .preset-tile { border: 0; padding: 0; gap: 12px; pointer-events: none; }
    .preset-tile > span:last-child { font-size: 17px; letter-spacing: .03em; }
  ` });
  for (const edition of editions) {
    const tile = grid.locator('.preset-tile').filter({ has: page.locator(`[data-edition="${edition}"]`) });
    await tile.locator(':scope > span:last-child').evaluate((caption, id) => caption.append('  ·  ' + id), edition);
  }
  await ready(page);
  await save('editions-showcase', await grid.screenshot(), 2160);

  // Use two of the photographed presets for the share image, giving the rear card distinct schedule copy.
  const images = [];
  const giltPreview = grid.locator('.preset-preview').filter({ has: page.locator('[data-edition="gilt"]') });
  await giltPreview.evaluate(el => {
    const task = el.querySelector('.task');
    if (task instanceof HTMLElement) task.style.setProperty('--due-mark', '81.25%');
    const head = el.querySelector('.card-head time');
    const time = el.querySelector('.big-time');
    const title = el.querySelector('.card-title');
    const body = el.querySelector('.card-body');
    if (head) head.textContent = '周五 · 05/22';
    if (time) time.textContent = '19:30';
    if (title) title.textContent = '准备读书会提纲';
    if (body) body.textContent = '整理讨论顺序和开场问题。';
  });
  for (const edition of ['gilt', 'ticket']) {
    const preview = grid.locator('.preset-preview').filter({ has: page.locator(`[data-edition="${edition}"]`) });
    images.push('data:image/png;base64,' + (await preview.screenshot()).toString('base64'));
  }
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.evaluate(([back, front]) => {
    const cover = document.createElement('article');
    cover.id = 'share-cover';
    cover.innerHTML = `<div class="cover-copy"><img class="mark" src="/icon.svg" alt="">
      <div class="cover-name">DAYFOLIO</div><h1>日序</h1><p>把一天的事，叠成手边的卡片。</p>
      <small>本地优先　/　可自托管</small></div><div class="cover-cards"></div>`;
    for (const src of [back, front]) {
      const card = new Image();
      card.src = src;
      cover.querySelector('.cover-cards').append(card);
    }
    document.body.append(cover);
  }, images);
  await page.addStyleTag({ content: `
    #share-cover { position: fixed; inset: 0; z-index: 999; overflow: hidden; background: #f6f3e9;
      color: #292d26; display: flex; align-items: center; padding: 64px 78px; }
    .cover-copy .mark { width: 52px; height: 52px; margin-bottom: 36px; }
    .cover-copy .cover-name { font: 600 18px/1.2 var(--sans); letter-spacing: .28em; color: #785a40; }
    .cover-copy h1 { font: 700 112px/1.3 var(--brand-serif); margin: 4px 0 14px; }
    .cover-copy p { font: 500 29px/1.6 var(--brand-serif); margin: 0 0 38px; }
    .cover-copy small { font: 16px/1.5 var(--sans); color: #626657; }
    .cover-cards img { width: 443px; position: absolute; border-radius: 16px;
      box-shadow: 0 16px 32px #38332329; }
    .cover-cards img:first-child { top: 72px; right: 92px; transform: rotate(-6deg); }
    .cover-cards img:last-child { top: 246px; right: 108px; transform: rotate(3.5deg); }
  ` });
  const cover = page.locator('#share-cover');
  await cover.evaluate(async el => {
    await Promise.all(Array.from(el.querySelectorAll('img'), image => image.decode()));
    await document.fonts.ready;
  });
  await save('social-preview', await cover.screenshot(), 1280);
} finally {
  try { await browser?.close(); } finally { server.close(); }
}
