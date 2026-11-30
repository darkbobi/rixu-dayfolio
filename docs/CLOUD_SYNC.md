# 日序云同步部署

准备一台 Ubuntu LTS 服务器，将仓库放在 `/opt/rixu-dayfolio`。在域名管理面板中添加 A 记录，指向服务器公网 IPv4 地址。如果配置 AAAA 记录，IPv6 地址也应能访问同一台服务器。云安全组和防火墙需允许入站 TCP 80、443。Caddy 会自动申请和续期证书。

## 安装 Docker 与 Compose

在全新 Ubuntu 服务器执行以下命令。已有 Docker Engine 和 Compose 插件时可直接进入配置步骤。[Docker 官方 Ubuntu 安装说明](https://docs.docker.com/engine/install/ubuntu/)

```sh
sudo apt update
sudo apt install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
```

## 配置与启动

```sh
cd /opt/rixu-dayfolio
umask 077
cp .env.example .env
openssl rand -hex 32
nano .env
```

将域名填入 `DOMAIN`，把生成的随机值填入 `POSTGRES_PASSWORD`。设置 `INVITE_CODE` 后，注册时需要填写邀请码。留空即开放注册。公网 HTTPS 使用 `COOKIE_SECURE=true`。数据库密码在首次初始化数据卷时生效。

```sh
sudo docker compose up -d --build
sudo docker compose ps
sudo docker compose logs --tail=60 app caddy
```

用浏览器打开域名下的 `/api/health`，应看到 `{"database":"connected"}`。打开首页，点「云同步」注册。在另一台设备登录同一账号，切回前台即可拉取最新卡片。首次登录会合并本机个人卡片，预设库按整库修改时间取新。退出后进入独立的本机工作台，重新登录原账号可继续之前的离线修改。数据库和证书由命名卷保存，日常升级可再次执行上述构建启动命令。

## 每日备份

以管理员身份创建备份目录，使用 `sudo crontab -e` 添加下面的任务。示例每天按服务器本地时间 03:15 运行，先写临时文件，成功后再改名。[PostgreSQL 16 备份说明](https://www.postgresql.org/docs/16/app-pgdump.html)

```sh
sudo install -m 0700 -d /var/backups/dayfolio
```

```cron
15 3 * * * cd /opt/rixu-dayfolio && umask 077 && f=/var/backups/dayfolio/$(date +\%F).dump && /usr/bin/docker compose exec -T postgres pg_dump -U dayfolio -d dayfolio -Fc > "$f.tmp" && mv "$f.tmp" "$f"
```

定期将备份复制到独立存储，并在单独的空数据库中试恢复。查看备份目录清单可执行以下命令，将文件名替换为实际日期。

```sh
sudo sh -c 'docker compose exec -T postgres pg_restore --list < /var/backups/dayfolio/日期.dump'
```

## 本地调试

前后端分别执行 `npm ci`。后端进入 `server/`，设置 `DATABASE_URL` 指向开发数据库，设置 `PORT=3001`、`CORS_ORIGIN=http://localhost:3000`、`COOKIE_SECURE=false`，执行 `npm run build` 和 `npm start`。前端设置 `NEXT_PUBLIC_SYNC_ORIGIN=http://localhost:3001` 后运行 `npm run dev`。同域部署时无需配置这两个来源变量。`STATIC_DIR` 可指定静态导出目录。

## 正式版本自动更新

现有离线安装使用此方式更新应用。维护者在 GitHub Actions 的 CI 页面选择 main 并手动运行工作流，即发布一次正式版本。普通提交只测试，GitHub Pages 的演示站独立构建。正式镜像面向 amd64，测试通过后发布到 GitHub Releases。

在已部署的 Ubuntu 服务器执行一次以下命令。安装器记录现有部署目录，启动系统定时器，每五分钟检查正式版本。请确保服务器可访问 GitHub API 和 Release 附件。数据库和 Caddy 继续使用现有配置。

```bash
curl -fL --retry 2 https://github.com/darkbobi/rixu-dayfolio/releases/latest/download/update-cloud.sh -o /tmp/dayfolio-update.sh && sudo bash /tmp/dayfolio-update.sh --install "$HOME/deploy-darkbobi"
```

可用 `sudo journalctl -u dayfolio-update -n 30 --no-pager` 查看更新日志，通过网站的 `/version.json` 查看运行版本。新容器启动后会校验版本号及数据库连接，检查失败则恢复前一版应用。需要停用时执行 `sudo systemctl disable --now dayfolio-update.timer`。
