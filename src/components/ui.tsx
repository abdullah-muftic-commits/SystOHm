import Link from 'next/link';
import { cloneElement, isValidElement, useId, type ComponentProps, type ReactNode } from 'react';
import { cn, initials } from '@/lib/utils';

/* Presentational primitives that are safe in server and client components. */

export const buttonStyles = {
  base: 'inline-flex items-center justify-center gap-2 rounded-sm border font-medium tracking-[0.005em] transition-colors duration-200 ease-out select-none disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap',
  variant: {
    primary: 'border-primary bg-primary text-primary-fg hover:border-primary-hover hover:bg-primary-hover',
    accent: 'border-accent bg-accent text-white hover:brightness-95',
    secondary: 'border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-2',
    outline: 'border-primary bg-transparent text-primary hover:bg-primary hover:text-primary-fg',
    ghost: 'border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink',
    subtle: 'border-transparent bg-surface-2 text-ink hover:bg-surface-3',
    danger: 'border-danger bg-danger text-white hover:brightness-95',
    'danger-ghost': 'border-transparent text-danger hover:bg-danger-soft',
  },
  size: { xs: 'h-7 px-2 text-xs', sm: 'h-8 px-3 text-sm', md: 'h-9 px-4 text-sm', lg: 'h-11 px-5 text-base', icon: 'h-9 w-9', 'icon-sm': 'h-8 w-8' },
};
export type ButtonVariant = keyof typeof buttonStyles.variant;
export type ButtonSize = keyof typeof buttonStyles.size;
export function btn(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md', extra?: string) {
  return cn(buttonStyles.base, buttonStyles.variant[variant], buttonStyles.size[size], extra);
}

export function Button({ variant = 'secondary', size = 'md', className, ...p }: ComponentProps<'button'> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button type={p.type ?? 'button'} className={btn(variant, size, className)} {...p} />;
}

export function LinkButton({ href, variant = 'secondary', size = 'md', className, children, ...p }: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <Link href={href} className={btn(variant, size, className)} {...p}>{children}</Link>;
}

export const inputCls = 'w-full rounded-sm border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted/80 transition-colors duration-200 ease-out hover:border-line-strong focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60';

export function Input({ className, ...p }: ComponentProps<'input'>) {
  return <input className={cn(inputCls, 'h-9', className)} {...p} />;
}
export function Textarea({ className, ...p }: ComponentProps<'textarea'>) {
  return <textarea className={cn(inputCls, 'min-h-24 leading-relaxed', className)} {...p} />;
}
export function Select({ className, children, ...p }: ComponentProps<'select'>) {
  return (
    <select className={cn(inputCls, 'h-9 pr-8 appearance-none bg-[url("data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A//www.w3.org/2000/svg%27%20width%3D%2712%27%20height%3D%2712%27%20viewBox%3D%270%200%2024%2024%27%20fill%3D%27none%27%20stroke%3D%27%235A665E%27%20stroke-width%3D%272.5%27%3E%3Cpath%20d%3D%27m6%209%206%206%206-6%27/%3E%3C/svg%3E")] bg-[length:12px] bg-[right_0.7rem_center] bg-no-repeat', className)} {...p}>
      {children}
    </select>
  );
}

/**
 * A labelled form control. When the child is a single input, select or textarea, the label is linked to it automatically;
 * otherwise (people pickers, option groups) the wrapper becomes a group named by the label.
 */
export function Field({ label, hint, children, className, htmlFor, required }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string; htmlFor?: string; required?: boolean }) {
  const auto = useId();
  let id = htmlFor;
  let child = children;
  if (!id && isValidElement<{ id?: string }>(children) && LABELLABLE.has(children.type)) {
    id = children.props.id ?? `f${auto}`;
    child = cloneElement(children, { id });
  }
  const labelId = `l${auto}`;
  return (
    <div className={cn('space-y-1.5', className)} {...(id ? {} : { role: 'group', 'aria-labelledby': labelId })}>
      <label htmlFor={id} id={labelId} className="block text-sm font-medium text-ink-2">
        {label}{required && <span className="text-accent"> *</span>}
      </label>
      {child}
      {hint && <p className="text-xs text-muted leading-relaxed">{hint}</p>}
    </div>
  );
}

const LABELLABLE = new Set<unknown>(['input', 'select', 'textarea', Input, Select, Textarea]);

export function Checkbox({ label, hint, className, ...p }: ComponentProps<'input'> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <label className={cn('flex items-start gap-2.5 text-sm cursor-pointer group', className)}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 rounded-sm border-line-strong accent-[var(--primary)] cursor-pointer" {...p} />
      <span>
        <span className="text-ink group-hover:text-ink">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export function Card({ className, children, hover, ...p }: ComponentProps<'div'> & { hover?: boolean }) {
  return <div className={cn('card', hover && 'card-hover', className)} {...p}>{children}</div>;
}

export function CardHeader({ title, icon, action, subtitle, className }: { title: ReactNode; icon?: ReactNode; action?: ReactNode; subtitle?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-3 px-5 pt-4 pb-3', className)}>
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-[0.9rem] font-medium text-ink">
          {icon && <span className="text-muted [&>svg]:h-4 [&>svg]:w-4">{icon}</span>}
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

const badgeTones = {
  neutral: 'bg-surface-2 text-ink-2 border-line',
  primary: 'bg-primary-soft text-primary border-primary/25',
  accent: 'bg-accent-soft text-accent border-accent/30',
  ochre: 'bg-ochre-soft text-ochre border-ochre/30',
  danger: 'bg-danger-soft text-danger border-danger/30',
  success: 'bg-success-soft text-success border-success/30',
  info: 'bg-info-soft text-info border-info/25',
};
export type Tone = keyof typeof badgeTones;
export function Badge({ tone = 'neutral', children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return <span title={title} className={cn('inline-flex items-center gap-1 rounded-sm border px-1.5 py-px text-[11px] font-medium leading-4 whitespace-nowrap', badgeTones[tone], className)}>{children}</span>;
}

export function GroupTag({ code, color, className, href }: { code: string | null | undefined; color?: string | null; className?: string; href?: string }) {
  if (!code) return null;
  const inner = (
    <span className={cn('inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-px font-mono text-[10.5px] font-medium leading-4 tracking-[0.04em]', className)}
      style={{ background: `color-mix(in oklab, ${color ?? '#888'} 7%, var(--surface))`, borderColor: `color-mix(in oklab, ${color ?? '#888'} 32%, var(--border))`, color: `color-mix(in oklab, ${color ?? '#888'} 45%, var(--text))` }}>
      <span className="h-1.5 w-1.5" style={{ background: color ?? '#888' }} />
      {code}
    </span>
  );
  return href ? <Link href={href} className="hover:opacity-80">{inner}</Link> : inner;
}

const avatarPalette = ['#163020', '#2C6B43', '#4F6B57', '#1E40AF', '#3B5A7A', '#8C6A12', '#AA4927', '#6B5A4A'];
export function avatarColor(seed: string) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) | 0;
  return avatarPalette[Math.abs(h) % avatarPalette.length];
}

/** `decorative` draws the initials with CSS so they add no text to the accessible name of a surrounding control. */
export function Avatar({ name, id, size = 32, src, className, ring, decorative }: { name: string | null | undefined; id?: string; size?: number; src?: string | null; className?: string; ring?: boolean; decorative?: boolean }) {
  const color = avatarColor(id ?? name ?? '?');
  return (
    <span title={decorative ? undefined : name ?? undefined} aria-hidden={decorative || undefined} data-initials={decorative && !src ? initials(name) : undefined}
      className={cn('relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-medium text-white select-none', decorative && 'before:content-[attr(data-initials)]', ring && 'ring-2 ring-surface', className)}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38), background: color }}>
      {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : decorative ? null : initials(name)}
    </span>
  );
}

export function AvatarStack({ people, max = 4, size = 26 }: { people: { id: string; name: string | null }[]; max?: number; size?: number }) {
  const shown = people.slice(0, max);
  return (
    <span className="flex -space-x-2">
      {shown.map((p) => <Avatar key={p.id} id={p.id} name={p.name} size={size} ring />)}
      {people.length > max && (
        <span className="inline-flex items-center justify-center rounded-full bg-surface-3 font-mono text-[10px] font-medium text-ink-2 ring-2 ring-surface" style={{ width: size, height: size }}>+{people.length - max}</span>
      )}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow, icon, className }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <header className={cn('mb-6 flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between animate-rise', className)}>
      <div className="min-w-0">
        {(eyebrow || icon) && <div className="eyebrow mb-2 flex items-center gap-2">{icon && <span className="text-primary [&>svg]:h-3.5 [&>svg]:w-3.5">{icon}</span>}{eyebrow}</div>}
        <h1 className="font-display text-[1.85rem] leading-[1.15] text-ink sm:text-[2.15rem]">
          <span className="min-w-0 break-words">{title}</span>
        </h1>
        {subtitle && <p className="mt-2 max-w-3xl text-[0.925rem] text-muted leading-relaxed">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function EmptyState({ icon, title, children, action, className }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-sm border border-line bg-surface px-6 py-12 text-center animate-fade-in', className)}>
      {icon && <div className="mb-4 flex h-10 w-10 items-center justify-center border border-line bg-surface-2 text-muted [&>svg]:h-5 [&>svg]:w-5">{icon}</div>}
      <div className="font-display text-xl text-ink-2">{title}</div>
      {children && <div className="mt-1 max-w-md text-sm text-muted leading-relaxed">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton h-4', className)} />;
}

export function Progress({ value, className, tone = 'primary', label = 'Progress' }: { value: number; className?: string; tone?: 'primary' | 'accent' | 'ochre' | 'danger' | 'success'; label?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className={cn('h-1 w-full overflow-hidden bg-surface-3', className)} role="progressbar" aria-label={label} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full transition-[width] duration-700 ease-out" style={{ width: `${v}%`, background: `var(--${tone === 'primary' ? 'primary' : tone})` }} />
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-muted">{children}</kbd>;
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div className="rounded-sm border border-line bg-surface px-4 py-3">
      <div className="eyebrow">{label}</div>
      <div className="mt-1.5 font-mono text-2xl font-medium tabular-nums text-ink">{value}</div>
      {/* The figure stays neutral; a warning lives in the hint line, where it says what it means. */}
      {hint && <div className={cn('mt-0.5 text-xs', tone === 'danger' ? 'text-danger' : 'text-muted')}>{hint}</div>}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-center justify-between first:mt-0">
      <h2 className="eyebrow">{children}</h2>
      {action}
    </div>
  );
}

export function Notice({ tone = 'info', title, children, className }: { tone?: 'info' | 'warning' | 'danger' | 'success'; title?: ReactNode; children: ReactNode; className?: string }) {
  const t = { info: 'border-info/30 bg-info-soft text-info', warning: 'border-ochre/30 bg-ochre-soft text-ochre', danger: 'border-danger/30 bg-danger-soft text-danger', success: 'border-success/30 bg-success-soft text-success' }[tone];
  return (
    <div className={cn('rounded-sm border border-l-[3px] px-4 py-3 text-sm', t, className)}>
      {title && <div className="font-medium">{title}</div>}
      <div className="text-ink-2 leading-relaxed [&_a]:underline">{children}</div>
    </div>
  );
}

export function Tabs({ items, active }: { items: { href: string; label: ReactNode; key: string; count?: number }[]; active: string }) {
  return (
    <nav className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b border-line px-1" aria-label="Sections">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === active ? 'page' : undefined}
          className={cn('relative -mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors',
            i.key === active ? 'border-primary text-ink font-medium' : 'border-transparent text-muted hover:text-ink hover:border-line-strong')}>
          {i.label}
          {i.count ? <span className="border border-line bg-surface-2 px-1 font-mono text-[10px] text-muted">{i.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

export function DefList({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(110px,auto)_1fr] gap-x-4 gap-y-2 text-sm">
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="min-w-0 break-words text-ink">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
