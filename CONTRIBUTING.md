# 参与日序

使用 Node.js 22 的最新补丁版。前端在仓库根目录运行 `npm ci`，如需调试云功能，再到 `server/` 运行一次 `npm ci`。前端入口是 `npm run dev`，数据库与本地双端联调步骤见[快速上手](README.md#快速上手)。

## 修改代码

- `src/domain/` 保持纯 TypeScript。把日期、分类、卡摞、数据迁移等规则写成可单测的函数，浏览器 API 和 React 留在外层。
- 组件通过 `src/storage/` 的 Repository 接口读写数据。所有进入业务状态的外部输入（包括本机记录、导入的 JSON、天气与云端响应）先经 Zod 校验。
- 保持 `strict` 和 `noUncheckedIndexedAccess`，通过类型收窄处理边界。禁止使用 `any`、随意的 `as unknown as` 和硬编码密钥、令牌。
- 修改日期归类、拖拽、卡片操作、迁移、备份恢复或助手指令时，为相应核心逻辑补 Vitest 测试。
- 保留 85.60 / 53.98 卡面比例和六套版式。改交互时同时检查键盘操作、焦点和 `prefers-reduced-motion`；界面文字保持简洁、温和的中文。

完整工程约束见 [AGENTS.md](AGENTS.md)。

## 提交前验证

从仓库根目录开始。首次运行 E2E 先安装 Chromium。

```sh
npx playwright install chromium
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
```

E2E 会自行启动静态服务器，读取上一步生成的 `out/`。本地构建请使用默认根路径，将 `NEXT_PUBLIC_BASE_PATH` 留空。后端使用独立锁文件和测试配置。

```sh
cd server
npm ci
npm run typecheck
npm test
npm run build
```

## 更新展示图

在根目录完成默认路径的生产构建并安装 Chromium 后，运行 `node scripts/capture-showcase.mjs`。脚本在全新浏览器上下文中打开示例工作台，将三张 PNG 写入 `docs/assets/`。它固定日期和时区，按两倍像素密度截取工作台及预设，并将分享图导出为 1280 × 640。分享图可上传到 GitHub 仓库 Settings → Social preview。

提交 PR 时说明可观察到的变化、验证结果；若调整了交互，请附能复现变化的操作或截图。
