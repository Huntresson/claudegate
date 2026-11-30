'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Não foi possível iniciar sessão.');
      router.replace('/dashboard'); router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Erro inesperado.');
    } finally { setBusy(false); }
  }

  return <main className="center"><form className="panel login" onSubmit={submit}>
    <div className="brand"><span className="logo">CG</span><div><h1>ClaudeGate</h1><p>Private workspace</p></div></div>
    <div className="login-intro"><h2>Bem-vindo de volta</h2><p className="muted">Acede ao teu espaço privado.</p></div>
    <label htmlFor="username">Utilizador<input id="username" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required maxLength={100}/></label>
    <label htmlFor="password">Password<input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required maxLength={200}/></label>
    {error && <p className="error" role="alert">{error}</p>}
    <button disabled={busy}>{busy ? 'A autenticar…' : 'Entrar'}</button>
    <p className="muted small">Acesso privado. Não existe registo público.</p>
  </form></main>;
}
