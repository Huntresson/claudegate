import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import TerminalView from '@/components/terminal-view';
import Logout from '@/app/dashboard/logout';

export const dynamic = 'force-dynamic';

export default async function TerminalPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.role !== 'friend') redirect('/dashboard');
  return <main className="shell">
    <header className="top"><div className="brand"><span className="logo">CG</span><div><h1>ClaudeGate</h1><p>Isolated workspace</p></div></div><div className="right"><a className="text-link" href="/dashboard">Dashboard</a><Logout/></div></header>
    <section className="welcome compact-welcome"><div><p className="eyebrow">WORKSPACE</p><h2>Terminal</h2><p className="muted">Sessão privada e isolada para programação.</p></div></section>
    <TerminalView/>
    <footer>Inatividade de 30 minutos encerra o processo. Os ficheiros guardados em /workspace são preservados.</footer>
  </main>;
}
