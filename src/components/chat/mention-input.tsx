'use client';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Avatar } from '@/components/ui';
import { cn } from '@/lib/utils';

type Person = { id: string; name: string; institution: string | null };

/**
 * Plain textarea with @mention autocomplete. Selecting a person inserts a stable token
 * `@[Name](user-id)` which the server parses to notify that person; the token is shown as a chip when rendered.
 */
export const MentionTextarea = forwardRef<HTMLTextAreaElement, Omit<React.ComponentProps<'textarea'>, 'value' | 'onChange'> & { value: string; onValueChange: (v: string) => void; onSubmit?: () => void }>(
  function MentionTextarea({ value, onValueChange, onSubmit, className, onKeyDown, ...p }, ref) {
    const el = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => el.current!);
    const [q, setQ] = useState<string | null>(null);
    const [people, setPeople] = useState<Person[]>([]);
    const [sel, setSel] = useState(0);
    useEffect(() => {
      if (q === null) { setPeople([]); return; }
      const ctl = new AbortController();
      const t = setTimeout(async () => {
        try { const r = await fetch(`/api/people?q=${encodeURIComponent(q)}`, { signal: ctl.signal }); if (r.ok) { setPeople((await r.json()).people.slice(0, 7)); setSel(0); } } catch {}
      }, 120);
      return () => { clearTimeout(t); ctl.abort(); };
    }, [q]);
    // grow with content
    useEffect(() => { const t = el.current; if (t) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 260) + 'px'; } }, [value]);
    const detect = (v: string, pos: number) => {
      const m = /(^|\s)@([\p{L}\-' ]{0,30})$/u.exec(v.slice(0, pos));
      setQ(m && !m[2].includes('  ') ? m[2] : null);
    };
    const pick = (person: Person) => {
      const t = el.current!; const pos = t.selectionStart;
      const before = value.slice(0, pos).replace(/@([\p{L}\-' ]{0,30})$/u, `@[${person.name}](${person.id}) `);
      const next = before + value.slice(pos);
      onValueChange(next); setQ(null);
      requestAnimationFrame(() => { t.focus(); t.setSelectionRange(before.length, before.length); });
    };
    return (
      <div className="relative flex-1">
        <textarea ref={el} value={value} rows={1} {...p}
          className={cn('block w-full resize-none bg-transparent text-sm leading-6 text-ink outline-none placeholder:text-muted/80', className)}
          onChange={(e) => { onValueChange(e.target.value); detect(e.target.value, e.target.selectionStart); }}
          onKeyDown={(e) => {
            if (people.length && q !== null) {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => (s + 1) % people.length); return; }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => (s - 1 + people.length) % people.length); return; }
              if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(people[sel]); return; }
              if (e.key === 'Escape') { e.preventDefault(); setQ(null); return; }
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && onSubmit) { e.preventDefault(); onSubmit(); return; }
            onKeyDown?.(e);
          }}
          onBlur={() => setTimeout(() => setQ(null), 150)}
          aria-autocomplete="list"
        />
        <span role="status" className="sr-only">{q !== null && people.length > 0 ? `${people.length} people match. Use the arrow keys to choose.` : ''}</span>
        {q !== null && people.length > 0 && (
          <ul role="listbox" className="absolute bottom-full left-0 z-30 mb-2 w-72 overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-xl animate-pop">
            <li className="px-2 py-1 text-[11px] font-medium text-muted">Mention someone</li>
            {people.map((x, i) => (
              <li key={x.id} role="option" aria-selected={i === sel}>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); pick(x); }} onMouseEnter={() => setSel(i)}
                  className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm', i === sel ? 'bg-primary-soft text-ink' : 'text-ink-2')}>
                  <Avatar id={x.id} name={x.name} size={22} />
                  <span className="min-w-0 flex-1 truncate">{x.name}</span>
                  {x.institution && <span className="max-w-24 truncate text-[11px] text-muted">{x.institution}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  });
