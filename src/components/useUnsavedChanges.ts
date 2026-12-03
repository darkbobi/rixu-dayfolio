import { useLayoutEffect } from 'react';

export function confirmDiscard(dirty: boolean) {
  return !dirty || window.confirm('还有改动尚未保存。放弃改动并离开吗？');
}

export function useUnsavedChanges(dirty: boolean, report: (dirty: boolean) => void) {
  useLayoutEffect(() => {
    report(dirty);
    return () => report(false);
  }, [dirty, report]);
}
