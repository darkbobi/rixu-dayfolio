import React from 'react';

function inline(text: string) {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>;
    return <strong key={i}>{part.slice(2, -2)}</strong>;
  });
}

export function FormattedText({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let lines: string[] = [];
  let kind: 'p' | 'ol' | 'ul' = 'p';
  let start = 1;
  function flush() {
    if (!lines.length) return;
    const key = blocks.length;
    if (kind === 'p') {
      blocks.push(<p key={key}>{lines.map((line, i) => <React.Fragment key={i}>{i > 0 && <br />}{inline(line)}</React.Fragment>)}</p>);
    } else {
      const List = kind;
      blocks.push(<List key={key} start={kind === 'ol' && start !== 1 ? start : undefined}>
        {lines.map((line, i) => <li key={i}>{inline(line)}</li>)}
      </List>);
    }
    lines = [];
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const heading = /^#{1,6}\s+(.+)$/.exec(line);
    if (heading?.[1]) {
      flush();
      blocks.push(<h4 key={blocks.length}>{inline(heading[1])}</h4>);
      continue;
    }
    const item = /^(?:[-+*]|(\d{1,9})[.)、])\s+(.+)$/.exec(line);
    const next = item ? (item[1] ? 'ol' : 'ul') : 'p';
    if (next !== kind) flush();
    if (!lines.length && item?.[1]) start = Number(item[1]);
    kind = next;
    lines.push(item?.[2] ?? line);
  }
  flush();
  return <div className="formatted-text">{blocks}</div>;
}
