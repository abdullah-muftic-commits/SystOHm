'use client';
import { useState } from 'react';
import { Checkbox } from '@/components/ui';

/** Settings checkbox that asks the browser for permission when it is switched on. */
export function BrowserNotifyCheckbox({ defaultChecked }: { defaultChecked: boolean }) {
  const [checked, setChecked] = useState(defaultChecked);
  const [note, setNote] = useState<string | null>(null);
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  return (
    <div>
      <Checkbox name="browser" checked={checked} label="Browser notifications while SystOHm Connect is open in another tab"
        hint={note ?? (supported ? 'Shown when a new notification arrives and this site is in the background.' : 'This browser does not support notifications.')}
        onChange={async (e) => {
          const on = e.target.checked; setChecked(on); setNote(null);
          if (on && supported && Notification.permission !== 'granted') {
            const p = await Notification.requestPermission();
            if (p !== 'granted') { setChecked(false); setNote('The browser blocked notifications. Allow them in the site settings, then try again.'); }
          }
        }} />
    </div>
  );
}
