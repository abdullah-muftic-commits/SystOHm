'use client';
import { Download, FileText, Sheet, Braces } from 'lucide-react';
import { Menu, MenuItem, MenuLabel } from '@/components/ui-client';
import { btn } from '@/components/ui';

export function ExportMenu({ qs }: { qs: string }) {
  const go = (format: string) => { window.location.href = `/api/contributions/export?format=${format}${qs ? `&${qs}` : ''}`; };
  return (
    <Menu trigger={<button className={btn('secondary')}><Download className="h-4 w-4" />Export</button>}>
      <MenuLabel>Download this record</MenuLabel>
      <MenuItem icon={<FileText className="h-4 w-4" />} onSelect={() => go('md')}>Summary (Markdown)</MenuItem>
      <MenuItem icon={<Sheet className="h-4 w-4" />} onSelect={() => go('csv')}>Spreadsheet (CSV)</MenuItem>
      <MenuItem icon={<Braces className="h-4 w-4" />} onSelect={() => go('json')}>Data (JSON)</MenuItem>
    </Menu>
  );
}
