#!/usr/bin/env bash
set -euo pipefail

if [[ ! -f .env.local ]]; then
  echo "Falta .env.local. Copia .env.example e configura os hashes, SESSION_SECRET e APP_ORIGIN."
  exit 1
fi

if [[ -n "${CODESPACE_NAME:-}" && -n "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]]; then
  export APP_ORIGIN="https://${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
fi

mkdir -p .data
command -v docker >/dev/null 2>&1 || { echo "Docker CLI não encontrado neste Codespace."; exit 1; }
docker info >/dev/null

echo "A construir a imagem isolada ClaudeGate…"
docker build -t "${TERMINAL_IMAGE:-claudegate-runner:latest}" ./runner

echo "A iniciar o servidor WebSocket na porta ${TERMINAL_PORT:-3001}…"
./node_modules/.bin/tsx terminal-server.ts > .data/terminal-server.log 2>&1 &
TERMINAL_PID=$!
cleanup() {
  kill "$TERMINAL_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

sleep 2
if ! kill -0 "$TERMINAL_PID" 2>/dev/null; then
  echo "O servidor de terminal não iniciou. Consulta .data/terminal-server.log."
  cat .data/terminal-server.log
  exit 1
fi

echo "ClaudeGate web: porta 3000"
echo "ClaudeGate terminal: porta ${TERMINAL_PORT:-3001}"
echo "Origem configurada: ${APP_ORIGIN}"
npm run dev
