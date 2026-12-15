'use client';
import { createContext, useContext, useEffect, useRef, useState } from 'react';

/**
 * Server-sent events from /api/events. Payloads contain identifiers only; components re-fetch
 * content through permission-checked endpoints, so realtime delivery never bypasses access control.
 */
export type RtEvent = { t: string; [k: string]: unknown };
type Listener = (e: RtEvent) => void;
const Ctx = createContext<{ subscribe: (l: Listener) => () => void; connected: boolean }>({ subscribe: () => () => {}, connected: false });

export function RealtimeProvider({ children, userId }: { children: React.ReactNode; userId: string }) {
  const listeners = useRef(new Set<Listener>());
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout>;
    let delay = 1000;
    const open = () => {
      es = new EventSource('/api/events');
      es.onopen = () => { setConnected(true); delay = 1000; };
      es.onmessage = (m) => {
        try { const e = JSON.parse(m.data) as RtEvent; listeners.current.forEach((l) => l(e)); } catch {}
      };
      es.onerror = () => {
        setConnected(false); es?.close();
        retry = setTimeout(open, delay); delay = Math.min(delay * 2, 30000);
      };
    };
    open();
    return () => { clearTimeout(retry); es?.close(); };
  }, [userId]);
  return <Ctx.Provider value={{ connected, subscribe: (l) => { listeners.current.add(l); return () => listeners.current.delete(l); } }}>{children}</Ctx.Provider>;
}

export function useRealtime(handler: Listener, deps: unknown[] = []) {
  const { subscribe } = useContext(Ctx);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => subscribe(handler), deps);
}
export const useRealtimeStatus = () => useContext(Ctx).connected;
