'use client';

import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';

type ConnectionState = 'connecting' | 'connected' | 'disconnected' | 'error';

function terminalUrl(ticket: string) {
  const configured = process.env.NEXT_PUBLIC_TERMINAL_WS_URL;
  if (configured) return `${configured.replace(/\/$/, '')}/terminal?ticket=${encodeURIComponent(ticket)}`;
  const { hostname, protocol } = window.location;
  if (hostname.endsWith('.app.github.dev') && hostname.includes('-3000.')) {
    const terminalHost = hostname.replace('-3000.', '-3001.');
    return `wss://${terminalHost}/terminal?ticket=${encodeURIComponent(ticket)}`;
  }
  const scheme = protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${hostname}:3001/terminal?ticket=${encodeURIComponent(ticket)}`;
}

export default function TerminalView() {
  const hostRef = useRef<HTMLDivElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const [state, setState] = useState<ConnectionState>('connecting');
  const [detail, setDetail] = useState('A preparar o terminal isolado…');

  useEffect(() => {
    if (!hostRef.current) return;
    const terminal = new Terminal({
      cursorBlink: true,
      convertEol: true,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: 13,
      scrollback: 3000,
      theme: { background: '#090c11', foreground: '#e7edf5', cursor: '#d6a47b', green: '#8bd49b', red: '#ff9999' },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(hostRef.current);
    fit.fit();
    terminal.writeln('\x1b[90mClaudeGate isolated workspace\x1b[0m');

    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;
    const connect = async () => {
      try {
        const ticketResponse = await fetch('/api/terminal-ticket', { method: 'POST', cache: 'no-store' });
        const ticketBody = await ticketResponse.json();
        if (!ticketResponse.ok) throw new Error(ticketBody.error || 'Não foi possível iniciar o terminal.');
        if (disposed) return;
        const socket = new WebSocket(terminalUrl(ticketBody.ticket));
        socketRef.current = socket;
        socket.addEventListener('open', () => {
          if (disposed) return;
          setState('connected');
          setDetail('Ligado ao ambiente isolado.');
          fit.fit();
          socket.send(JSON.stringify({ type: 'resize', cols: terminal.cols, rows: terminal.rows }));
        });
        socket.addEventListener('message', (event) => {
          try {
            const message = JSON.parse(String(event.data)) as { type?: string; data?: string; message?: string; idleMinutes?: number; exitCode?: number | null };
            if (message.type === 'output' && typeof message.data === 'string') terminal.write(message.data);
            else if (message.type === 'ready') {
              terminal.writeln(`\r\n\x1b[90mSessão pronta. Encerramento automático após ${message.idleMinutes ?? 30} minutos sem interação.\x1b[0m\r\n`);
            } else if (message.type === 'notice' || message.type === 'error') {
              terminal.writeln(`\r\n\x1b[31m${message.message || 'Erro no terminal'}\x1b[0m\r\n`);
              if (message.type === 'error') setState('error');
              setDetail(message.message || 'O terminal reportou um erro.');
            } else if (message.type === 'exit') {
              terminal.writeln(`\r\n\x1b[90mProcesso terminado (código ${message.exitCode ?? 'desconhecido'}).\x1b[0m`);
            }
          } catch {
            terminal.writeln('\r\n\x1b[31mResposta inválida do servidor.\x1b[0m');
          }
        });
        socket.addEventListener('close', () => {
          if (disposed) return;
          setState((current) => current === 'error' ? current : 'disconnected');
          setDetail('Ligação terminada. Atualiza a página para abrir uma nova sessão.');
        });
        socket.addEventListener('error', () => {
          if (disposed) return;
          setState('error');
          setDetail('Não foi possível ligar ao servidor de terminal. Confirma se a porta 3001 está ativa e acessível.');
        });
        terminal.onData((data) => {
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'input', data }));
        });
        resizeObserver = new ResizeObserver(() => {
          try {
            fit.fit();
            if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'resize', cols: terminal.cols, rows: terminal.rows }));
          } catch { /* terminal may be disposing */ }
        });
        resizeObserver.observe(hostRef.current!);
      } catch (error) {
        if (disposed) return;
        setState('error');
        setDetail(error instanceof Error ? error.message : 'Erro inesperado ao iniciar o terminal.');
        terminal.writeln(`\r\n\x1b[31m${error instanceof Error ? error.message : 'Não foi possível iniciar o terminal.'}\x1b[0m`);
      }
    };
    void connect();

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      socketRef.current?.close();
      terminal.dispose();
    };
  }, []);

  const stateLabel = state === 'connected' ? 'Ligado' : state === 'connecting' ? 'A ligar' : state === 'error' ? 'Erro' : 'Desligado';
  return <section className="terminal-card">
    <div className="terminal-toolbar">
      <div className="terminal-toolbar-title"><span className={`connection-dot ${state}`} />Terminal do workspace</div>
      <span className={`terminal-state ${state}`}>{stateLabel}</span>
    </div>
    <div className="terminal-host" ref={hostRef} />
    <div className="terminal-footnote">{detail} Os ficheiros do workspace são persistentes; o processo de terminal é encerrado após inatividade.</div>
  </section>;
}
