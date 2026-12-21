import { FileDown } from 'lucide-react';
import { btn } from '@/components/ui';

/** Download links for the progress report of one group (code) or the whole Action. */
export function ProgressReportLinks({ group = 'all' }: { group?: string }) {
  const href = (f: string) => `/api/reports/progress?group=${encodeURIComponent(group)}&format=${f}`;
  return (
    <div className="inline-flex max-w-full flex-wrap items-center" role="group" aria-label="Download progress report">
      <a href={href('html')} className={btn('secondary', 'sm', 'rounded-r-none')}><FileDown className="h-3.5 w-3.5" />Progress report</a>
      <a href={href('md')} className={btn('secondary', 'sm', '-ml-px rounded-none font-mono text-[11px]')} title="Markdown">MD</a>
      <a href={href('csv')} className={btn('secondary', 'sm', '-ml-px rounded-l-none font-mono text-[11px]')} title="Deliverables as CSV">CSV</a>
    </div>
  );
}
