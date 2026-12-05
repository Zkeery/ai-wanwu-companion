#!/usr/bin/env bash
# Frontend-only release for the shared-host layout on 101.96.210.187. Run as root.
# Backend, Nginx, databases, model config (/etc/wanwu-partner/.env) and /dream stay untouched.
# Usage: sudo bash deploy-frontend-only.sh [branch]
set -euo pipefail

BRANCH="${1:-cursor/courtyard-night-roam-d0de}"
REPO="${WANWU_REPO:-https://github.com/Zkeery/ai-wanwu-companion.git}"
ROOT="${WANWU_ROOT:-/opt/wanwu-partner}"
APP="$ROOT/app/frontend"
NODE_BIN="$ROOT/runtime/node/bin"
ENV_FILE="${WANWU_FRONTEND_ENV:-/etc/wanwu-partner/frontend.env}"
UNIT=wanwu-partner-frontend
PORT=3020
CANDIDATE_PORT=3121
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$ROOT/private/frontend-release-$STAMP"
BACKUP="$ROOT/backups/frontend-release-$STAMP"

fail() { echo "停止：$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail "请用 root 运行：sudo bash $0"
[ -x "$NODE_BIN/node" ] && [ -x "$NODE_BIN/npm" ] || fail "找不到 $NODE_BIN/node"
[ -f "$ENV_FILE" ] || fail "找不到 $ENV_FILE"
[ -f "$APP/.next/standalone/server.js" ] || fail "当前前端不在 $APP/.next/standalone"
for unit in wanwu-partner-backend "$UNIT"; do systemctl is-active --quiet "$unit" || fail "$unit 当前没在运行，先检查再发布"; done
command -v git >/dev/null && command -v python3 >/dev/null && command -v curl >/dev/null || fail "需要 git、python3、curl"
free_kb=$(df -Pk "$ROOT" | awk 'NR==2{print $4}')
[ "$free_kb" -gt 3000000 ] || fail "磁盘剩余不足 3GB"
export PATH="$NODE_BIN:$PATH"
owner=$(stat -c %U:%G "$APP/.next")
old_build=$(cat "$APP/.next/BUILD_ID" 2>/dev/null || echo unknown)
echo "当前构建：$old_build"

echo "== 1/6 备份数据库 -> $BACKUP =="
mkdir -p "$BACKUP" && chmod 700 "$BACKUP"
python3 - "$ROOT" "$BACKUP/databases" <<'PY'
import pathlib, sqlite3, sys
root, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
out.mkdir(parents=True)
count = 0
for base in ('data', 'runtime'):
    for db in sorted((root / base).rglob('*.db')):
        if db.is_symlink() or not db.is_file():
            continue
        target = out / db.relative_to(root)
        target.parent.mkdir(parents=True, exist_ok=True)
        source = sqlite3.connect(f'file:{db}?mode=ro', uri=True, timeout=30)
        copy = sqlite3.connect(target)
        source.backup(copy)
        source.close()
        if copy.execute('pragma integrity_check').fetchone()[0] != 'ok':
            sys.exit(f'备份校验失败：{db}')
        copy.close()
        count += 1
        print(f'  已备份 {db.relative_to(root)}')
if not count:
    sys.exit('没找到任何数据库，停止')
print(f'  共 {count} 个数据库，完整性校验通过')
PY

echo "== 2/6 拉取 $BRANCH =="
git clone --quiet --depth 1 --branch "$BRANCH" "$REPO" "$WORK" || fail "从 GitHub 拉代码失败（服务器访问 GitHub 不稳定时重试即可），线上没有任何改动"
echo "  提交：$(git -C "$WORK" log --oneline -1)"

echo "== 3/6 构建前端（需要几分钟） =="
cd "$WORK/frontend"
npm ci --no-audit --no-fund --loglevel=error
(
  set -a; . "$ENV_FILE"; set +a
  export NODE_ENV=production NEXT_PUBLIC_BASE_PATH="${NEXT_PUBLIC_BASE_PATH:-/partner}"
  export BACKEND_URL="${BACKEND_URL:-http://127.0.0.1:8020}" NODE_OPTIONS=--max-old-space-size=1536
  [ "$NEXT_PUBLIC_BASE_PATH" = /partner ] || { echo "NEXT_PUBLIC_BASE_PATH 不是 /partner" >&2; exit 1; }
  node node_modules/next/dist/bin/next build
) || fail "构建失败，线上没有任何改动"
cp -a public .next/standalone/public
cp -a .next/static .next/standalone/.next/static
# Keep the previous build's hashed assets so already-open tabs keep loading.
if [ -d "$APP/.next/standalone/.next/static" ]; then cp -an "$APP/.next/standalone/.next/static/." .next/standalone/.next/static/; fi
new_build=$(cat .next/BUILD_ID)

echo "== 4/6 候选版本自检（端口 $CANDIDATE_PORT，不调用模型） =="
(
  set -a; . "$ENV_FILE"; set +a
  cd .next/standalone && PORT=$CANDIDATE_PORT HOSTNAME=127.0.0.1 NODE_ENV=production exec node server.js
) > "$WORK/candidate.log" 2>&1 &
candidate=$!
ok=""
for _ in $(seq 1 30); do
  code=$(curl -s -o "$WORK/candidate.html" -w '%{http_code}' "http://127.0.0.1:$CANDIDATE_PORT/partner" || true)
  [ "$code" = 200 ] && { ok=1; break; }
  sleep 1
done
chunk=$(grep -o '/partner/_next/static/[^"]*\.js' "$WORK/candidate.html" | head -1 || true)
chunk_code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$CANDIDATE_PORT$chunk" || true)
kill "$candidate" 2>/dev/null || true; wait "$candidate" 2>/dev/null || true
[ -n "$ok" ] && [ -n "$chunk" ] && [ "$chunk_code" = 200 ] || fail "候选版本自检没通过，线上没有任何改动（日志：$WORK/candidate.log）"
echo "  首页 200，脚本资源 200"

echo "== 5/6 切换前端并重启 $UNIT =="
chown -R "$owner" .next
mv "$APP/.next" "$BACKUP/frontend-next-live"
mv "$WORK/frontend/.next" "$APP/.next"
systemctl restart "$UNIT"
live=""
for _ in $(seq 1 30); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/partner" || true)" = 200 ] && { live=1; break; }
  sleep 1
done
if [ -z "$live" ]; then
  echo "新版本没起来，正在回滚到 $old_build" >&2
  mv "$APP/.next" "$WORK/failed-next"
  mv "$BACKUP/frontend-next-live" "$APP/.next"
  systemctl restart "$UNIT"
  fail "已回滚到旧版本，请把 journalctl -u $UNIT -n 80 的输出发给我"
fi

echo "== 6/6 完成 =="
systemctl is-active --quiet wanwu-partner-backend && echo "  后端仍在运行（未重启、未改动）"
echo "  构建 $old_build -> $new_build"
echo "  数据库备份和旧前端：$BACKUP"
echo "  回滚方法：mv $APP/.next $WORK/rolled-back-next && mv $BACKUP/frontend-next-live $APP/.next && systemctl restart $UNIT"
echo "  请打开 https://101.96.210.187/partner 检查"
