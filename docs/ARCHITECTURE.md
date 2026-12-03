# 日序的架构与数据流

## 从一张卡开始

Next.js App Router 将站点静态导出到 `out/`。浏览器中的 `Workbench` 管理卡片和工作台状态，`AppShell` 提供顶栏、桌面侧栏和窄屏抽屉。示例与个人工作台使用独立的本机存储。静态站可以单独部署；自托管时由 Hono 同时提供页面与同域 API。

1. **交互** · `src/components/` 接收长按、拖动、键盘或表单输入，调用领域函数计算新的卡片状态。卡面由 `TaskCardView` 渲染，样式在 `src/styles/`；纹样取自 `public/plates/`，由 `src/lib/art.ts` 选取。
2. **规则** · `src/domain/` 只包含 TypeScript。`schedule.ts` 处理日期归类，`piles.ts` 计算双列与叠放，`cards.ts` 处理增删改、完成与撤销，`backup.ts` 处理备份。输入结构由 Zod Schema 描述。
3. **落盘** · 组件通过 `src/storage/` 的 Repository 接口保存结果。`localRepository.ts` 管理本机工作台、预设和同步元数据，并通知其他标签页。`migrate.ts` 校验旧记录，补齐 Schema v2 字段。
4. **离线重开** · 构建后的 `scripts/prepare-offline.mjs` 枚举静态资源并生成带版本的 Service Worker。生产站点首次联网缓存完成后，离线导航可使用同一版本的 HTML、字体、脚本和卡面纹样。

## 个人工作台如何同步

卡片保留 `id`、`serial`、外观 `look` 和可选的卡摞位置 `layout`。同步依赖 `createdAt`、`updatedAt`、`deletedAt` 和 `schemaVersion`。删除留下墓碑，便于其他设备收到删除状态。

`CloudSync` 从 Repository 取出变更，经 `src/lib/syncClient.ts` 发往 `POST /api/sync`。服务端在 PostgreSQL 事务中按用户合并，以服务端游标返回增量。卡片按各自的修改时间解决冲突，预设库按整库修改时间取新。浏览器确认响应后保存游标和待发送事件。重新联网或回到前台会触发同步。首次登录时合并访客的个人卡片，示例卡留在本机。

## 助手、复盘与收件箱

- 本地指令由 `src/domain/assistant.ts` 解析。配置模型后的云端对话经 `server/src/agent.ts` 生成结构化提案，用户在助手弹窗中选择并确认应用。`src/domain/agent/` 定义提案结构、执行规则以及复盘和收件箱的数据格式。
- `server/src/reviews.ts` 使用个人卡片和行为事件生成日、周复盘。定时任务按用户时区检查计划；已开启推送的自动复盘交给 `notify.ts` 发送。生成规则由 `server/src/rules.ts` 按账号保存。
- 快捷收件箱走独立的写入入口。持有专用 Bearer 令牌的调用者可向 `POST /api/inbox` 提交 `{"text":"整理读书会提纲"}`。服务端在事务中保存新卡和对应事件，供设备后续同步。

## 构建与验证

CI 在 Node.js 22 上运行前端 ESLint、TypeScript、Vitest、静态构建与 Playwright 桌面和移动端测试，也独立验证后端类型、单测和构建。Pages 工作流使用仓库子路径导出静态演示站。自托管镜像包含默认根路径的静态产物和服务端程序。

[贡献与验证命令](../CONTRIBUTING.md) · [部署与备份](CLOUD_SYNC.md) · [产品范围](PRD.md)
