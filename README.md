<div align="center">
  <img src="public/icon.svg" alt="" width="72" height="72">
  <h1>日序 · DAYFOLIO</h1>
  <p>把一天的事写成卡片，叠在一起，做完一件就按下一枚印记。</p>
  <p>
    <a href="https://github.com/darkbobi/rixu-dayfolio/actions/workflows/ci.yml"><img alt="CI 状态" src="https://github.com/darkbobi/rixu-dayfolio/actions/workflows/ci.yml/badge.svg?branch=main"></a>
    <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-53664f"></a>
    <img alt="Node 22" src="https://img.shields.io/badge/Node-22-595b52">
  </p>
  <p><strong><a href="https://darkbobi.github.io/rixu-dayfolio/">在线体验（零登录）</a></strong> · <a href="#self-host">Docker 一键自托管</a> · <a href="docs/ARCHITECTURE.md">架构文档</a> · <a href="README.en.md">English</a></p>
  <img src="docs/assets/hero-workbench.png" alt="示例工作台全貌。左侧切换任务分区，右侧双列卡摞展示实验和读书会计划" width="960">
</div>

## 在桌面上，给每件事一个位置

握住卡片的手柄，拖到另一张卡上，两件事就叠成一摞。露出的卡边仍看得见日期和标题，轻点就能抽到前面。拖到插入线可以把卡片单独摆放；触屏上也可以轻点手柄选择位置。

按住前景卡 **850 毫秒**，压印走完，这张卡就收进「已完成」。用键盘时，聚焦卡片后长按空格也能完成；如果按早了，可以在卡片编辑窗口撤销完成。

<!-- 录屏位 1 · docs/assets/drag-stack.mp4 · 2–3 秒。示例工作台中，用手柄把一张前景卡拖到相邻卡面后松开，停在新卡摞上。上传短片到 GitHub 后，在此插入附件链接。 -->
<!-- 录屏位 2 · docs/assets/hold-complete.mp4 · 2–3 秒。在示例工作台静置半秒，按住前景卡至少 850ms，保留完整压印和移入已完成的反馈。上传短片到 GitHub 后，在此插入附件链接。 -->

同一张「挑选读书会篇目」，换一种版式就有另一副面孔。下面六张取自工作台的「外观预设」，从左到右、从上到下依次为渐变浮雕、墨金鎏纹、雾光玻璃、瑞士展签、日程票根和夜色烫箔。

![六套真实预设对照：relief、gilt、glass、grid、ticket、foil](docs/assets/editions-showcase.png)

## 为什么是日序

- **一张卡的尺度。** 卡面沿用实体卡的 85.60 × 53.98 比例。时间、正文和线纹各有位置，还可以记下心情、地点和天气。
- **本地优先。** 第一张卡就存在当前浏览器。生产版 PWA 首次联网完成缓存后，可以离线重开和编辑；JSON 备份可以带走或恢复工作台。
- **需要时再同步。** 自托管实例上，同一账号可以在多台设备间同步个人卡片和外观预设。示例工作台独立保存，可以放心试手。
- **让 AI 先提案。** 云端对话把建卡、改卡等操作列成提案，由你选择并确认应用。只想快记时，本地指令也能直接处理「新增 14:00 读书会」。
- **让复盘按时送到。** 在自托管账号中开启日复盘或周复盘，选定时区和时间，再按需接入飞书、企业微信或钉钉群机器人。服务端每十分钟检查一次计划。
- **从别处递进一张卡。** 在任务助手的快捷收件箱生成专用令牌，快捷指令或脚本即可向 `POST /api/inbox` 提交一段文字。收件成功后，新卡会同步到个人工作台。

## 快速上手

### 直接体验

打开演示站即可整理示例卡。点「开始使用」进入个人工作台，之后可在右上角「操作说明与数据管理」来回切换。演示站是静态站点，数据保存在当前浏览器；账号、定时复盘和收件箱需要自托管后端。[打开在线工作台](https://darkbobi.github.io/rixu-dayfolio/)

### 本地开发

使用 Node.js 22 的最新补丁版，在仓库根目录运行以下命令，然后打开 `http://localhost:3000`。

```sh
npm ci
npm run dev
```

如需调试同步，先准备一个可写的 PostgreSQL 开发数据库。下例使用 POSIX shell，在第二个终端启动后端，将连接串替换为自己的开发库。

```sh
cd server
npm ci
npm run build
DATABASE_URL='postgresql://USER:PASSWORD@localhost:5432/dayfolio' \
  PORT=3001 CORS_ORIGIN=http://localhost:3000 COOKIE_SECURE=false npm start
```

回到前端终端，用 `NEXT_PUBLIC_SYNC_ORIGIN=http://localhost:3001 npm run dev` 重启前端。

<a id="self-host"></a>

### Docker 一键自托管

准备一台装有 Docker Engine 和 Compose 插件的服务器，把域名解析到它并开放 TCP 80、443。以下命令在仓库根目录运行。

```sh
umask 077
cp .env.example .env
openssl rand -hex 32
```

编辑 `.env`，**必填** `DOMAIN`（不带协议的域名）和 `POSTGRES_PASSWORD`（可用上一步生成的随机值）。其余配置可沿用示例。

- `INVITE_CODE` 留空即开放注册，填写后注册需要邀请码。公网 HTTPS 保持 `COOKIE_SECURE=true`。
- `LLM_API_KEY` 留空时，助手使用本地指令，复盘仍可生成统计摘要。接入兼容模型时再设置服务端的密钥、`LLM_BASE_URL` 和 `LLM_MODEL`。
- `REVIEW_SCHEDULER_ENABLED` 默认开启。用户在复盘设置中单独选择计划和推送渠道。

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
```

Compose 读取根目录的 `compose.yaml`，启动 Caddy、应用和 PostgreSQL。访问 `https://你的域名/api/health`，看到 `{"database":"connected"}` 后即可在首页「云同步」注册。[完整部署、备份与升级说明](docs/CLOUD_SYNC.md)

## 当前状态与路线图

- **可以直接用** · 每日计划的建卡、抽卡、叠摞、完成与撤销，外观预设、搜索、JSON 导入导出、离线工作台和本地指令。
- **自托管后可用** · 账号与增量同步、生成规则、日周复盘、Webhook 和快捷收件箱。配置模型后可用对话提案，入口在「任务助手」弹窗。
- **规划中** · 「随心记」的灵感与日记整理、「卡片夹」的模板与归档。目前两个一级入口展示占位页。「AI助手」一级页也保留了规划视图，可点「打开任务助手」使用现有功能。

## 工程架构与文档

```mermaid
flowchart LR
  UI["React 工作台"] --> D["纯 TypeScript 领域逻辑"]
  UI --> R["WorkspaceRepository"]
  R <--> L["浏览器本机存储"]
  UI --> S["账号同步客户端"]
  S <--> R
  S <-->|HTTPS 增量同步| API["自托管 Hono API"]
  API <--> PG[("PostgreSQL")]
  API --> M["可选模型服务"]
  API --> W["复盘 Webhook"]
```

- 从一张卡的状态更新读起，见[架构与数据流](docs/ARCHITECTURE.md)。
- 接入账号、数据库与 HTTPS，见[云同步部署指南](docs/CLOUD_SYNC.md)。
- 核对功能边界与规划，见[产品说明](docs/PRD.md)。
- 运行验证、重新生成展示图，见[贡献指南](CONTRIBUTING.md)。项目采用 [MIT License](LICENSE)。
