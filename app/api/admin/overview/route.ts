import { NextResponse } from 'next/server';
import { getAdminOverview } from '@/lib/db';
import { requireRole } from '@/lib/security';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireRole('admin');
  if (auth.response) return auth.response;
  const data = getAdminOverview();
  let terminal = { online: false, active: false, idleMinutes: null as number | null };
  try {
    const port = Number(process.env.TERMINAL_PORT || 3001);
    const response = await fetch(`http://127.0.0.1:${port}/healthz`, { cache: 'no-store', signal: AbortSignal.timeout(1200) });
    if (response.ok) {
      const health = await response.json() as { terminalActive?: boolean; idleMinutes?: number };
      terminal = { online: true, active: Boolean(health.terminalActive), idleMinutes: Number(health.idleMinutes) || null };
    }
  } catch { /* terminal process can be offline independently of the web app */ }
  return NextResponse.json({ ...data, terminal }, { headers: { 'Cache-Control': 'no-store' } });
}
