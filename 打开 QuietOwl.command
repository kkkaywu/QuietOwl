#!/bin/zsh
set -eu
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0])>=24?0:1)'; then
  echo "QuietOwl 需要 Node.js 24 或更高版本。"
  exit 1
fi
if [[ ! -x node_modules/.bin/vite ]]; then
  echo "首次使用请在项目目录执行 npm ci --ignore-scripts。"
  exit 1
fi
if [[ "${1:-}" = "--check" ]]; then
  exec npm run check
fi
port="${QUIETOWL_PORT:-4317}"
if [[ "$port" != <1024-65535> ]]; then
  echo "QUIETOWL_PORT 需要 1024 到 65535 之间的端口号。"
  exit 1
fi
url="http://127.0.0.1:$port/"
if /usr/bin/curl --noproxy '*' --silent --fail --max-time 2 "$url" | /usr/bin/grep -q '<title>QuietOwl · 个人情报</title>'; then
  exec /usr/bin/open "$url"
fi
npm run build
echo "保持此窗口开启即可使用 QuietOwl，按 Control+C 可停止服务。"
exec node apps/server/src/main.ts --open
