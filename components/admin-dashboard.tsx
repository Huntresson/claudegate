'use client';

import { useEffect, useState, type FormEvent } from 'react';

type Overview = {
  friend: { username: string; enabled: boolean; createdAt: string } | null;
  activeSessions: number;
  settings: { warningPercent: number; blockPercent: number; friendBlocked: boolean; usageMonitorStatus: string };
  usage: null;
  terminal: { online: boolean; active: boolean; idleMinutes: number | null };
  logs: Array<{ id: number; actor: string; action: string; details: string; created_at: string }>;
};

export default function AdminDashboard() {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [newPassword, setNewPassword] = useState('');

  async function refresh() {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/overview', { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Não foi possível carregar o dashboard.');
      setData(body);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Erro ao carregar dados.');
    } finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, []);

  async function update(payload: Record<string, unknown>, success: string) {
    setBusy(true); setNotice('');
    try {
      const response = await fetch('/api/admin/friend', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Não foi possível guardar a alteração.');
      setNotice(success); await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Erro inesperado.'); }
    finally { setBusy(false); }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    if (newPassword.length < 14) { setNotice('A nova password deve ter pelo menos 14 caracteres.'); return; }
    await update({ newPassword }, 'Password alterada. Todas as sessões anteriores foram terminadas.');
    setNewPassword('');
  }

  return <div className="admin-content">
    {notice && <div className="inline-notice" role="status">{notice}</div>}
    {loading && !data ? <div className="panel loading-panel">A carregar dados administrativos…</div> : data && <>
      <section className="cards">
        <article className="panel metric"><p className="muted">Conta do amigo</p><strong className="metric-word">{data.friend?.enabled ? 'Ativa' : 'Desativada'}</strong><small>{data.friend?.username || 'Não configurada'}</small></article>
        <article className="panel metric"><p className="muted">Sessões válidas</p><strong>{data.activeSessions}</strong><small>Contas autenticadas neste momento</small></article>
        <article className="panel metric"><p className="muted">Servidor de terminal</p><strong className={`metric-word ${data.terminal.online ? '' : 'pending'}`}>{data.terminal.online ? 'Online' : 'Offline'}</strong><small>{data.terminal.active ? 'Sessão de terminal ativa' : 'Sem sessão de terminal ativa'}</small></article>
      </section>

      <section className="panel section">
        <div className="sectionhead"><div><h3>Controlo de acesso</h3><p className="muted">Podes suspender o acesso ou terminar as sessões do utilizador.</p></div><span className="pill">FRIEND</span></div>
        <div className="control-row"><div><b>Conta autorizada</b><p className="muted">Desativar revoga as sessões e impede novos logins.</p></div><button className={data.friend?.enabled ? 'danger-button' : 'primary-button'} disabled={busy} onClick={() => update({ enabled: !data.friend?.enabled }, data.friend?.enabled ? 'Conta desativada e sessões revogadas.' : 'Conta ativada.')}>{data.friend?.enabled ? 'Desativar conta' : 'Ativar conta'}</button></div>
        <div className="control-row"><div><b>Bloqueio manual do terminal</b><p className="muted">Interrompe a sessão ativa e impede novas ligações ao terminal.</p></div><button className={data.settings.friendBlocked ? 'primary-button' : 'danger-button'} disabled={busy} onClick={() => update({ blocked: !data.settings.friendBlocked }, data.settings.friendBlocked ? 'Terminal desbloqueado.' : 'Terminal bloqueado e sessões em execução serão interrompidas.')}>{data.settings.friendBlocked ? 'Desbloquear terminal' : 'Bloquear terminal'}</button></div>
        <form className="password-form" onSubmit={changePassword}><label htmlFor="friend-password"><b>Definir nova password do amigo</b><span className="muted">Mínimo de 14 caracteres. A alteração termina as sessões anteriores.</span></label><div className="password-inline"><input id="friend-password" type="password" autoComplete="new-password" minLength={14} maxLength={200} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="Nova password forte"/><button disabled={busy || newPassword.length < 14}>Alterar password</button></div></form>
      </section>

      <section className="panel section">
        <div className="sectionhead"><div><h3>Política de utilização</h3><p className="muted">Os valores abaixo são limites-alvo de configuração, não medição real da Anthropic.</p></div><span className="pill">INFORMATIVO</span></div>
        <div className="quota-grid"><div><span className="muted">Aviso pretendido</span><strong>{data.settings.warningPercent}%</strong></div><div><span className="muted">Bloqueio pretendido</span><strong>{data.settings.blockPercent}%</strong></div><div><span className="muted">Utilização real</span><strong className="metric-word pending">Indisponível</strong></div></div>
        <div className="notice warning"><b>Monitorização não ligada</b><p>Não existe uma API pública oficial configurada nesta aplicação para medir e impor um limite exato sobre a quota semanal de uma subscrição Claude Pro. O bloqueio manual acima funciona; o bloqueio automático por percentagem ainda não está implementado.</p></div>
      </section>

      <section className="panel section">
        <div className="sectionhead"><div><h3>Registo de auditoria</h3><p className="muted">Últimos eventos de autenticação e administração.</p></div><button className="ghost" onClick={() => void refresh()}>Atualizar</button></div>
        {data.logs.length === 0 ? <p className="muted empty-state">Ainda não existem eventos.</p> : <div className="audit-list">{data.logs.map((log) => <div className="audit-row" key={log.id}><div><b>{log.action}</b><span className="muted">{log.actor}</span></div><time>{new Date(`${log.created_at.replace(' ', 'T')}Z`).toLocaleString('pt-PT')}</time></div>)}</div>}
      </section>
    </>}
  </div>;
}
