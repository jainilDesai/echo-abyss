#!/bin/zsh
# Double-click to play. Installs on first run, then opens the game in Chrome.
cd "${0:A:h}" || exit 1
command -v npm >/dev/null || { echo "Node.js 22 or newer is needed: https://nodejs.org"; read -k1; exit 1; }
[ -d node_modules ] || npm ci || { read -k1; exit 1; }
npm run build || { read -k1; exit 1; }
(sleep 1.5; open -a "Google Chrome" http://localhost:4174 || open http://localhost:4174) &
echo "Close this window or press Ctrl+C to stop the game."
exec npx vite preview --port 4174 --strictPort
