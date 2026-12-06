#!/usr/bin/env bash
# Issue a fresh invite code for the account that owns a companion, keeping its data.
# Runs the existing scripts.manage_invites as the service user; prints the code only to this terminal.
# Usage: sudo bash new-invite.sh [companion_id] [days]
set -euo pipefail

COMPANION="${1:-23}"
DAYS="${2:-90}"
BACKEND="${WANWU_BACKEND:-/opt/wanwu-partner/app/backend}"
ENV_FILE="${WANWU_BACKEND_ENV:-/etc/wanwu-partner/.env}"
SERVICE_USER="${WANWU_SERVICE_USER:-wanwu-partner}"
PY="$BACKEND/.venv/bin/python"

fail() { echo "停止：$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail "请用 root 运行：sudo bash $0"
[[ "$COMPANION" =~ ^[0-9]+$ ]] || fail "伙伴编号必须是数字"
[[ "$DAYS" =~ ^[0-9]+$ ]] && [ "$DAYS" -ge 1 ] && [ "$DAYS" -le 90 ] || fail "有效天数需在 1 到 90 之间"
[ -x "$PY" ] && [ -f "$ENV_FILE" ] || fail "找不到 $PY 或 $ENV_FILE"

as_service() {
  systemd-run --quiet --pipe --wait --collect --uid="$SERVICE_USER" --gid="$SERVICE_USER" \
    -p EnvironmentFile="$ENV_FILE" -p WorkingDirectory="$BACKEND" \
    -E HOME=/opt/wanwu-partner/runtime/home -E PYTHONDONTWRITEBYTECODE=1 "$@"
}

user_id=$(as_service "$PY" -c "
from app.core.database import SessionLocal
from app.models.models import Character
with SessionLocal() as db:
    ch = db.get(Character, $COMPANION)
    print(ch.owner_id if ch else '')
")
[ -n "$user_id" ] || fail "找不到伙伴 $COMPANION"
echo "伙伴 $COMPANION 属于账号 $user_id，正在签发 $DAYS 天有效的新邀请码…"

result=$(as_service "$PY" -m scripts.manage_invites create --user-id "$user_id" --days "$DAYS")
file=$(printf '%s' "$result" | "$PY" -c "import json,sys; print(json.load(sys.stdin).get('private_file',''))")
[ -n "$file" ] && [ -f "$file" ] || fail "签发失败：$result"
code=$("$PY" -c "import json,sys; print(json.load(open(sys.argv[1]))['code'])" "$file")

echo
echo "新邀请码（$DAYS 天有效，原账号的伙伴和聊天都保留）："
echo
echo "    $code"
echo
echo "已同时保存在服务器私有文件：$file"
echo "旧邀请码不受影响；不要把邀请码发到公开的地方。"
