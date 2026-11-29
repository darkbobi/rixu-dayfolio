'use client';

import { RecoveryPage } from '@/components/AppErrorBoundary';

export default function RouteError({ error, reset }: { error: Error; reset: () => void }) {
  return <RecoveryPage error={error} retry={reset} />;
}
