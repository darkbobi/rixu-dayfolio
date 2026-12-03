import { GROUPS } from '@/domain/constants';
import type { TaskStatus } from '@/domain/schemas';
import { modules, views, type ShellModule } from './SidebarNav';
import type { WorkbenchShellActions, WorkspaceSidebarContext } from './shellTypes';

const statuses: readonly TaskStatus[] = ['active', 'late', 'done'];

interface SidebarContextPanelProps {
  module: ShellModule;
  selectedView: string;
  onSelectView: (label: string) => void;
  onDismiss: () => void;
  context: WorkspaceSidebarContext;
  actions: WorkbenchShellActions;
}

export function SidebarContextPanel({ module, selectedView, onSelectView, onDismiss, context, actions }: SidebarContextPanelProps) {
  function activate(action: () => void) {
    onDismiss();
    action();
  }

  if (module !== 'daily') {
    const title = modules[module].label + '目录';
    return (
      <section className="sidebar-context" aria-label={title}>
        <h2 className="sidebar-section-title">{title}</h2>
        <div className="sidebar-subnav">
          {views[module].map(({ label }) => (
            <button className="sidebar-subnav-item" type="button" key={label}
              aria-current={selectedView === label ? 'page' : undefined}
              onClick={() => activate(() => onSelectView(label))}>
              {label}
            </button>
          ))}
        </div>
        {module === 'assistant' && (
          <button className="sidebar-quick-action" type="button" aria-haspopup="dialog"
            onClick={() => activate(actions.openAssistant)}>打开任务助手</button>
        )}
      </section>
    );
  }

  return (
    <section className="sidebar-context" aria-label="每日计划快捷视图">
      <h2 className="sidebar-section-title">任务分区</h2>
      <div className="sidebar-subnav">
        {statuses.map(status => (
          <button className="sidebar-subnav-item" type="button" key={status}
            aria-label={GROUPS[status].label + '分区，共' + context.counts[status] + '张'}
            aria-pressed={context.activePage === status}
            onClick={() => activate(() => actions.selectStatus(status))}>
            <span>{GROUPS[status].label}</span><strong>{context.counts[status]}</strong>
          </button>
        ))}
      </div>
      <button className="sidebar-filter-toggle" type="button"
        aria-pressed={context.todayOnly} onClick={() => activate(actions.toggleTodayOnly)}>
        <span>仅看今日任务</span><span className="sidebar-toggle-indicator" aria-hidden="true" />
      </button>
      <div className="sidebar-space-note">
        <span className="sidebar-space-label">当前空间</span>
        <strong>{context.workspaceKind === 'personal' ? '我的任务卡' : '示例工作台'}</strong>
        {context.filtering && <button type="button" onClick={() => activate(actions.clearFilters)}>重置快捷视图</button>}
      </div>
    </section>
  );
}
