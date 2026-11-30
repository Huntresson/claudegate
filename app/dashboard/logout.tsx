'use client';
import { useRouter } from 'next/navigation';
export default function Logout() {
  const router = useRouter();
  return <button className="ghost" onClick={async () => { await fetch('/api/auth/logout', { method: 'POST' }); router.replace('/login'); router.refresh(); }}>Terminar sessão</button>;
}
