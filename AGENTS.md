# 日序 · DAYFOLIO — 工程开发规范（Vibe Coding 护栏）

任何对本仓库的修改都必须遵守以下硬性规则：

## 1. 架构分层红线
- `src/domain/` 必须保持**纯 TypeScript**，严禁引用 `window`、`document`、`localStorage` 或任何 React / DOM API。
- React 组件（`src/components/`）**严禁直接调用 `localStorage`**，所有持久化读写必须通过 `src/storage/` 暴露的 Repository 接口。
- 所有外部输入（本机存储读取、JSON 备份导入、天气 API 响应）必须经过 `Zod` Schema 校验后才能进入业务状态。

## 2. 类型与代码质量
- TypeScript 保持 `strict: true` 与 `noUncheckedIndexedAccess: true`，禁止使用 `any` 或随意 `as unknown as`。
- 禁止在前端代码或仓库中硬编码任何 API Key、密钥或隐私令牌。
- 新增或修改核心领域逻辑（日期归类、拖拽卡摞、卡片增删改、数据迁移、备份恢复、助手指令）时，必须同步补充对应的 Vitest 单元测试。

## 3. 视觉与交互保底原则
- 必须保持实体卡比例（`85.60 / 53.98`）、6 套卡片版式（`relief / gilt / glass / grid / ticket / foil`）以及无障碍交互（键盘快捷键、`prefers-reduced-motion`、焦点管理）。
- 界面统一为纯中文，遵循温暖克制的文案风格。

## 4. 提交前必过验证命令
每次功能切片完成后，必须全部通过以下命令方可提交：
```bash
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
```

首次运行 E2E 前执行 `npx playwright install chromium`。E2E 使用上一步生成的默认路径静态产物 `out/`。
