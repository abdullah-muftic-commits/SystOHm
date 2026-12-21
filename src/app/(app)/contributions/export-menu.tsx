'use client';
import { Download } from 'lucide-react';
import { Menu, MenuItem, MenuLabel } from '@/components/ui-client';
import { btn } from '@/components/ui';

export function ExportMenu({ qs }: { qs: string }) {
  const go = (format: string) => { window.location.href = `/api/contributions/export?format=${format}${qs ? `&${qs}` : ''}`; };
  return (
    <Menu trigger={<button className={btn('secondary')}>Export</button>}>
      <MenuLabel>Download this record</MenuLabel>
      <MenuItem onSelect={() => go('md')}>Summary (Markdown)</MenuItem>
      <MenuItem onSelect={() => go('csv')}>Spreadsheet (CSV)</MenuItem>
      <MenuItem onSelect={() => go('json')}>Data (JSON)</MenuItem>
    </Menu>
  );
}
