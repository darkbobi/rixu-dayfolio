import type { TaskStatus, WorkspaceKind } from '@/domain/schemas';

export interface WorkspaceSidebarContext {
  activePage: TaskStatus;
  counts: Record<TaskStatus, number>;
  filtering: boolean;
  todayOnly: boolean;
  workspaceKind: WorkspaceKind;
}

export interface WorkbenchShellActions {
  clearFilters: () => void;
  openAssistant: () => void;
  openHelp: () => void;
  openSettings: () => void;
  selectStatus: (status: TaskStatus) => void;
  toggleTodayOnly: () => void;
}
