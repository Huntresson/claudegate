import { NextRequest, NextResponse } from 'next/server';
import { SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';
import { getSession } from '@/lib/auth';
import { createTerminalTicket, friendCanUseTerminal } from '@/lib/db';
import { originIsAllowed } from '@/lib/security';
export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  if (!originIsAllowed(request)) return NextResponse.json({ error: 'Origem não autorizada.' }, { status: 403 });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Sessão expirada.' }, { status: 401 });
  if (session.role !== 'friend') return NextResponse.json({ error: 'O terminal está reservado à conta de utilizador.' }, { status: 403 });
  if (!friendCanUseTerminal()) return NextResponse.json({ error: 'O acesso ao terminal está bloqueado pelo administrador.' }, { status: 403 });
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) return NextResponse.json({ error: 'Servidor mal configurado.' }, { status: 500 });
  const jti = randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + 60;
  createTerminalTicket(jti, session.id, expiresAt);
  const ticket = await new SignJWT({ role: 'friend' })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(String(session.id)).setJti(jti)
    .setAudience('claudegate-terminal').setIssuedAt().setExpirationTime(expiresAt)
    .sign(new TextEncoder().encode(secret));
  return NextResponse.json({ ticket, expiresIn: 60 }, { headers: { 'Cache-Control': 'no-store' } });
}
