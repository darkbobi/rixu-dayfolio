'use client';

import { Component, useState, type ReactNode } from 'react';
import { workspaceRepository } from '@/storage/localRepository';

export function RecoveryPage({ error, retry }: { error: Error; retry: () => void }) {
  const [occurredAt] = useState(() => new Date().toISOString());
  const [notice, setNotice] = useState('');
  const [manualCopy, setManualCopy] = useState(false);
  const summary = `日序工作台 · ${occurredAt}\n${error?.message || '工作台渲染异常'}`;

  function exportRaw() {
    try {
      const exportedAt = new Date().toISOString();
      const entries = workspaceRepository.readRawEntries();
      const data = { format: 'rixu-raw-storage-v1', exportedAt, entries };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = `日序-原始备份-${exportedAt.replace(/:/g, '-')}.json`;
        link.click();
        setNotice(`已发起下载，备份包含 ${Object.keys(entries).length} 项原始记录。`);
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch {
      setNotice('未能导出。请允许浏览器访问本站存储和下载，然后重试。');
    }
  }

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summary);
      setManualCopy(false);
      setNotice('已复制错误摘要。');
    } catch {
      setManualCopy(true);
      setNotice('请选中下方摘要并复制。');
    }
  }

  return (
    <main className="recovery">
      <section aria-labelledby="recovery-title">
        <p className="recovery-brand">日序 · DAYFOLIO</p>
        <h1 id="recovery-title">工作台暂时没能打开</h1>
        <p>可以重新加载再试一次，也可以先下载一份本机原始数据，留作恢复。</p>
        <div className="recovery-actions">
          <button className="primary" onClick={retry}>重新加载工作台</button>
          <button className="outline" onClick={exportRaw}>导出原始本机数据备份</button>
          <button className="outline" onClick={copySummary}>复制错误摘要</button>
        </div>
        <p role="status">{notice}</p>
        {manualCopy && <textarea aria-label="错误摘要" readOnly value={summary} onFocus={e => e.currentTarget.select()} />}
      </section>
    </main>
  );
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(cause: unknown) {
    return { error: cause instanceof Error ? cause : new Error(String(cause)) };
  }

  render() {
    if (this.state.error) {
      return <RecoveryPage error={this.state.error} retry={() => window.location.reload()} />;
    }
    return this.props.children;
  }
}
