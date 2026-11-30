import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { clearLoginFailures, findActiveSession, getUserByUsername, recordSession, revokeSession, touchSession, type UserRole } from '@/lib/db';

export const SESSION_COOKIE = 'claudegate_session';
const SESSION_SECONDS = 8 * 60 * 60;
function signingKey() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32 || value.startsWith('replace-')) throw new Error('SESSION_SECRET must contain at least 32 random characters.');
  return new TextEncoder().encode(value);
}

export async function verifyCredentials(username: string, password: string) {
  const user = getUserByUsername(username);
  if (!user || !user.enabled) return null;
  const matches = await bcrypt.compare(password, user.password_hash);
  return matches ? user : null;
}

export async function createSession(user: { id: number; username: string; role: UserRole; token_version: number }) {
  const now = Math.floor(Date.now() / 1000);
  const jti = randomUUID();
  const expiresAt = now + SESSION_SECONDS;
  recordSession(jti, user.id, expiresAt);
  const token = await new SignJWT({ role: user.role, ver: user.token_version })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(user.username).setJti(jti)
    .setIssuedAt(now).setExpirationTime(expiresAt).sign(signingKey());
  return token;
}

export async function getSessionFromToken(token: string | undefined) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, signingKey());
    const jti = payload.jti;
    const username = payload.sub;
    const role = payload.role;
    if (!jti || !username || (role !== 'admin' && role !== 'friend')) return null;
    const row = findActiveSession(jti);
    if (!row || row.revoked_at || !row.enabled || row.username !== username || row.role !== role || row.token_version !== payload.ver) return null;
    if (row.expires_at <= Math.floor(Date.now() / 1000)) return null;
    touchSession(jti);
    return { id: row.user_id, username: row.username, role: row.role as UserRole, jti };
  } catch {
    return null;
  }
}

export async function getSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  return getSessionFromToken(token);
}

export function revokeCurrentSession(token: string | undefined) {
  if (!token) return;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return;
    // The JTI is decoded only to locate the row; revocation has no authorization effect without a valid cookie.
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { jti?: string };
    if (payload.jti) revokeSession(payload.jti);
  } catch { /* ignore malformed tokens */ }
}

export async function hashPassword(password: string) {
  if (password.length < 14 || password.length > 200) throw new Error('A password deve ter entre 14 e 200 caracteres.');
  return bcrypt.hash(password, 12);
}
export { clearLoginFailures };
