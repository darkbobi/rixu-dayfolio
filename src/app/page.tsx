import { AppErrorBoundary } from '@/components/AppErrorBoundary';
import { Workbench } from '@/components/Workbench';

export default function HomePage() {
  return (
    <AppErrorBoundary>
      <Workbench />
    </AppErrorBoundary>
  );
}
