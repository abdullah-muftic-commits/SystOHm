'use client';
import { useState } from 'react';
import { FileText, ClipboardList, NotebookPen, FlaskConical, BookOpen, FileCheck2, ChartColumn, GraduationCap, Plane, Landmark, ScrollText, File } from 'lucide-react';
import { cn } from '@/lib/utils';

const ICONS: Record<string, typeof File> = {
  meeting_agenda: ClipboardList, meeting_minutes: NotebookPen, research_proposal: FlaskConical, manuscript: ScrollText, literature_review: BookOpen,
  protocol: FileCheck2, deliverable: FileText, progress_report: ChartColumn, training_school_report: GraduationCap, stsm_report: Plane, policy_brief: Landmark,
};

export function TemplatePicker({ templates, initial }: { templates: { key: string; name: string; description: string | null }[]; initial: string }) {
  const [sel, setSel] = useState(initial);
  const all = [{ key: '', name: 'Blank document', description: 'Start with an empty page.' }, ...templates];
  return (
    <fieldset>
      <legend className="mb-3 text-sm font-medium text-ink">Template</legend>
      <input type="hidden" name="template" value={sel} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup">
        {all.map((t) => {
          const I = ICONS[t.key] ?? File;
          const on = sel === t.key;
          return (
            <button type="button" key={t.key || 'blank'} role="radio" aria-checked={on} onClick={() => setSel(t.key)}
              className={cn('group relative flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition-colors duration-200',
                on ? 'border-primary bg-primary-soft/60 shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_18%,transparent)]' : 'border-line bg-surface hover:border-line-strong hover:shadow-md')}>
              <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl transition', on ? 'bg-primary text-primary-fg' : 'bg-surface-2 text-ink-2 group-hover:bg-accent-soft group-hover:text-accent')}><I className="h-4.5 w-4.5" /></span>
              <span className="text-sm font-medium text-ink">{t.name}</span>
              {t.description && <span className="line-clamp-2 text-xs text-muted">{t.description}</span>}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
