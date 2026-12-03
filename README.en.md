<p align="center"><img src="public/icon.svg" width="64" alt=""></p>
<h1 align="center">Dayfolio · 日序</h1>
<p align="center">A local-first personal planner with a tactile card UI.</p>
<p align="center"><a href="https://darkbobi.github.io/rixu-dayfolio/">Try the demo</a> · <a href="#self-host">Self-host with Docker</a> · <a href="README.md">中文</a></p>

![Dayfolio demo workspace with two columns of task cards](docs/assets/hero-workbench.png)

Drag a task onto another to make a pile. Tap an exposed edge to bring that card forward, or hold the front card for 850 ms to stamp it complete. Six editions share the proportions of a physical card (85.60 × 53.98). The interface is in Chinese.

**Start on one device.** The static demo opens without an account. Choose **开始使用** to start your own workspace. Sample and personal cards are stored separately in your browser. Once the production PWA has cached its assets, you can reopen it offline. JSON export and import let you move a backup between browsers.

**Add a self-hosted backend.** Caddy, a Node.js API and PostgreSQL provide account-based sync. Enable daily or weekly reviews and send them to Feishu, WeCom or DingTalk. A token-authenticated inbox accepts text from shortcuts and scripts. With a model configured, chat returns **AI proposals** for you to review and apply. Without a model key, the planner still supports local commands. Notes and the card library currently have placeholder views.

### Run locally

With a current Node.js 22 release, run `npm ci` and `npm run dev` from the repository root, then open `http://localhost:3000`. The local planner runs without a database.

### Self-host

Point a domain at a server with Docker Compose and allow inbound TCP 80 and 443. In the repository root, copy `.env.example` to `.env`. Set **DOMAIN** to the bare domain and **POSTGRES_PASSWORD** to a strong random value. An empty `INVITE_CODE` allows open registration. Leave `LLM_API_KEY` empty for local commands.

```sh
docker compose config --quiet
docker compose up -d --build
```

Open `https://YOUR_DOMAIN/api/health` and check for `{"database":"connected"}`. The **云同步** button on the home screen opens account registration and sign-in. [Deployment and backups (中文)](docs/CLOUD_SYNC.md)

[Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [MIT License](LICENSE)
