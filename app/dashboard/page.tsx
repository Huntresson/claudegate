import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import AdminDashboard from '@/components/admin-dashboard';
import Logout from './logout';

export const dynamic = 'force-dynamic';

export default async function Dashboard() {
  const session = await getSession();
  if (!session) redirect('/login');
  const admin = session.role === 'admin';
  return <main className="shell">
    <header className="top"><div className="brand"><span className="logo">CG</span><div><h1>ClaudeGate</h1><p>Private workspace</p></div></div><div className="right"><span className="pill">{admin ? 'ADMINISTRADOR' : 'UTILIZADOR'}</span><Logout/></div></header>
    <section className="welcome"><div><p className="eyebrow">OVERVIEW</p><h2>{admin ? 'Painel de administração' : 'O teu espaço de trabalho'}</h2><p className="muted">{admin ? 'Controlo de acesso, sessões e estado do serviço.' : 'O teu ambiente privado de programação.'}</p></div><span className="online">● Aplicação web ativa</span></section>
    {admin ? <AdminDashboard/> : <section className="panel section"><div className="sectionhead"><div><h3>Workspace</h3><p className="muted">Terminal Linux isolado, com armazenamento persistente.</p></div><span className="pill">PRIVATE</span></div><div className="notice"><b>Antes de começar</b><p>O terminal corre num contentor isolado. Para utilizar Claude Code, autentica-te com a tua própria conta autorizada. Não são fornecidas credenciais de terceiros.</p></div><a className="primary-link" href="/terminal">Abrir terminal <span>→</span></a></section>}
    <footer>ClaudeGate · Acesso privado · Não guardamos credenciais de fornecedores de IA.</footer>
  </main>;
}
