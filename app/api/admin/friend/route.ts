import { NextRequest, NextResponse } from 'next/server';
import { hashPassword } from '@/lib/auth';
import { setFriendBlocked, setFriendPassword, updateFriendEnabled } from '@/lib/db';
import { originIsAllowed, requireRole } from '@/lib/security';
export const runtime = 'nodejs';

export async function PATCH(request: NextRequest) {
  if (!originIsAllowed(request)) return NextResponse.json({ error: 'Origem não autorizada.' }, { status: 403 });
  const auth = await requireRole('admin');
  if (auth.response) return auth.response;
  if (!auth.session) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  try {
    const body = await request.json() as { enabled?: unknown; blocked?: unknown; newPassword?: unknown };
    let changed = false;
    if (typeof body.enabled === 'boolean') { updateFriendEnabled(body.enabled, auth.session.username); changed = true; }
    if (typeof body.blocked === 'boolean') { setFriendBlocked(body.blocked, auth.session.username); changed = true; }
    if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
      const hash = await hashPassword(body.newPassword);
      setFriendPassword(hash, auth.session.username);
      changed = true;
    }
    if (!changed) return NextResponse.json({ error: 'Nenhuma alteração válida.' }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erro ao atualizar conta.' }, { status: 400 });
  }
}
