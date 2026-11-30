import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export type UserRole = 'admin' | 'friend';
export interface DbUser {
  id: number;
  username: string;
  role: UserRole;
  password_hash: string;
  enabled: number;
  token_version: number;
  created_at: string;
}

let instance: Database.Database | undefined;

export function db(): Database.Database {
  if (instance) return instance;
  const configured = process.env.DATABASE_PATH || '.data/claudegate.sqlite';
  const filename = path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  instance = new Database(filename);
  instance.pragma('journal_mode = WAL');
  instance.pragma('busy_timeout = 5000');
  instance.pragma('foreign_keys = ON');
  instance.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL UNIQUE CHECK(role IN ('admin','friend')),
      password_hash TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      token_version INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sessions (
      jti TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at INTEGER NOT NULL,
      revoked_at TEXT
    );
    CREATE TABLE IF NOT EXISTS login_attempts (
      key TEXT PRIMARY KEY,
      failures INTEGER NOT NULL DEFAULT 0,
      window_started_at INTEGER NOT NULL,
      blocked_until INTEGER
    );
    CREATE TABLE IF NOT EXISTS terminal_tickets (
      jti TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      consumed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const seedUser = (role: UserRole, username: string | undefined, hash: string | undefined) => {
    if (instance!.prepare('SELECT id FROM users WHERE role = ?').get(role)) return;
    if (!username || !hash || hash.startsWith('replace-with-')) {
      throw new Error(`Configure ${role === 'admin' ? 'ADMIN' : 'FRIEND'}_USERNAME and ${role === 'admin' ? 'ADMIN' : 'FRIEND'}_PASSWORD_HASH in .env.local before starting ClaudeGate.`);
    }
    instance!.prepare('INSERT INTO users (username, role, password_hash) VALUES (?, ?, ?)').run(username, role, hash);
  };
  seedUser('admin', process.env.ADMIN_USERNAME, process.env.ADMIN_PASSWORD_HASH);
  seedUser('friend', process.env.FRIEND_USERNAME, process.env.FRIEND_PASSWORD_HASH);

  const insertSetting = instance.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  insertSetting.run('friend_blocked', '0');
  const warningTarget = Number(process.env.FRIEND_WEEKLY_WARN_PERCENT || 45);
  const blockTarget = Number(process.env.FRIEND_WEEKLY_LIMIT_PERCENT || 50);
  if (!Number.isInteger(warningTarget) || !Number.isInteger(blockTarget) || warningTarget < 1 || blockTarget > 100 || warningTarget >= blockTarget) {
    throw new Error('FRIEND_WEEKLY_WARN_PERCENT and FRIEND_WEEKLY_LIMIT_PERCENT must be valid percentages, with warning lower than block.');
  }
  insertSetting.run('warning_percent', String(warningTarget));
  insertSetting.run('block_percent', String(blockTarget));
  insertSetting.run('usage_monitor_status', 'NOT_CONFIGURED');
  return instance;
}

export function getUserByUsername(username: string): DbUser | undefined {
  return db().prepare('SELECT * FROM users WHERE username = ?').get(username) as DbUser | undefined;
}
export function getUserById(id: number): DbUser | undefined {
  return db().prepare('SELECT * FROM users WHERE id = ?').get(id) as DbUser | undefined;
}
export function getUserByRole(role: UserRole): DbUser | undefined {
  return db().prepare('SELECT * FROM users WHERE role = ?').get(role) as DbUser | undefined;
}
export function recordSession(jti: string, userId: number, expiresAt: number) {
  db().prepare('INSERT INTO sessions (jti, user_id, expires_at) VALUES (?, ?, ?)').run(jti, userId, expiresAt);
}
export function findActiveSession(jti: string) {
  return db().prepare(`SELECT s.jti, s.user_id, s.expires_at, s.revoked_at, u.username, u.role, u.enabled, u.token_version
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.jti = ?`).get(jti) as (DbUser & { jti: string; user_id: number; expires_at: number; revoked_at: string | null }) | undefined;
}
export function touchSession(jti: string) {
  db().prepare("UPDATE sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE jti = ? AND last_seen_at < datetime('now', '-2 minutes')").run(jti);
}
export function revokeSession(jti: string) {
  db().prepare("UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE jti = ? AND revoked_at IS NULL").run(jti);
}
export function revokeUserSessions(userId: number) {
  db().prepare("UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL").run(userId);
  db().prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(userId);
}
export function loginIsBlocked(key: string): { blocked: boolean; retryAfterSeconds: number } {
  const row = db().prepare('SELECT blocked_until FROM login_attempts WHERE key = ?').get(key) as { blocked_until: number | null } | undefined;
  if (row?.blocked_until && row.blocked_until > Date.now()) return { blocked: true, retryAfterSeconds: Math.ceil((row.blocked_until - Date.now()) / 1000) };
  return { blocked: false, retryAfterSeconds: 0 };
}
export function recordLoginFailure(key: string) {
  const now = Date.now();
  const row = db().prepare('SELECT failures, window_started_at FROM login_attempts WHERE key = ?').get(key) as { failures: number; window_started_at: number } | undefined;
  const inWindow = row && now - row.window_started_at < 15 * 60 * 1000;
  const failures = inWindow ? row!.failures + 1 : 1;
  const windowStartedAt = inWindow ? row!.window_started_at : now;
  const blockedUntil = failures >= 5 ? now + 15 * 60 * 1000 : null;
  db().prepare(`INSERT INTO login_attempts (key, failures, window_started_at, blocked_until) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET failures = excluded.failures, window_started_at = excluded.window_started_at, blocked_until = excluded.blocked_until`)
    .run(key, failures, windowStartedAt, blockedUntil);
}
export function clearLoginFailures(key: string) {
  db().prepare('DELETE FROM login_attempts WHERE key = ?').run(key);
}
export function addAudit(actor: string, action: string, details: Record<string, unknown> = {}) {
  db().prepare('INSERT INTO audit_logs (actor, action, details) VALUES (?, ?, ?)').run(actor, action, JSON.stringify(details));
}
export function getAuditLogs(limit = 30) {
  return db().prepare('SELECT id, actor, action, details, created_at FROM audit_logs ORDER BY id DESC LIMIT ?').all(limit) as Array<{ id: number; actor: string; action: string; details: string; created_at: string }>;
}
export function getSetting(key: string, fallback = ''): string {
  const row = db().prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? fallback;
}
export function setSetting(key: string, value: string) {
  db().prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
export function friendCanUseTerminal(): boolean {
  const friend = getUserByRole('friend');
  return Boolean(friend?.enabled) && getSetting('friend_blocked', '0') !== '1';
}
export function createTerminalTicket(jti: string, userId: number, expiresAt: number) {
  db().prepare('INSERT INTO terminal_tickets (jti, user_id, expires_at) VALUES (?, ?, ?)').run(jti, userId, expiresAt);
}
export function consumeTerminalTicket(jti: string, userId: number): boolean {
  const result = db().prepare(`UPDATE terminal_tickets SET consumed_at = CURRENT_TIMESTAMP
    WHERE jti = ? AND user_id = ? AND consumed_at IS NULL AND expires_at > ?`).run(jti, userId, Math.floor(Date.now() / 1000));
  return result.changes === 1;
}
export function getAdminOverview() {
  const friend = getUserByRole('friend');
  const activeSessions = db().prepare("SELECT COUNT(*) AS count FROM sessions WHERE revoked_at IS NULL AND expires_at > ?").get(Math.floor(Date.now() / 1000)) as { count: number };
  const logs = getAuditLogs(12);
  return {
    friend: friend ? { username: friend.username, enabled: Boolean(friend.enabled), createdAt: friend.created_at } : null,
    activeSessions: activeSessions.count,
    settings: {
      warningPercent: Number(getSetting('warning_percent', '45')),
      blockPercent: Number(getSetting('block_percent', '50')),
      friendBlocked: getSetting('friend_blocked', '0') === '1',
      usageMonitorStatus: getSetting('usage_monitor_status', 'NOT_CONFIGURED'),
    },
    usage: null,
    logs,
  };
}
export function updateFriendEnabled(enabled: boolean, actor: string) {
  const friend = getUserByRole('friend');
  if (!friend) throw new Error('Friend account is not configured');
  db().prepare('UPDATE users SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, friend.id);
  if (!enabled) revokeUserSessions(friend.id);
  addAudit(actor, enabled ? 'FRIEND_ENABLED' : 'FRIEND_DISABLED');
}
export function setFriendPassword(hash: string, actor: string) {
  const friend = getUserByRole('friend');
  if (!friend) throw new Error('Friend account is not configured');
  db().prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(hash, friend.id);
  db().prepare("UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL").run(friend.id);
  addAudit(actor, 'FRIEND_PASSWORD_CHANGED');
}
export function setFriendBlocked(blocked: boolean, actor: string) {
  setSetting('friend_blocked', blocked ? '1' : '0');
  addAudit(actor, blocked ? 'FRIEND_ACCESS_BLOCKED' : 'FRIEND_ACCESS_UNBLOCKED');
}
