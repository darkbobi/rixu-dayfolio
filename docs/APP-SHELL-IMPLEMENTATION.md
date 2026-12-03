# 新版前端 App Shell 实现记录

## 已完成内容

本次在 `src/app/page.tsx` 接入新版 `AppShell`，原有 `Workbench` 继续作为「每日计划」主工作台使用。

### 三段式外壳

- 顶部全局栏保留「日序」品牌标识。
- 增加侧栏折叠/展开按钮，桌面端控制固定侧栏，窄屏端控制抽屉侧栏。
- 顶栏右侧接入现有 `CloudSync`、`PresetSettings` 和 `HelpAndDataModal`。
- 桌面端采用左侧固定导航加右侧独立工作区的布局。
- 窄屏端侧栏转换为抽屉，选择一级模块后自动收起。

### 一级模块导航

左上导航提供四个入口。

- 每日计划
- 随心记
- 卡片夹
- AI助手

导航项使用 `aria-current` 和 `aria-pressed` 表达当前状态，折叠状态保留图标、可访问名称和悬停标题。

### 左下动态扩展区

`SidebarContextPanel` 根据一级模块切换内容。

- 每日计划展示进行中、已逾期、已完成及计数。
- 每日计划提供「只看今天」快捷切换、当前空间提示和清除筛选入口。
- 随心记展示全部随心记、灵感、日记、待整理。
- 卡片夹展示全部卡片、常用模板、已完成归档。
- AI助手展示新对话、每日复盘、生成规则，并提供打开现有任务助手的快捷入口。

### 占位模块

`ModulePlaceholder` 为随心记、卡片夹和 AI 助手提供温暖克制的占位页，明确显示模块名和当前子视图，避免切换后出现空白区域。

AI 助手占位页的快捷入口会回到每日计划工作台并打开现有 `AssistantModal`。

## Workbench 接入方式

`Workbench` 增加了壳层 bridge 接口，业务状态仍由 Workbench 管理。

- `shellMode` 隐藏原有顶部工具栏，仅保留工作台主体和现有弹窗。
- `onShellActions` 向外暴露打开助手、外观预设、帮助数据、状态分区、只看今天和清除筛选等动作。
- `onSidebarContextChange` 向外同步当前状态计数、工作台类型、当前分区和筛选状态。
- 卡片增删改、拖拽叠放、完成状态、搜索、只看今天、卡面预设、云同步、备份导入导出和助手弹窗仍沿用原有领域逻辑与 Repository。

## 新增文件

- `src/components/AppShell.tsx`
- `src/components/SidebarNav.tsx`
- `src/components/SidebarContextPanel.tsx`
- `src/components/ModulePlaceholder.tsx`
- `src/components/shellTypes.ts`

## 修改文件

- `src/app/page.tsx`
- `src/components/Workbench.tsx`
- `src/styles/workspace.css`

## 视觉与无障碍处理

- 新增样式使用现有 `tokens.css` 中的纸张、表面、文字、边线、行动色和品牌衬线变量。
- 保留现有焦点环、卡片比例、卡面版式和 Workbench 响应式规则。
- 侧栏、顶栏图标按钮和筛选按钮提供可访问名称与状态属性。
- 抽屉和侧栏切换使用短过渡，并继承全局 `prefers-reduced-motion` 规则。
- 顶栏和侧栏的常用触控目标保持在可操作尺寸范围。

## 验证状态

代码修改后曾执行 `npm run typecheck`，发现占位页属性名错误并已修正。修正后的 lint、typecheck、test、build 和 test:e2e 尚未在本记录生成前重新执行，因此不能在此文档中标记为全部通过。
