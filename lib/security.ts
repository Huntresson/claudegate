import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';

export function originIsAllowed(request: NextRequest) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.get('host');
  } catch { return false; }
}

export async function requireRole(role: 'admin' | 'friend') {
  const session = await getSession();
  if (!session) return { session: null, response: NextResponse.json({ error: 'Não autenticado.' }, { status: 401 }) };
  if (session.role !== role) return { session: null, response: NextResponse.json({ error: 'Sem permissões.' }, { status: 403 }) };
  return { session, response: null };
}
