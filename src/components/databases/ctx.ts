import type { DbRecord, Field, Lookups, View } from '@/lib/database-model';

/** Everything a view layout needs: data, permissions and the mutations it may trigger. */
export type DbCtx = {
  dbId: string;
  fields: Field[];
  lk: Lookups;
  editable: boolean;     // may change records
  canSchema: boolean;    // may change fields
  groups: { id: string; code: string; color: string }[];
  relationOptions: (f: Field) => { id: string; title: string }[];
  view: View;
  shown: Field[];        // visible fields of the view, title first
  compact?: boolean;
  me: string;
  commit: (recordId: string, fieldId: string, value: unknown, lookups?: Partial<Lookups>) => void;
  open: (recordId: string) => void;
  create: (values?: Record<string, unknown>, after?: string | null) => void;
  move: (recordId: string, beforeId: string | null, afterId: string | null) => void;
  addOption: (fieldId: string, label: string) => string | null;
  updateView: (patch: Partial<View>) => void;
  editField?: (fieldId: string) => void;
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
};

export type Grouped = { key: string; label: string; color: string | null; records: DbRecord[] }[];
