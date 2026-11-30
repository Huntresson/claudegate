import type { ReactNode } from 'react';
import './globals.css';
import '@xterm/xterm/css/xterm.css';
export const metadata = { title: 'ClaudeGate', description: 'Private isolated workspace' };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="pt"><body>{children}</body></html>;
}
