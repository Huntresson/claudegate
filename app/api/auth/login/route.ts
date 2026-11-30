import { NextRequest, NextResponse } from 'next/server';
import { createSession, SESSION_COOKIE, verifyCredentials } from '@/lib/auth';
import { clearLoginFailures, loginIsBlocked, recordLoginFailure, addAudit } from '@/lib/db';
import { originIsAllowed } from '@/lib/security';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    if (!originIsAllowed(request)) return NextResponse.json({ error: 'Origem não autorizada.' }, { status: 403 });
    const forwardedChain = request.headers.get('x-forwarded-for')?.split(',').map((part) => part.trim()).filter(Boolean);
    const ip = request.headers.get('x-real-ip') || forwardedChain?.at(-1) || 'unknown';
    const key = `login:${ip.slice(0, 100)}`;
    const limit = loginIsBlocked(key);
    if (limit.blocked) return NextResponse.json({ error: `Demasiadas tentativas. Tenta novamente dentro de ${Math.ceil(limit.retryAfterSeconds / 60)} minuto(s).` }, { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } });

    const body = await request.json() as { username?: unknown; password?: unknown };
    const username = typeof body.username === 'string' ? body.username.trim().slice(0, 100) : '';
    const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
    if (!username || !password) return NextResponse.json({ error: 'Preenche os dois campos.' }, { status: 400 });

    const user = await verifyCredentials(username, password);
    if (!user) {
      recordLoginFailure(key);
      return NextResponse.json({ error: 'Credenciais inválidas ou conta desativada.' }, { status: 401 });
    }
    clearLoginFailures(key);
    const token = await createSession(user);
    addAudit(user.username, 'LOGIN');
    const response = NextResponse.json({ ok: true, role: user.role });
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production' || process.env.APP_ORIGIN?.startsWith('https://') === true,
      sameSite: 'strict',
      path: '/',
      maxAge: 8 * 60 * 60,
    });
    return response;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'Não foi possível iniciar sessão. Verifica a configuração do servidor.' }, { status: 500 });
  }
}
