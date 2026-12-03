import { Icon, type IconName } from './Icons';

export type ShellModule = 'daily' | 'notes' | 'cards' | 'assistant';
type ModuleInfo = { label: string; icon: IconName };

export const modules = {
  daily: { label: '每日计划', icon: 'calendar' },
  notes: { label: '随心记', icon: 'mood' },
  cards: { label: '卡片夹', icon: 'stack' },
  assistant: { label: 'AI助手', icon: 'spark' },
} as const satisfies Record<ShellModule, ModuleInfo>;

export const views = {
  notes: [
    { label: '全部随心记', description: '以后，随手写下的念头都会收在这里。' },
    { label: '#灵感', description: '标上「灵感」的片段会在这里相遇，方便日后接着写。' },
    { label: '#日记', description: '这里将按日期收拢日记，方便翻看过去的一天。' },
    { label: '待整理', description: '还没归类的记录将暂存在这里，等你慢慢整理。' },
  ],
  cards: [
    { label: '全部卡片', description: '这里将汇集各处的卡片，方便查找和整理。' },
    { label: '常用模板', description: '以后可以在这里挑选常用模板，开始一张新卡。' },
    { label: '已完成归档', description: '收好的任务卡将在这里按时间排列，留作回顾。' },
  ],
  assistant: [
    { label: '新对话', description: '这里将收录与助手的对话。现在可以打开任务助手，聊聊手边的计划。' },
    { label: '每日复盘', description: '这里将汇集每天的复盘，方便回看进展与未完事项。' },
    { label: '生成规则', description: '这里将集中展示整理任务卡时常用的生成规则。' },
  ],
} as const;

const order: readonly ShellModule[] = ['daily', 'notes', 'cards', 'assistant'];

interface SidebarNavProps {
  module: ShellModule;
  onSelect: (module: ShellModule) => void;
}

export function SidebarNav({ module, onSelect }: SidebarNavProps) {
  return (
    <nav className="sidebar-nav" aria-label="一级模块">
      {order.map(id => (
        <button className="sidebar-nav-item" type="button" key={id}
          aria-current={module === id ? 'page' : undefined}
          aria-label={modules[id].label} title={modules[id].label}
          onClick={() => onSelect(id)}>
          <Icon name={modules[id].icon} /><span>{modules[id].label}</span>
        </button>
      ))}
    </nav>
  );
}
