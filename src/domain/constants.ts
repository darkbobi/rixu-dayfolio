import type { CardEdition, CardPattern, CardTheme, TaskStatus } from './schemas';

export const HOLD_MS = 850;
export const SCHEMA_VERSION = 2;

export const GROUPS: Record<TaskStatus, { label: string; icon: 'clock' | 'hourglass' | 'seal' }> = {
  active: { label: '待办', icon: 'clock' },
  late: { label: '已逾期', icon: 'hourglass' },
  done: { label: '已完成', icon: 'seal' },
};

export interface ThemePalette {
  name: string;
  light: string;
  ink: string;
  stroke: string;
  dark: string;
  foil: string;
}

export const THEMES: Record<CardTheme, ThemePalette> = {
  amber: { name: '麦穗金', light: '#e9c884', ink: '#433421', stroke: '#c2aa7b', dark: '#493e2c', foil: '#ead8b2' },
  sage: { name: '鼠尾草', light: '#adccba', ink: '#223e34', stroke: '#90ac98', dark: '#20473d', foil: '#e3ddbe' },
  lilac: { name: '雾紫', light: '#cfcae3', ink: '#413a52', stroke: '#aea6be', dark: '#464055', foil: '#e7def2' },
  coral: { name: '陶土红', light: '#e8af96', ink: '#502e27', stroke: '#c49a88', dark: '#664239', foil: '#eed5c0' },
  blue: { name: '灰蓝', light: '#bbd2dc', ink: '#293f4b', stroke: '#9fb4bf', dark: '#304653', foil: '#dce9e9' },
  cream: { name: '燕麦', light: '#dfd5b9', ink: '#3b3a29', stroke: '#b2a98f', dark: '#444839', foil: '#eee3c4' },
};

export interface GradientStopSet {
  light: string;
  mid: string;
  end: string;
  deep: string;
  glint: string;
}

export const GRADIENT_STOPS: Record<CardTheme, GradientStopSet> = {
  amber: { light: '#fff2ca', mid: '#f7cf80', end: '#df935f', deep: '#524030', glint: '#896346' },
  sage: { light: '#e7f3ce', mid: '#a9d3b2', end: '#65ab99', deep: '#143f3a', glint: '#487e74' },
  lilac: { light: '#f8e8f8', mid: '#c7b5e5', end: '#98b0dc', deep: '#373051', glint: '#706393' },
  coral: { light: '#ffe4c6', mid: '#f5b39c', end: '#d88daf', deep: '#55323a', glint: '#975663' },
  blue: { light: '#e1f4eb', mid: '#add5e1', end: '#8fabe0', deep: '#21374f', glint: '#50728c' },
  cream: { light: '#fff4d8', mid: '#e4d8ab', end: '#a9bea1', deep: '#393e30', glint: '#71795c' },
};

export const PATTERNS: Record<CardPattern, string> = {
  orbit: '轨道环纹',
  terrain: '折扇纹',
  bloom: '放射花纹',
};

export const EDITIONS: Record<CardEdition, string> = {
  gilt: '墨金鎏纹',
  glass: '雾光玻璃',
  relief: '渐变浮雕',
  grid: '瑞士展签',
  ticket: '日程票根',
  foil: '夜色烫箔',
};

export const EXTRA_PRESETS = {
  mood: ['元气满满', '专注中', '放松一下', '有点累', '期待', '想静静'],
  weather: ['晴', '多云', '阴', '小雨', '雪', '大风'],
  place: ['实验室', '图书馆', '在家'],
} as const;
