import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icons';

export function PanelEmpty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return <div className="panel-empty">
    <span className="paper-mark"><Icon name={icon} /></span>
    <h3>{title}</h3>
    {children && <p>{children}</p>}
  </div>;
}
