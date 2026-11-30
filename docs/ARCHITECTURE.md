# 日序 · DAYFOLIO — 架构设计文档

## 1. 技术选型与护栏
- **框架**：Next.js（App Router）+ React + TypeScript（`strict: true`、`noUncheckedIndexedAccess: true`）
- **运行时数据校验**：Zod（所有本机存储读写、JSON 导入备份、第三方天气 API 响应统一过 Schema 校验）
- **视觉与样式**：保留定制的实体卡片视觉系统，拆分清理为模块化 CSS（`tokens.css`、`cards.css`、`editions.css`、`workspace.css`），消除原 MVP 的历史冗余覆盖规则
- **测试体系**：Vitest（领域逻辑、排版引擎、备份恢复、旧数据迁移、任务助手单元测试）+ ESLint + TypeScript 静态检查 + 生产构建验证
- **CI/CD**：GitHub Actions（Push / PR 自动执行 `lint` → `typecheck` → `test` → `build`）

## 2. 目录分层规范
```text
src/
├── app/                # Next.js App Router 页面、全局布局、PWA manifest
├── domain/             # 纯 TypeScript 业务逻辑（零 DOM / 零浏览器 API 依赖，100% 可单测）
│   ├── constants.ts    # 主题、纹样、版式、分栏等常量定义
│   ├── schemas.ts      # Zod Schema 与核心类型（Single Source of Truth）
│   ├── schedule.ts     # 起止时间校验、状态分类（待办/已逾期/已完成）、格式化
│   ├── piles.ts        # 双列卡摞计算、拖拽叠放/插列/整摞移动纯函数
│   ├── cards.ts        # 卡片增删改、完成/撤销完成、软删除/恢复、示例数据生成
│   ├── assistant.ts    # 任务助手指令解析与执行纯函数
│   └── backup.ts       # JSON 备份导出、Zod 校验与安全合并/导入
├── storage/            # 存储适配层（隔离界面与底层持久化）
│   ├── repository.ts   # WorkspaceRepository 统一接口契约
│   ├── migrate.ts      # 旧版 MVP (v1) localStorage 数据无损自动迁移至 v2
│   └── localRepository.ts  # V1.0 浏览器本机存储实现（含跨标签页监听）
├── lib/                # 浏览器端能力模块
│   ├── art.ts          # Canvas 3D 浮雕光照、压印与墨金/玻璃装饰纹样引擎（带缓存）
│   └── weather.ts      # Open-Meteo 地理编码与今日天气查询（带 Abort/超时/Zod 校验）
├── components/         # React 视图组件（薄 UI 层，不直接触碰 localStorage）
└── styles/             # 模块化样式（tokens / cards / editions / workspace）
```

## 3. 云同步就绪的数据模型（Schema v2）
每张卡片采用标准字段 + 云同步元数据：
- `id: string`（UUID，支持离线生成且全局唯一）
- `serial: number`（票根等版式展示序号）
- `title / start / deadline / body / mood / weather / weatherDay / place`
- `look: { theme, pattern, edition? }`
- `layout?: { page, pile, rank, column }`
- `completed: string | null`（ISO 时间戳）
- **云同步预留字段**：
  - `createdAt: string`（ISO）
  - `updatedAt: string`（ISO，冲突解决依据）
  - `deletedAt: string | null`（软删除墓碑，保障多端同步删除语义与撤销删除）
  - `schemaVersion: 2`

### 向后兼容策略
若检测到旧版 MVP 在 `rixu.workbench.v1` 中写入的数据（缺少 `createdAt / updatedAt / deletedAt / schemaVersion`），`migrate.ts` 会在读取时自动无损升级为 Schema v2，老用户数据一张不丢。

### M1 多账号云同步

个人卡片、预设库、待发送事件和最近同步游标按本机账号一起保存。首次登录时合并访客工作台，示例卡片使用独立存储键。同步协议与冲突处理位于 `src/domain/sync.ts`，浏览器通过 `src/lib/syncClient.ts` 请求同域 API。

`server/` 独立构建并托管静态页面。PostgreSQL 在事务中按用户串行合并，使用服务端写入游标拉取增量，卡片本身按客户端修改时间解决冲突。行为事件为后续复盘提供历史记录。部署与备份见 [云同步部署指南](./CLOUD_SYNC.md)。
