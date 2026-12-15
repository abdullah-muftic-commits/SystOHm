import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { loadDatabase } from '@/lib/databases';
import { audit } from '@/lib/events';
import { TITLE_FIELD, applyView, textOf, valueOf, type DateValue, type Field } from '@/lib/database-model';

/** Spreadsheet formula injection guard: cells starting with these characters are prefixed with an apostrophe. */
const cell = (s: string) => {
  const v = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};

/** CSV export of one view (its filters, sorting and visible fields), under the viewer's own permissions. The export is audited. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const out = await asUser(u.id, async (tx) => {
    const db = await loadDatabase(tx, id, 20_000);
    if (!db) return null;
    const view = db.views.find((v) => v.id === req.nextUrl.searchParams.get('view')) ?? db.views[0];
    const records = view ? applyView(db.records, view, db.fields, db.lookups, { search: req.nextUrl.searchParams.get('q') ?? undefined, me: u.id }) : db.records;
    const fields: Field[] = view?.visible ? db.fields.filter((f) => f.id === TITLE_FIELD || view.visible!.includes(f.id)) : db.fields;
    const text = (f: Field, v: unknown) => {
      if (v === null || v === undefined) return '';
      if (f.type === 'number') return String(v);
      if (f.type === 'date') { const d = v as DateValue; return d.end ? `${d.start} – ${d.end}` : d.start; }
      if (f.type === 'formula') return v === '#ERROR' ? '' : typeof v === 'number' ? String(Math.round(v * 1e6) / 1e6) : String(v);
      if (['member', 'file', 'group', 'relation'].includes(f.type)) return textOf(f, v, db.lookups).split(', ').filter(Boolean).join('; ');
      return textOf(f, v, db.lookups);
    };
    const lines = [fields.map((f) => cell(f.name)).join(','), ...records.map((r) => fields.map((f) => cell(text(f, valueOf(f, r, db.fields)))).join(','))];
    await audit(tx, 'database.exported', { resourceId: id, groupId: db.r.ownerGroupId, new: { view: view?.name ?? null, records: records.length, format: 'csv' } });
    return { csv: '﻿' + lines.join('\r\n') + '\r\n', title: db.r.title };
  });
  if (!out) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const name = out.title.replace(/[^\w\- ]+/g, '').trim().slice(0, 80) || 'database';
  return new NextResponse(out.csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}.csv"`, 'cache-control': 'no-store' } });
}
