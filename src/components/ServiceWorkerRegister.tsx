'use client';

import { useEffect } from 'react';

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const scope = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/`;
    void navigator.serviceWorker.register(`${scope}sw.js`, { scope, updateViaCache: 'none' })
      .catch(error => console.warn('日序离线缓存暂时不可用', error));
  }, []);
  return null;
}
