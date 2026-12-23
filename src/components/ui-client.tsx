'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog as D, DropdownMenu as M, Tooltip as T, Popover as P } from 'radix-ui';
import { CircleCheck, TriangleExclamationPoint, X, Info, Check, Link as LinkIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { btn, type ButtonVariant, type ButtonSize } from './ui';

export type ActionResult<T = unknown> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

/* ----------------------------------------------------------------------------- Toasts */
type Toast = { id: number; kind: 'success' | 'error' | 'info'; text: string };
const ToastCtx = createContext<(kind: Toast['kind'], text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function Toaster({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s.slice(-3), { id, kind, text }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), kind === 'error' ? 7000 : 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite" role="status">
        {items.map((t) => (
          <div key={t.id} className={cn('pointer-events-auto flex items-start gap-3 border border-l-[3px] border-line bg-surface px-4 py-3 text-sm shadow-lift animate-slide-in-right',
            t.kind === 'success' ? 'border-l-primary' : t.kind === 'error' ? 'border-l-danger' : 'border-l-cobalt')}>
            {t.kind === 'success' ? <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> : t.kind === 'error' ? <TriangleExclamationPoint className="mt-0.5 h-4 w-4 shrink-0 text-danger" /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-cobalt" />}
            <span className="flex-1 text-ink leading-snug">{t.text}</span>
            <button aria-label="Dismiss" onClick={() => setItems((s) => s.filter((x) => x.id !== t.id))} className="text-muted hover:text-ink"><X className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ----------------------------------------------------------------------------- Action forms */
/**
 * Submits a form to a server action. Shows pending state, toast feedback and field errors;
 * refreshes server data afterwards. Works with keyboard and screen readers like a normal form.
 */
export function ActionForm({ action, children, className, onSuccess, success, resetOnSuccess, redirectTo, refresh = true, confirm }: {
  action: (fd: FormData) => Promise<ActionResult>; children: ReactNode; className?: string;
  onSuccess?: (r: ActionResult & { ok: true }) => void; success?: string; resetOnSuccess?: boolean; redirectTo?: string | ((data: unknown) => string);
  refresh?: boolean; confirm?: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const fd = new FormData(e.currentTarget);
    setError(null);
    start(async () => {
      const r = await action(fd);
      if (!r) return;
      if (!r.ok) { setError(r.error); toast('error', r.error); return; }
      if (success || r.message) toast('success', r.message ?? success!);
      if (resetOnSuccess) ref.current?.reset();
      onSuccess?.(r);
      if (redirectTo) router.push(typeof redirectTo === 'function' ? redirectTo(r.data) : redirectTo);
      else if (refresh) router.refresh();
    });
  }
  return (
    <form ref={ref} onSubmit={submit} aria-busy={pending} className="group">
      <fieldset disabled={pending} className={cn('m-0 min-w-0 border-0 p-0', className)}>{children}</fieldset>
      {error && <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger animate-fade-in" role="alert">{error}</p>}
    </form>
  );
}

export function SubmitButton({ children, variant = 'primary', size = 'md', className, name, value, disabled }: { children: ReactNode; variant?: ButtonVariant; size?: ButtonSize; className?: string; name?: string; value?: string; disabled?: boolean }) {
  return <button type="submit" name={name} value={value} disabled={disabled} className={btn(variant, size, cn('group-aria-busy:opacity-70', className))}>{children}</button>;
}

/** A button that calls an action directly (with optional confirmation for destructive operations). */
export function ActionButton({ action, children, variant = 'secondary', size = 'sm', className, confirm, success, title, redirectTo, onDone }: {
  action: () => Promise<ActionResult>; children: ReactNode; variant?: ButtonVariant; size?: ButtonSize; className?: string; confirm?: string;
  success?: string; title?: string; redirectTo?: string; onDone?: (r: ActionResult) => void;
}) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <button type="button" title={title} aria-label={title} disabled={pending} className={btn(variant, size, className)}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          const r = await action();
          onDone?.(r);
          if (!r.ok) return toast('error', r.error);
          if (success || r.message) toast('success', r.message ?? success!);
          if (redirectTo) router.push(redirectTo); else router.refresh();
        });
      }}>
      {pending ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
      {children}
    </button>
  );
}

/* ----------------------------------------------------------------------------- Dialog */
export function Dialog({ trigger, title, description, children, open, onOpenChange, wide }: {
  trigger?: ReactNode; title: ReactNode; description?: ReactNode; children: ReactNode | ((close: () => void) => ReactNode);
  open?: boolean; onOpenChange?: (o: boolean) => void; wide?: boolean;
}) {
  const [inner, setInner] = useState(false);
  const isOpen = open ?? inner;
  const set = onOpenChange ?? setInner;
  return (
    <D.Root open={isOpen} onOpenChange={set}>
      {trigger && <D.Trigger asChild>{trigger}</D.Trigger>}
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-[var(--overlay)] backdrop-blur-[2px] animate-fade-in" />
        <D.Content className={cn('fixed left-1/2 top-[8vh] z-50 max-h-[84vh] w-[calc(100vw-1.5rem)] -translate-x-1/2 overflow-y-auto rounded-sm border border-line bg-surface p-6 shadow-lift animate-pop focus:outline-none', wide ? 'max-w-3xl' : 'max-w-lg')}>
          <D.Title className="font-display pr-8 text-2xl leading-tight text-ink">{title}</D.Title>
          {description ? <D.Description className="mt-1 text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">Dialog</D.Description>}
          <div className="mt-5">{typeof children === 'function' ? children(() => set(false)) : children}</div>
          <D.Close className="absolute right-4 top-4 rounded-sm p-1.5 text-muted transition-colors hover:bg-surface-2 hover:text-ink" aria-label="Close (Esc)"><X className="h-4 w-4" /></D.Close>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/* ----------------------------------------------------------------------------- Menus & tooltips */
export function Menu({ trigger, children, align = 'end' }: { trigger: ReactNode; children: ReactNode; align?: 'start' | 'end' | 'center' }) {
  return (
    <M.Root>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content align={align} sideOffset={6} className="z-50 max-h-[min(80vh,var(--radix-dropdown-menu-content-available-height))] min-w-[220px] overflow-y-auto border border-line-strong bg-surface p-1.5 shadow-lift animate-pop">
          {children}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}
export function MenuItem({ children, onSelect, danger, icon, disabled }: { children: ReactNode; onSelect?: () => void; danger?: boolean; icon?: ReactNode; disabled?: boolean }) {
  return (
    <M.Item disabled={disabled} onSelect={onSelect}
      className={cn('flex cursor-pointer items-center gap-2.5 px-2.5 py-2 text-[14.5px] outline-none transition-colors data-[highlighted]:bg-surface-2 data-[disabled]:opacity-40 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-muted', danger ? 'text-danger [&>svg]:text-danger' : 'text-ink')}>
      {icon}{children}
    </M.Item>
  );
}
export function MenuLabel({ children }: { children: ReactNode }) {
  return <M.Label className="eyebrow px-2.5 pb-1 pt-2">{children}</M.Label>;
}
export function MenuSeparator() {
  return <M.Separator className="my-1 h-px bg-line" />;
}

export function Tip({ content, children, side = 'top' }: { content: ReactNode; children: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <T.Provider delayDuration={300}>
      <T.Root>
        <T.Trigger asChild>{children}</T.Trigger>
        <T.Portal>
          <T.Content side={side} sideOffset={6} className="z-[60] max-w-xs rounded-sm bg-[#18201B] px-2.5 py-1.5 text-xs text-[#E7ECE5] animate-fade-in">
            {content}
          </T.Content>
        </T.Portal>
      </T.Root>
    </T.Provider>
  );
}

export function Pop({ trigger, children, align = 'start', className }: { trigger: ReactNode; children: ReactNode; align?: 'start' | 'end' | 'center'; className?: string }) {
  return (
    <P.Root>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content align={align} sideOffset={6} className={cn('z-50 w-80 rounded-sm border border-line bg-surface p-3 shadow-lift animate-pop', className)}>{children}</P.Content>
      </P.Portal>
    </P.Root>
  );
}

/** Copy-to-clipboard button for stable internal links. Swaps to a checkmark and confirms with a toast. */
export function CopyButton({ text, label = 'Copy link', className, toastText = 'Link copied to clipboard' }: { text: string; label?: string; className?: string; toastText?: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className={className ?? btn('ghost', 'sm')} aria-live="polite" onClick={async () => {
      const full = text.startsWith('/') ? window.location.origin + text : text;
      try { await navigator.clipboard.writeText(full); setCopied(true); toast('success', toastText); setTimeout(() => setCopied(false), 1800); } catch { toast('info', full); }
    }}>
      {copied ? <Check className="h-4 w-4 text-primary" /> : <LinkIcon className="h-4 w-4" />}{copied ? 'Copied' : label}
    </button>
  );
}

/** Renders a UTC timestamp in the viewer's local time zone after hydration. */
export function LocalTime({ iso, mode = 'datetime' }: { iso: string | Date | null | undefined; mode?: 'datetime' | 'date' | 'time' }) {
  const [s, setS] = useState<string | null>(null);
  useEffect(() => {
    if (!iso) return;
    const d = new Date(iso);
    const opts: Intl.DateTimeFormatOptions = mode === 'date' ? { day: 'numeric', month: 'short', year: 'numeric' }
      : mode === 'time' ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
    setS(d.toLocaleString(undefined, opts));
  }, [iso, mode]);
  if (!iso) return <>—</>;
  return <time dateTime={new Date(iso).toISOString()} suppressHydrationWarning>{s ?? new Date(iso).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'}</time>;
}
