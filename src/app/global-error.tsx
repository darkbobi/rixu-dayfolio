'use client';

import { RecoveryPage } from '@/components/AppErrorBoundary';
import '@/styles/tokens.css';
import '@/styles/workspace.css';

export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="zh-CN">
      <body><RecoveryPage error={error} retry={reset} /></body>
    </html>
  );
}
