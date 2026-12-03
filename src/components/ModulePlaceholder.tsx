'use client';

import { Icon, type IconName } from './Icons';

interface ModulePlaceholderProps {
  icon: IconName;
  moduleLabel: string;
  viewLabel: string;
  description: string;
}

export function ModulePlaceholder({ icon, moduleLabel, viewLabel, description }: ModulePlaceholderProps) {
  return (
    <main className="module-placeholder" aria-labelledby="placeholder-title">
      <div className="module-placeholder-card">
        <span className="module-placeholder-icon" aria-hidden="true"><Icon name={icon} /></span>
        <p className="module-placeholder-kicker">{moduleLabel}</p>
        <h1 id="placeholder-title">{viewLabel}</h1>
        <p className="module-placeholder-copy">{description}</p>
      </div>
    </main>
  );
}
