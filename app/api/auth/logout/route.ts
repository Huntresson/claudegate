import { NextRequest, NextResponse } from 'next/server';
import { revokeCurrentSession, SESSION_COOKIE } from '@/lib/auth';
import { addAudit } from '@/lib/db';
import { originIsAllowed } from '@/lib/security';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  if (!originIsAllowed(request)) return NextResponse.json({ error: 'Origem não autorizada.' }, { status: 403 });
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  revokeCurrentSession(token);
  addAudit('session', 'LOGOUT');
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production' || process.env.APP_ORIGIN?.startsWith('https://') === true, sameSite: 'strict', path: '/', maxAge: 0 });
  return response;
}
