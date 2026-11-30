import dotenv from 'dotenv';
dotenv.config({ path: process.env.DOTENV_CONFIG_PATH || '.env.local' });

import http from 'node:http';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { WebSocket, WebSocketServer } from 'ws';
import * as pty from 'node-pty';
import { jwtVerify } from 'jose';
import { consumeTerminalTicket, friendCanUseTerminal } from './lib/db';

const host = process.env.TERMINAL_HOST || '0.0.0.0';
const port = Number(process.env.TERMINAL_PORT || 3001);
const idleMinutes = Math.max(1, Number(process.env.TERMINAL_IDLE_MINUTES || 30));
const idleMs = idleMinutes * 60 * 1000;
const image = process.env.TERMINAL_IMAGE || 'claudegate-runner:latest';
const workspaceVolume = process.env.TERMINAL_WORKSPACE_VOLUME || 'claudegate-workspace';
const homeVolume = process.env.TERMINAL_HOME_VOLUME || 'claudegate-home';
const maxMemory = process.env.TERMINAL_MAX_MEMORY || '2g';
const maxCpus = process.env.TERMINAL_MAX_CPUS || '1.5';
const secret = process.env.SESSION_SECRET;
const allowedOrigin = process.env.APP_ORIGIN;

if (!secret || secret.length < 32 || secret.startsWith('replace-')) throw new Error('Configure SESSION_SECRET antes de iniciar o terminal server.');
if (!allowedOrigin) throw new Error('Configure APP_ORIGIN com a origem exata da aplicação web.');

interface TerminalSession {
  process: pty.IPty;
  socket: WebSocket | null;
  idleTimer: NodeJS.Timeout | null;
  lastInputAt: number;
  containerName: string;
}

let active: TerminalSession | null = null;
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

const httpServer = http.createServer((request, response) => {
  if (request.url === '/healthz') {
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify({ ok: true, terminalActive: Boolean(active), idleMinutes }));
    return;
  }
  response.writeHead(404);
  response.end('Not found');
});

function send(socket: WebSocket | null, payload: unknown) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

function killActive(reason: string) {
  const session = active;
  if (!session) return;
  if (session.idleTimer) clearTimeout(session.idleTimer);
  send(session.socket, { type: 'notice', message: reason });
  try { session.process.kill(); } catch { /* process may already have exited */ }
  try { session.socket?.close(1000, reason.slice(0, 120)); } catch { /* ignore */ }
  active = null;
}

function scheduleIdleStop(session: TerminalSession) {
  if (session.idleTimer) clearTimeout(session.idleTimer);
  const remaining = Math.max(1000, idleMs - (Date.now() - session.lastInputAt));
  session.idleTimer = setTimeout(() => {
    if (active !== session) return;
    if (Date.now() - session.lastInputAt >= idleMs) killActive(`Ambiente encerrado após ${idleMinutes} minutos sem interação. Os ficheiros do workspace foram preservados.`);
    else scheduleIdleStop(session);
  }, remaining);
  session.idleTimer.unref();
}

function createContainerPty(): TerminalSession {
  const containerName = `claudegate-friend-${crypto.randomBytes(5).toString('hex')}`;
  const args = [
    'run', '--rm', '--init', '-i', '-t',
    '--name', containerName,
    '--network', 'bridge',
    '--memory', maxMemory,
    '--cpus', maxCpus,
    '--pids-limit', '128',
    '--ulimit', 'nofile=1024:1024',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges:true',
    '--read-only',
    '--tmpfs', '/tmp:rw,nosuid,nodev,size=256m',
    '--mount', `type=volume,src=${workspaceVolume},dst=/workspace`,
    '--mount', `type=volume,src=${homeVolume},dst=/home/dev`,
    '--workdir', '/workspace',
    '--user', '10001:10001',
    '--env', 'HOME=/home/dev',
    '--env', 'TERM=xterm-256color',
    '--env', 'PATH=/home/dev/.local/bin:/home/dev/.claude/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    image,
    'bash', '-l',
  ];
  const dockerEnv: Record<string, string> = {
    PATH: process.env.PATH || '/usr/bin:/bin',
    HOME: process.env.HOME || '/tmp',
  };
  for (const key of ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG', 'XDG_RUNTIME_DIR']) {
    if (process.env[key]) dockerEnv[key] = process.env[key]!;
  }
  const terminal = pty.spawn('docker', args, {
    name: 'xterm-256color',
    cols: 100,
    rows: 30,
    cwd: process.cwd(),
    env: dockerEnv,
  });
  const session: TerminalSession = { process: terminal, socket: null, idleTimer: null, lastInputAt: Date.now(), containerName };
  terminal.onData((data) => send(session.socket, { type: 'output', data }));
  terminal.onExit(({ exitCode, signal }) => {
    send(session.socket, { type: 'exit', exitCode, signal });
    if (session.idleTimer) clearTimeout(session.idleTimer);
    if (active === session) active = null;
    try { session.socket?.close(1000, 'Terminal process ended'); } catch { /* ignore */ }
  });
  return session;
}

async function acceptSocket(socket: WebSocket, ticket: string) {
  try {
    const { payload } = await jwtVerify(ticket, new TextEncoder().encode(secret), { audience: 'claudegate-terminal' });
    const jti = payload.jti;
    const subject = Number(payload.sub);
    if (!jti || !Number.isInteger(subject) || subject <= 0 || payload.role !== 'friend') throw new Error('Invalid ticket');
    if (!consumeTerminalTicket(jti, subject)) throw new Error('Ticket expired, invalid, or already used');
    if (!friendCanUseTerminal()) throw new Error('Access disabled by administrator');

    if (!active) active = createContainerPty();
    const session = active;
    if (session.socket && session.socket.readyState === WebSocket.OPEN) {
      session.socket.close(4001, 'A ligação do terminal foi substituída por uma nova sessão.');
    }
    session.socket = socket;
    send(socket, { type: 'ready', idleMinutes });
    socket.on('message', (raw) => {
      if (active !== session) return;
      try {
        const message = JSON.parse(raw.toString()) as { type?: string; data?: unknown; cols?: unknown; rows?: unknown };
        if (message.type === 'input' && typeof message.data === 'string') {
          if (message.data.length > 16_000) return;
          session.lastInputAt = Date.now();
          scheduleIdleStop(session);
          session.process.write(message.data);
        } else if (message.type === 'resize') {
          const cols = Math.max(40, Math.min(240, Number(message.cols) || 100));
          const rows = Math.max(10, Math.min(100, Number(message.rows) || 30));
          session.process.resize(cols, rows);
        }
      } catch {
        send(socket, { type: 'error', message: 'Mensagem de terminal inválida.' });
      }
    });
    socket.on('close', () => {
      if (session.socket === socket) session.socket = null;
      scheduleIdleStop(session);
    });
    socket.on('error', () => {
      if (session.socket === socket) session.socket = null;
      scheduleIdleStop(session);
    });
    scheduleIdleStop(session);
  } catch (error) {
    send(socket, { type: 'error', message: error instanceof Error ? error.message : 'Acesso recusado.' });
    socket.close(4403, 'Access denied');
  }
}

httpServer.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  if (url.pathname !== '/terminal') {
    socket.destroy();
    return;
  }
  if (request.headers.origin !== allowedOrigin) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  const ticket = url.searchParams.get('ticket');
  if (!ticket || ticket.length > 4096) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(request, socket, head, (ws) => {
    void acceptSocket(ws, ticket);
  });
});

const accessGuard = setInterval(() => {
  if (active && !friendCanUseTerminal()) killActive('Acesso ao terminal bloqueado pelo administrador.');
}, 3000);
accessGuard.unref();

const staleContainers = spawnSync('docker', ['ps', '-aq', '--filter', 'name=claudegate-friend-'], { encoding: 'utf8' });
if (staleContainers.status === 0 && staleContainers.stdout.trim()) {
  const ids = staleContainers.stdout.trim().split(/\s+/);
  spawnSync('docker', ['rm', '-f', ...ids], { stdio: 'ignore' });
}

httpServer.listen(port, host, () => {
  console.log(`ClaudeGate terminal server listening on ${host}:${port}`);
  console.log(`Idle shutdown: ${idleMinutes} minute(s); Docker image: ${image}`);
});

function shutdown() {
  clearInterval(accessGuard);
  killActive('Servidor a encerrar.');
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
