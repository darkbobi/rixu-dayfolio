import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FormattedText } from './FormattedText';

const render = (text: string) => renderToStaticMarkup(createElement(FormattedText, { text }));

describe('助手与复盘的正文排版', () => {
  it('为小标题、分段、换行、强调和代码保留语义', () => {
    const result = render('## 今日安排\n\n先做**准备**\n记录 `时长`\n\n收尾');
    expect(result).toContain('<h4>今日安排</h4>');
    expect(result).toContain('<p>先做<strong>准备</strong><br/>记录 <code>时长</code></p><p>收尾</p>');
  });
  it('按类型合并连续列表，保留有序列表起点', () => {
    expect(render('- 一\n* **二**\n3. 三\n4. 四')).toContain('<ul><li>一</li><li><strong>二</strong></li></ul><ol start="3"><li>三</li><li>四</li></ol>');
  });
  it('正文和行内代码中的标签与属性仅作普通文本显示', () => {
    const result = render('<img src=x onerror=alert(1)>\n`<script>alert(1)</script>`');
    expect(result).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(result).toContain('<code>&lt;script&gt;alert(1)&lt;/script&gt;</code>');
    expect(result).not.toMatch(/<(?:img|script)\b/);
  });
});
