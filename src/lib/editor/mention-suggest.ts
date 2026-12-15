'use client';
import type { SuggestionOptions, SuggestionProps, SuggestionKeyDownProps } from '@tiptap/suggestion';

type Person = { id: string; name: string; institution: string | null };

/** @-mention suggestions for the editor, rendered as a small accessible listbox. */
export const mentionSuggestion: Omit<SuggestionOptions<Person>, 'editor'> = {
  char: '@',
  items: async ({ query }) => {
    try {
      const r = await fetch(`/api/people?q=${encodeURIComponent(query)}`);
      return ((await r.json()).people ?? []).slice(0, 8);
    } catch { return []; }
  },
  render: () => {
    let el: HTMLDivElement | null = null;
    let index = 0;
    let props: SuggestionProps<Person> | null = null;
    const draw = () => {
      if (!el || !props) return;
      const rect = props.clientRect?.();
      if (rect) { el.style.left = `${rect.left + window.scrollX}px`; el.style.top = `${rect.bottom + window.scrollY + 6}px`; }
      el.innerHTML = '';
      if (!props.items.length) { el.innerHTML = '<div class="px-3 py-2 text-xs text-muted">No matching members</div>'; return; }
      props.items.forEach((p, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'option');
        b.setAttribute('aria-selected', String(i === index));
        b.className = `flex w-full flex-col items-start rounded-lg px-3 py-1.5 text-left text-sm ${i === index ? 'bg-primary-soft text-ink' : 'text-ink-2 hover:bg-surface-2'}`;
        b.innerHTML = `<span class="font-medium"></span><span class="text-xs text-muted"></span>`;
        (b.children[0] as HTMLElement).textContent = p.name;
        (b.children[1] as HTMLElement).textContent = p.institution ?? '';
        b.onmousedown = (e) => { e.preventDefault(); props!.command({ id: p.id, label: p.name } as never); };
        el!.appendChild(b);
      });
    };
    return {
      onStart: (p) => {
        props = p; index = 0;
        el = document.createElement('div');
        el.setAttribute('role', 'listbox');
        el.className = 'absolute z-[80] w-64 rounded-xl border border-line bg-surface p-1 shadow-xl animate-pop';
        document.body.appendChild(el);
        draw();
      },
      onUpdate: (p) => { props = p; index = Math.min(index, Math.max(0, p.items.length - 1)); draw(); },
      onKeyDown: ({ event }: SuggestionKeyDownProps) => {
        if (!props) return false;
        if (event.key === 'ArrowDown') { index = (index + 1) % Math.max(1, props.items.length); draw(); return true; }
        if (event.key === 'ArrowUp') { index = (index - 1 + props.items.length) % Math.max(1, props.items.length); draw(); return true; }
        if (event.key === 'Enter' || event.key === 'Tab') { const p = props.items[index]; if (p) props.command({ id: p.id, label: p.name } as never); return true; }
        if (event.key === 'Escape') { el?.remove(); el = null; return true; }
        return false;
      },
      onExit: () => { el?.remove(); el = null; props = null; },
    };
  },
};
