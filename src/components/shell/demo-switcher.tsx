'use client';
import { useEffect, useState } from 'react';
import { Drama } from 'lucide-react';
import { Menu, MenuItem, MenuLabel } from '@/components/ui-client';
import { demoSwitch } from '@/app/(auth)/actions';

/** Demonstration-only role switcher. Rendered only when DEMO_MODE=true and the signed-in account is a demo account. */
export function DemoSwitcher({ currentId }: { currentId: string }) {
  const [accounts, setAccounts] = useState<{ id: string; name: string; role: string }[]>([]);
  useEffect(() => { fetch('/api/demo-accounts').then((r) => (r.ok ? r.json() : [])).then(setAccounts).catch(() => {}); }, []);
  return (
    <Menu trigger={<button className="flex h-10 items-center gap-1.5 border border-dashed border-ochre bg-ochre-soft px-2.5 text-[13px] font-semibold text-ochre hover:brightness-95" title="Demo: switch role"><Drama className="h-4 w-4 md:hidden" aria-hidden /><span className="sr-only md:not-sr-only">Demo role</span></button>}>
      <MenuLabel>Demonstration only — view as</MenuLabel>
      <div className="max-h-[60vh] overflow-y-auto">
        {accounts.map((a) => (
          <MenuItem key={a.id} disabled={a.id === currentId} onSelect={() => { const fd = new FormData(); fd.set('user_id', a.id); void demoSwitch(fd); }}>
            <span className="flex flex-col"><span>{a.name}</span><span className="text-[11px] text-muted">{a.role}</span></span>
          </MenuItem>
        ))}
      </div>
    </Menu>
  );
}
