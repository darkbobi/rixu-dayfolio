'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { CloudSync } from './CloudSync';
import { Icon } from './Icons';
import { ModulePlaceholder } from './ModulePlaceholder';
import { SidebarContextPanel } from './SidebarContextPanel';
import { modules, SidebarNav, views, type ShellModule } from './SidebarNav';
import type { WorkbenchShellActions, WorkspaceSidebarContext } from './shellTypes';
import { useModalFocus } from './useModalFocus';

interface AppShellProps {
  children: ReactNode;
  actions: WorkbenchShellActions;
  context: WorkspaceSidebarContext;
}

const narrowScreen = '(max-width: 820px)';

export function AppShell({ children, actions, context }: AppShellProps) {
  const [module, setModule] = useState<ShellModule>('daily');
  const [selectedViews, setSelectedViews] = useState<Partial<Record<ShellModule, string>>>({});
  const [collapsed, setCollapsed] = useState(false);
  const [narrow, setNarrow] = useState(() => window.matchMedia(narrowScreen).matches);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const dialog = useModalFocus(narrow && drawerOpen);

  useEffect(() => {
    const media = window.matchMedia(narrowScreen);
    function resize() {
      setNarrow(media.matches);
      setDrawerOpen(false);
    }
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);

  const expanded = narrow ? drawerOpen : !collapsed;
  const view = module === 'daily' ? null :
    views[module].find(item => item.label === selectedViews[module]) ?? views[module][0];
  const sidebar = (
    <>
      <SidebarNav module={module} onSelect={next => {
        setModule(next);
        setDrawerOpen(false);
      }} />
      <SidebarContextPanel module={module} context={context} actions={actions}
        selectedView={view?.label ?? ''} onSelectView={label => setSelectedViews(current => ({ ...current, [module]: label }))}
        onDismiss={() => setDrawerOpen(false)} />
    </>
  );

  return (
    <div className={'app-shell' + (!narrow && collapsed ? ' is-sidebar-collapsed' : '')}>
      <header className="app-shell-topbar">
        <div className="app-shell-topbar-inner">
          <div className="app-shell-brand-group">
            <button className="shell-sidebar-toggle" type="button"
              aria-label={expanded ? '折叠侧栏' : '展开侧栏'} aria-expanded={expanded}
              aria-controls="shell-sidebar" aria-haspopup={narrow ? 'dialog' : undefined}
              onClick={() => narrow ? setDrawerOpen(true) : setCollapsed(value => !value)}>
              <Icon name="grid" />
            </button>
            <div className="brand"><span className="brand-mark"><Icon name="brand" /></span><strong>日序</strong></div>
          </div>
          <nav className="app-shell-global-tools" aria-label="工作台工具">
            <CloudSync />
            <button type="button" aria-haspopup="dialog" aria-label="外观预设" title="外观预设" onClick={actions.openSettings}>
              <Icon name="palette" />
            </button>
            <button type="button" aria-haspopup="dialog" aria-label="操作说明与数据管理" title="操作说明与数据管理" onClick={actions.openHelp}>
              <Icon name="help" />
            </button>
          </nav>
        </div>
      </header>
      {narrow ? (
        <dialog id="shell-sidebar" className="app-shell-sidebar shell-drawer" ref={dialog} aria-label="日序导航"
          onCancel={event => { event.preventDefault(); setDrawerOpen(false); }}
          onClick={event => {
            if (event.target === event.currentTarget && event.clientX > event.currentTarget.getBoundingClientRect().right) setDrawerOpen(false);
          }}>
          <button className="icon drawer-close" type="button" aria-label="关闭侧栏" onClick={() => setDrawerOpen(false)}>
            <Icon name="close" />
          </button>
          {sidebar}
        </dialog>
      ) : <aside id="shell-sidebar" className="app-shell-sidebar" aria-label="日序导航">{sidebar}</aside>}
      <div className="app-shell-main" data-workspace-scroll key={module}>
        {view ? <ModulePlaceholder key={view.label} icon={modules[module].icon} moduleLabel={modules[module].label}
          viewLabel={view.label} description={view.description} /> : children}
      </div>
    </div>
  );
}
