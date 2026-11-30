# ClaudeGate — private isolated coding workspace

ClaudeGate is a private Next.js application with two roles (one administrator and one friend account), a SQLite-backed session/audit store, an administration dashboard, and a separate WebSocket terminal service that launches a resource-limited Docker container.

**Important boundary:** ClaudeGate does not relay, store, or proxy credentials from an administrator's personal Claude Pro subscription. The runner image includes the official Claude Code CLI, but the person using the workspace must authenticate with their own authorized Claude account. The application does not currently have an official Anthropic subscription-usage integration; the 45%/50% values are policy targets only. Manual terminal blocking works; automatic blocking based on actual Claude Pro usage does not.

## Requirements

- Node.js 22 LTS (recommended for Next.js 16 and the native terminal dependencies)
- npm
- Docker Engine/CLI available to the ClaudeGate server process
- A Linux host for `node-pty` and Docker

The included GitHub Codespaces devcontainer configures Docker-outside-of-Docker and forwards ports 3000 and 3001. Codespaces free compute quotas still apply; this is a development/lab environment, not permanent free 24/7 hosting.

## 1. Create credentials

Copy the sample environment:

```bash
cp .env.example .env.local
```

Generate two password hashes in an interactive terminal (the script hides typed characters; use different passwords of at least 14 characters):

```bash
node scripts-hash-password.mjs
node scripts-hash-password.mjs
```

Generate a signing secret:

```bash
openssl rand -base64 48
```

Put the results in `.env.local`:

```dotenv
SESSION_SECRET=...generated-secret...
ADMIN_USERNAME=admin
ADMIN_PASSWORD_HASH=...first-bcrypt-hash...
FRIEND_USERNAME=friend
FRIEND_PASSWORD_HASH=...second-bcrypt-hash...
DATABASE_PATH=.data/claudegate.sqlite
APP_ORIGIN=http://localhost:3000
TERMINAL_PORT=3001
TERMINAL_HOST=0.0.0.0
TERMINAL_IDLE_MINUTES=30
```

Do not commit `.env.local`, passwords, hashes, session secrets, browser cookies, or provider credentials. The SQLite database is created on first server request. Initial account values are seeded once; after that, user state is stored in SQLite.

## 2. Install dependencies

```bash
npm install
```

The `node-pty` dependency has a native component. On Linux, ensure Python 3, `make`, and a C/C++ toolchain are available. The included Codespaces devcontainer installs these build tools.

## 3. Start in GitHub Codespaces

1. Create a private GitHub repository and upload the ClaudeGate project.
2. Create a Codespace from the repository. The included `.devcontainer/devcontainer.json` enables Docker-outside-of-Docker and configures public forwarding for ports 3000 and 3001 (subject to account/organization policy).
3. Create and configure `.env.local` using step 1.
4. Run:

```bash
npm run codespace
```

The script checks Docker, builds the isolated runner image, starts the terminal WebSocket service, and starts Next.js. It also derives the exact `APP_ORIGIN` from the Codespaces environment. Open the forwarded port 3000 URL to use ClaudeGate. The terminal client derives the port 3001 WebSocket URL from the standard `app.github.dev` hostname.

For local development on Linux, set `APP_ORIGIN=http://localhost:3000`, build the runner with `docker build -t claudegate-runner:latest ./runner`, then run `npm run dev` and `npm run terminal` in two separate terminals.

For other hosting providers, set `NEXT_PUBLIC_TERMINAL_WS_URL` to the WebSocket base URL, such as `wss://terminal.example.com`, and configure `APP_ORIGIN` to the exact browser origin, without a trailing slash.

**Both forwarded ports are internet-facing when set to Public.** Port 3000 is protected by account login. Port 3001 is protected by short-lived, single-use signed tickets and an exact `Origin` check. Do not expose either port before configuring a strong `SESSION_SECRET`, correct `APP_ORIGIN`, account passwords, and the runner image. Use HTTPS for any shared environment.

## 4. Accounts and administration

- `ADMIN_USERNAME` / `ADMIN_PASSWORD_HASH`: administrator.
- `FRIEND_USERNAME` / `FRIEND_PASSWORD_HASH`: the single friend account.
- There is no public registration.
- The administrator dashboard can disable the friend account, block/unblock the terminal, and reset the friend's password.
- Disabling the account revokes active sessions. Blocking the terminal causes the terminal service to terminate the current runner within a few seconds.
- Login attempts are limited to five failures per IP within a 15-minute window.
- Sessions expire after eight hours; password changes revoke the previous sessions.

## 5. Terminal behaviour

- The friend signs into ClaudeGate and opens `/terminal`.
- ClaudeGate issues a one-time WebSocket ticket valid for 60 seconds.
- The terminal service starts or reconnects to the single friend runner container.
- The Docker container runs as UID 10001, with CPU/memory/PID limits and no host project mount or Docker socket.
- The container root filesystem is read-only. Only two named volumes are mounted: `claudegate-workspace` at `/workspace` and `claudegate-home` at `/home/dev`.
- Workspace files and the friend's own CLI login state persist in those volumes.
- User input refreshes the 30-minute idle timer. Terminal output alone does not. After 30 minutes without user input, the runner is stopped; workspace files remain.
- A single interactive terminal session is supported at a time.

The runner image installs Claude Code using Anthropic's documented native Linux installer. On first use, Claude Code prompts the user to log in. The friend must authenticate with their own authorized account. ClaudeGate does not inject the administrator's personal Pro session or API key.

## 6. Usage monitor status

The dashboard intentionally reports Anthropic usage as **not configured**. The 45% warning and 50% block thresholds are targets only. No official, public API is configured here to read a personal Claude Pro pool and enforce a precise hard cap. Do not treat the dashboard target as measured usage. Manual blocking is available from the dashboard.

## 7. Persistence and deployment notes

- Keep `.data/claudegate.sqlite` on persistent storage. Back it up securely.
- Keep Docker named volumes `claudegate-workspace` and `claudegate-home` if you want to preserve the workspace.
- Codespaces has monthly compute/storage limits and can stop automatically. This project does not turn Codespaces into permanent free hosting; the owner may need to restart it after it stops.
- For a real internet-facing deployment, use a maintained Linux VPS or managed container host, HTTPS, backups, OS updates, firewall rules, and a security review. Do not expose a general-purpose terminal to the public internet without reviewing the threat model.

## Useful commands

```bash
# Check Docker availability
docker info

# List the runner container (when active)
docker ps --filter name=claudegate-friend

# Inspect persistent volumes
docker volume ls --filter name=claudegate

# Stop active runner containers manually
docker ps -q --filter name=claudegate-friend | xargs -r docker stop
```
