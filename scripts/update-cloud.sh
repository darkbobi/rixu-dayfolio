#!/bin/bash
set -euo pipefail

# Ubuntu 上已运行的日序 Compose 项目。首次安装会锁定当前部署目录。
if [[ $(id -u) != 0 ]]; then echo '请使用 sudo 运行。' >&2; exit 1; fi
if [[ ${1:-} == --install ]]; then
  installer=$(realpath "$0")
  cd "${2:?请提供现有部署目录}"
  test -f compose.yaml && test -f .env || { echo '找不到现有部署配置'; exit 1; }
  docker compose -p rixu-dayfolio ps --status running --services | grep -qx postgres
  install -d -m 0700 /var/lib/dayfolio-update
  pwd -P > /var/lib/dayfolio-update/directory
  if [[ -n ${3:-} ]]; then
    source_dir=$(realpath "$3")
    (cd "$source_dir" && sha256sum --strict -c SHA256SUMS)
    grep -Eq '^dayfolio-[0-9a-f]{40}$' "$source_dir/tag"
    seed=$(mktemp -d /var/lib/dayfolio-update/seed.XXXXXXXX)
    install -m 0600 "$source_dir"/{tag,SHA256SUMS,dayfolio-app.tar.gz} "$seed/"
    printf '%s\n' "$seed" > /var/lib/dayfolio-update/initial-release
  fi
  install -m 0755 "$installer" /usr/local/sbin/dayfolio-update
  cat >/etc/systemd/system/dayfolio-update.service <<'UNIT'
[Unit]
Description=Update Dayfolio from a tested GitHub release
After=network-online.target docker.service
Requires=docker.service
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/dayfolio-update
TimeoutStartSec=20min
UNIT
  cat >/etc/systemd/system/dayfolio-update.timer <<'UNIT'
[Unit]
Description=Check for Dayfolio releases
[Timer]
OnBootSec=1min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now dayfolio-update.timer
  systemctl start dayfolio-update.service
  exit
fi

cd "$(cat /var/lib/dayfolio-update/directory)"
exec 9>/var/lib/dayfolio-update/lock
flock -n 9 || exit 0
repo=https://github.com/darkbobi/rixu-dayfolio
fetch=(curl --fail --silent --show-error --location --retry 2 --connect-timeout 12 --max-time 600)
seed_file=/var/lib/dayfolio-update/initial-release
if [[ -f $seed_file ]]; then
  seed=$(cat "$seed_file")
  tag=$(cat "$seed/tag")
else
  latest=$("${fetch[@]}" https://api.github.com/repos/darkbobi/rixu-dayfolio/releases/latest)
  tag=$(python3 -c 'import json,sys; print(json.load(sys.stdin)["tag_name"])' <<<"$latest")
fi
finish_seed() {
  if [[ -f $seed_file ]]; then rm -f "$seed_file"; rm -rf -- "$seed"; fi
}
[[ $tag =~ ^dayfolio-([0-9a-f]{40})$ ]] || { echo '发布标签无效'; exit 1; }
sha=${BASH_REMATCH[1]}
compose=(docker compose -p rixu-dayfolio)
probe() {
  "${compose[@]}" exec -T app node -e '
    (async () => {
      const base = "http://127.0.0.1:3000";
      for (const [path, key, expected] of [["/version.json", "revision", process.argv[1]], ["/api/health", "database", "connected"]]) {
        const r = await fetch(base + path, {signal: AbortSignal.timeout(3000)});
        if (!r.ok || (await r.json())[key] !== expected) process.exit(1);
      }
    })().catch(() => process.exit(1))' "$sha"
}
if [[ -f compose.override.yaml ]] && grep -qx "    image: dayfolio-app:$sha" compose.override.yaml && probe; then finish_seed; exit 0; fi
if [[ -e compose.override.yaml ]] && ! grep -Eq '^# dayfolio-managed-(static-site|image)$' compose.override.yaml; then
  echo '发现自定义覆盖配置，已保留原文件。' >&2; exit 1
fi
stage=$(mktemp -d .dayfolio-update.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
download_asset() {
  local name=$1 url
  if [[ -f $seed_file ]]; then cp "$seed/$name" "$stage/$name"; return; fi
  url=$(python3 -c 'import json,sys; print(next(a["url"] for a in json.load(sys.stdin)["assets"] if a["name"]==sys.argv[1]))' "$name" <<<"$latest")
  "${fetch[@]}" -H 'Accept: application/octet-stream' "$url?revision=$sha" -o "$stage/$name" ||
    "${fetch[@]}" "$repo/releases/download/$tag/$name" -o "$stage/$name"
}
download_asset SHA256SUMS
grep -Eq '^[0-9a-f]{64}  dayfolio-app\.tar\.gz$' "$stage/SHA256SUMS"
download_asset dayfolio-app.tar.gz
(cd "$stage" && sha256sum --strict -c SHA256SUMS)
docker load -i "$stage/dayfolio-app.tar.gz"
docker image inspect "dayfolio-app:$sha" >/dev/null
printf '# dayfolio-managed-image\nservices:\n  app:\n    image: dayfolio-app:%s\n' "$sha" > "$stage/candidate.yaml"
up=(up -d --no-deps --no-build --pull never app)
if "${compose[@]}" -f compose.yaml -f "$stage/candidate.yaml" "${up[@]}"; then
  for i in {1..15}; do
    if probe; then mv "$stage/candidate.yaml" compose.override.yaml; finish_seed; echo "已更新至 $sha"; exit 0; fi
    sleep 2
  done
fi
echo '新版健康检查失败，正在恢复上一版应用。' >&2
"${compose[@]}" "${up[@]}"
exit 1
