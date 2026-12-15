/** Shared (client + server) model for Notion-style custom databases: fields, views, validation, formulas, filtering. */

export const FIELD_TYPES = {
  text: { label: 'Text', hint: 'Short text' },
  rich_text: { label: 'Rich text', hint: 'Longer text with formatting (Markdown)' },
  number: { label: 'Number', hint: 'A number, optionally formatted' },
  date: { label: 'Date', hint: 'A date, with optional end date' },
  checkbox: { label: 'Checkbox', hint: 'Yes / no' },
  select: { label: 'Single select', hint: 'One option from a list' },
  multi_select: { label: 'Multi-select', hint: 'Several options from a list' },
  member: { label: 'Member', hint: 'People on the platform' },
  file: { label: 'File attachment', hint: 'Files from the repository' },
  group: { label: 'Working Group', hint: 'Reference to Working Groups' },
  relation: { label: 'Relation', hint: 'Links to records of a database' },
  url: { label: 'URL / DOI', hint: 'A web address or a DOI' },
  formula: { label: 'Calculated', hint: 'Computed from other fields' },
} as const;
export type FieldType = keyof typeof FIELD_TYPES;

export const OPTION_COLORS = ['#C8643B', '#B98A23', '#5E8C4A', '#3F6E8C', '#7A5C99', '#B4536B', '#8A7A66', '#2F8F86'];

export type SelectOption = { id: string; label: string; color: string };
export type Field = {
  id: string; name: string; type: FieldType; description?: string;
  options?: SelectOption[];                 // select, multi_select
  numberFormat?: 'plain' | 'integer' | 'raw' | 'percent' | 'euro';
  withEnd?: boolean;                        // date ranges
  relationDb?: string | null;               // relation: target database (null = this one)
  formula?: string;                         // formula
};
export const VIEW_TYPES = {
  table: { label: 'Table' }, kanban: { label: 'Board' }, calendar: { label: 'Calendar' }, gallery: { label: 'Gallery' }, list: { label: 'List' }, timeline: { label: 'Timeline' },
} as const;
export type ViewType = keyof typeof VIEW_TYPES;
export type FilterOp = 'contains' | 'not_contains' | 'is' | 'is_not' | 'empty' | 'not_empty' | 'gt' | 'lt' | 'gte' | 'lte' | 'before' | 'after' | 'checked' | 'unchecked' | 'has' | 'has_not';
export type Filter = { fieldId: string; op: FilterOp; value?: string | number | null };
export type Sort = { fieldId: string; dir: 'asc' | 'desc' };
export type View = {
  id: string; name: string; type: ViewType; filters: Filter[]; filterMode?: 'and' | 'or'; sorts: Sort[];
  groupBy?: string | null; dateField?: string | null; visible?: string[] | null; widths?: Record<string, number>; coverField?: string | null;
};
export type DbRecord = { id: string; values: Record<string, unknown>; position: number; createdAt: string; updatedAt: string; createdBy: string | null; updatedBy: string | null };
export type DateValue = { start: string; end?: string | null };

export const TITLE_FIELD = 'title';

export function rid() { return Math.random().toString(36).slice(2, 9) + Math.random().toString(36).slice(2, 5); }

/* ------------------------------------------------------------------ validation */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DOI = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/\S+)$/i;

export class ValueError extends Error {}

/** Normalises and validates one value for a field. Returns null for "empty". Throws ValueError with a plain-English message. */
export function cleanValue(f: Field, v: unknown): unknown {
  if (v === undefined || v === null || v === '') return null;
  const ids = (max: number, check?: (s: string) => boolean) => {
    const arr = (Array.isArray(v) ? v : [v]).map(String).filter(Boolean);
    if (arr.length > max) throw new ValueError(`“${f.name}” accepts at most ${max} items.`);
    if (check && arr.some((x) => !check(x))) throw new ValueError(`“${f.name}” contains an invalid reference.`);
    return arr.length ? [...new Set(arr)] : null;
  };
  switch (f.type) {
    case 'text': return String(v).slice(0, 2_000);
    case 'rich_text': return String(v).slice(0, 40_000);
    case 'number': {
      const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
      if (!Number.isFinite(n)) throw new ValueError(`“${f.name}” must be a number.`);
      return f.numberFormat === 'integer' || f.numberFormat === 'raw' ? Math.round(n) : n;
    }
    case 'date': {
      const d = (typeof v === 'string' ? { start: v } : v) as DateValue;
      if (!d || typeof d.start !== 'string' || !ISO_DATE.test(d.start)) throw new ValueError(`“${f.name}” must be a date.`);
      if (d.end && !ISO_DATE.test(d.end)) throw new ValueError(`The end of “${f.name}” must be a date.`);
      if (d.end && d.end < d.start) throw new ValueError(`The end of “${f.name}” is before its start.`);
      return { start: d.start, ...(f.withEnd && d.end ? { end: d.end } : {}) };
    }
    case 'checkbox': return v === true || v === 'true' || v === 'on';
    case 'select': {
      const s = String(v);
      if (!(f.options ?? []).some((o) => o.id === s)) throw new ValueError(`“${s}” is not an option of “${f.name}”.`);
      return s;
    }
    case 'multi_select': return ids(50, (s) => (f.options ?? []).some((o) => o.id === s));
    case 'member': case 'file': case 'group': return ids(100, (s) => UUID.test(s));
    case 'relation': return ids(200, (s) => UUID.test(s));
    case 'url': {
      const s = String(v).trim();
      const doi = s.match(DOI);
      if (doi) return `https://doi.org/${doi[1]}`;
      if (!/^https?:\/\/[^\s]+$/i.test(s) || s.length > 2000) throw new ValueError(`“${f.name}” must be a web address starting with https:// or a DOI such as 10.1000/xyz.`);
      return s;
    }
    case 'formula': return null; // never stored
  }
}

export function cleanField(raw: Field, all: Field[]): Field {
  const name = String(raw.name ?? '').trim().slice(0, 100);
  if (!name) throw new ValueError('Every field needs a name.');
  if (!(raw.type in FIELD_TYPES)) throw new ValueError(`Unknown field type for “${name}”.`);
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(raw.id)) throw new ValueError('Invalid field id.');
  const f: Field = { id: raw.id, name, type: raw.type };
  if (raw.description) f.description = String(raw.description).slice(0, 500);
  if (raw.type === 'select' || raw.type === 'multi_select') {
    const seen = new Set<string>();
    f.options = (raw.options ?? []).slice(0, 100).map((o) => ({ id: String(o.id).slice(0, 40), label: String(o.label ?? '').trim().slice(0, 100) || 'Option', color: /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : OPTION_COLORS[0] }))
      .filter((o) => /^[a-zA-Z0-9_-]+$/.test(o.id) && !seen.has(o.id) && (seen.add(o.id), true));
  }
  if (raw.type === 'number') f.numberFormat = (['plain', 'integer', 'raw', 'percent', 'euro'] as const).includes(raw.numberFormat as 'plain') ? raw.numberFormat : 'plain';
  if (raw.type === 'date') f.withEnd = !!raw.withEnd;
  if (raw.type === 'relation') f.relationDb = raw.relationDb && UUID.test(raw.relationDb) ? raw.relationDb : null;
  if (raw.type === 'formula') {
    f.formula = String(raw.formula ?? '').slice(0, 1000);
    const err = checkFormula(f.formula, all.filter((x) => x.id !== f.id));
    if (err) throw new ValueError(`Formula of “${name}”: ${err}`);
  }
  return f;
}

export function cleanView(raw: View, fields: Field[]): View {
  const fid = new Set(fields.map((f) => f.id));
  const type = raw.type in VIEW_TYPES ? raw.type : 'table';
  const ops: FilterOp[] = ['contains', 'not_contains', 'is', 'is_not', 'empty', 'not_empty', 'gt', 'lt', 'gte', 'lte', 'before', 'after', 'checked', 'unchecked', 'has', 'has_not'];
  const v: View = {
    id: /^[a-zA-Z0-9_-]{1,40}$/.test(raw.id) ? raw.id : rid(), name: String(raw.name ?? '').trim().slice(0, 80) || VIEW_TYPES[type].label, type,
    filters: (raw.filters ?? []).filter((x) => fid.has(x.fieldId) && ops.includes(x.op)).slice(0, 20).map((x) => ({ fieldId: x.fieldId, op: x.op, value: x.value === undefined ? null : typeof x.value === 'number' ? x.value : String(x.value ?? '').slice(0, 300) })),
    filterMode: raw.filterMode === 'or' ? 'or' : 'and',
    sorts: (raw.sorts ?? []).filter((x) => fid.has(x.fieldId)).slice(0, 5).map((x) => ({ fieldId: x.fieldId, dir: x.dir === 'desc' ? 'desc' : 'asc' })),
    groupBy: raw.groupBy && fid.has(raw.groupBy) ? raw.groupBy : null,
    dateField: raw.dateField && fid.has(raw.dateField) ? raw.dateField : null,
    coverField: raw.coverField && fid.has(raw.coverField) ? raw.coverField : null,
    visible: Array.isArray(raw.visible) ? raw.visible.filter((x) => fid.has(x)) : null,
    widths: Object.fromEntries(Object.entries(raw.widths ?? {}).filter(([k, w]) => fid.has(k) && typeof w === 'number' && w >= 60 && w <= 800)),
  };
  return v;
}

/* ------------------------------------------------------------------ formulas */
/*
 * A small, safe expression language (no eval): numbers, "strings", true/false, field references {Field name},
 * + - * / %, comparisons (= != < <= > >=), && || !, and functions:
 * if, and, or, not, round, floor, ceil, abs, min, max, sum, concat, lower, upper, length, contains, empty,
 * today, now, daysBetween, year, month, dateAdd, format, start, end (of a date range).
 */
type Tok = { t: 'num' | 'str' | 'ref' | 'id' | 'op' | '(' | ')' | ','; v: string };
function lex(src: string): Tok[] {
  const out: Tok[] = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) { let j = i; while (j < src.length && /[0-9.]/.test(src[j])) j++; out.push({ t: 'num', v: src.slice(i, j) }); i = j; continue; }
    if (c === '"' || c === "'") { let j = i + 1, s = ''; while (j < src.length && src[j] !== c) { if (src[j] === '\\' && j + 1 < src.length) j++; s += src[j++]; } if (j >= src.length) throw new Error('A text value is not closed with a quote.'); out.push({ t: 'str', v: s }); i = j + 1; continue; }
    if (c === '{') { const j = src.indexOf('}', i); if (j < 0) throw new Error('A field reference is missing its closing }.'); out.push({ t: 'ref', v: src.slice(i + 1, j).trim() }); i = j + 1; continue; }
    if (/[a-zA-Z_]/.test(c)) { let j = i; while (j < src.length && /[a-zA-Z0-9_]/.test(src[j])) j++; out.push({ t: 'id', v: src.slice(i, j) }); i = j; continue; }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '!=', '==', '&&', '||'].includes(two)) { out.push({ t: 'op', v: two === '==' ? '=' : two }); i += 2; continue; }
    if ('+-*/%<>=!'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    if (c === '(' || c === ')' || c === ',') { out.push({ t: c, v: c }); i++; continue; }
    throw new Error(`Unexpected character “${c}”.`);
  }
  return out;
}
type Node = { k: 'lit'; v: unknown } | { k: 'ref'; name: string } | { k: 'un'; op: string; a: Node } | { k: 'bin'; op: string; a: Node; b: Node } | { k: 'call'; fn: string; args: Node[] };
const PREC: Record<string, number> = { '||': 1, '&&': 2, '=': 3, '!=': 3, '<': 4, '<=': 4, '>': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
const FNS = ['if', 'and', 'or', 'not', 'round', 'floor', 'ceil', 'abs', 'min', 'max', 'sum', 'concat', 'lower', 'upper', 'length', 'contains', 'empty', 'today', 'now', 'daysBetween', 'year', 'month', 'dateAdd', 'format', 'start', 'end'];
function parse(src: string): Node {
  const ts = lex(src); let p = 0;
  const peek = () => ts[p];
  const primary = (): Node => {
    const t = ts[p++];
    if (!t) throw new Error('The formula ends unexpectedly.');
    if (t.t === 'num') { const n = Number(t.v); if (!Number.isFinite(n)) throw new Error(`“${t.v}” is not a number.`); return { k: 'lit', v: n }; }
    if (t.t === 'str') return { k: 'lit', v: t.v };
    if (t.t === 'ref') return { k: 'ref', name: t.v };
    if (t.t === 'op' && (t.v === '-' || t.v === '!')) return { k: 'un', op: t.v, a: unary() };
    if (t.t === '(') { const e = expr(0); if (ts[p++]?.t !== ')') throw new Error('A bracket is not closed.'); return e; }
    if (t.t === 'id') {
      if (t.v === 'true' || t.v === 'false') return { k: 'lit', v: t.v === 'true' };
      if (!FNS.includes(t.v)) throw new Error(`Unknown function “${t.v}”.`);
      if (ts[p++]?.t !== '(') throw new Error(`“${t.v}” must be followed by brackets.`);
      const args: Node[] = [];
      if (peek()?.t !== ')') { for (;;) { args.push(expr(0)); if (peek()?.t === ',') { p++; continue; } break; } }
      if (ts[p++]?.t !== ')') throw new Error(`The brackets of “${t.v}” are not closed.`);
      return { k: 'call', fn: t.v, args };
    }
    throw new Error(`Unexpected “${t.v}”.`);
  };
  const unary = (): Node => primary();
  const expr = (min: number): Node => {
    let a = unary();
    for (;;) {
      const t = peek();
      if (!t || t.t !== 'op' || !(t.v in PREC) || PREC[t.v] < min) return a;
      p++; const b = expr(PREC[t.v] + 1); a = { k: 'bin', op: t.v, a, b };
    }
  };
  const n = expr(0);
  if (p < ts.length) throw new Error(`Unexpected “${ts[p].v}”.`);
  return n;
}
function refs(n: Node, out: string[] = []): string[] {
  if (n.k === 'ref') out.push(n.name); else if (n.k === 'un') refs(n.a, out); else if (n.k === 'bin') { refs(n.a, out); refs(n.b, out); } else if (n.k === 'call') n.args.forEach((a) => refs(a, out));
  return out;
}
export function checkFormula(src: string, fields: Field[]): string | null {
  if (!src.trim()) return 'The formula is empty.';
  try {
    const n = parse(src);
    for (const r of refs(n)) {
      const f = fields.find((x) => x.name.toLowerCase() === r.toLowerCase());
      if (!f) return `There is no field called “${r}”.`;
      if (f.type === 'formula') return `“${r}” is itself calculated; formulas cannot refer to other formulas.`;
    }
    return null;
  } catch (e) { return (e as Error).message; }
}
const cache = new Map<string, Node | Error>();
const toNum = (x: unknown): number => (typeof x === 'number' ? x : typeof x === 'boolean' ? Number(x) : x && typeof x === 'object' && 'start' in x ? new Date((x as DateValue).start).getTime() / 86400000 : Number(x) || 0);
const toStr = (x: unknown): string => (x === null || x === undefined ? '' : Array.isArray(x) ? x.join(', ') : typeof x === 'object' && 'start' in (x as object) ? (x as DateValue).start : String(x));
const toDate = (x: unknown): Date | null => { const s = typeof x === 'string' ? x : x && typeof x === 'object' && 'start' in x ? (x as DateValue).start : null; if (!s) return null; const d = new Date(s); return Number.isNaN(d.getTime()) ? null : d; };
const isEmpty = (x: unknown) => x === null || x === undefined || x === '' || (Array.isArray(x) && x.length === 0);

/** Evaluates a formula for one record. `display` turns option ids into labels so text functions see what people see. */
export function evalFormula(src: string, fields: Field[], values: Record<string, unknown>): unknown {
  let n = cache.get(src);
  if (!n) { try { n = parse(src); } catch (e) { n = e as Error; } cache.set(src, n); }
  if (n instanceof Error) return '#ERROR';
  let steps = 0;
  const val = (f: Field) => {
    const v = values[f.id];
    if (f.type === 'select') return f.options?.find((o) => o.id === v)?.label ?? null;
    if (f.type === 'multi_select') return Array.isArray(v) ? v.map((id) => f.options?.find((o) => o.id === id)?.label ?? '').filter(Boolean) : [];
    if (f.type === 'checkbox') return v === true;
    return v ?? null;
  };
  const ev = (x: Node): unknown => {
    if (++steps > 5000) throw new Error('too complex');
    switch (x.k) {
      case 'lit': return x.v;
      case 'ref': { const f = fields.find((y) => y.name.toLowerCase() === x.name.toLowerCase()); return f && f.type !== 'formula' ? val(f) : null; }
      case 'un': { const a = ev(x.a); return x.op === '-' ? -toNum(a) : !a; }
      case 'bin': {
        if (x.op === '&&') return !!ev(x.a) && !!ev(x.b);
        if (x.op === '||') return !!ev(x.a) || !!ev(x.b);
        const a = ev(x.a), b = ev(x.b);
        switch (x.op) {
          case '+': return typeof a === 'string' || typeof b === 'string' ? toStr(a) + toStr(b) : toNum(a) + toNum(b);
          case '-': return toNum(a) - toNum(b);
          case '*': return toNum(a) * toNum(b);
          case '/': return toNum(b) === 0 ? null : toNum(a) / toNum(b);
          case '%': return toNum(b) === 0 ? null : toNum(a) % toNum(b);
          case '=': return toStr(a) === toStr(b);
          case '!=': return toStr(a) !== toStr(b);
          case '<': return toNum(a) < toNum(b);
          case '<=': return toNum(a) <= toNum(b);
          case '>': return toNum(a) > toNum(b);
          case '>=': return toNum(a) >= toNum(b);
        }
        return null;
      }
      case 'call': {
        const A = () => x.args.map(ev);
        switch (x.fn) {
          case 'if': return ev(x.args[0]) ? (x.args[1] ? ev(x.args[1]) : null) : (x.args[2] ? ev(x.args[2]) : null);
          case 'and': return A().every(Boolean);
          case 'or': return A().some(Boolean);
          case 'not': return !ev(x.args[0]);
          case 'round': { const [v, d = 0] = A().map(toNum); const m = 10 ** Math.max(0, Math.min(10, d)); return Math.round(v * m) / m; }
          case 'floor': return Math.floor(toNum(ev(x.args[0])));
          case 'ceil': return Math.ceil(toNum(ev(x.args[0])));
          case 'abs': return Math.abs(toNum(ev(x.args[0])));
          case 'min': return Math.min(...A().flat().map(toNum));
          case 'max': return Math.max(...A().flat().map(toNum));
          case 'sum': return A().flat().map(toNum).reduce((s, v) => s + v, 0);
          case 'concat': return A().map(toStr).join('');
          case 'lower': return toStr(ev(x.args[0])).toLowerCase();
          case 'upper': return toStr(ev(x.args[0])).toUpperCase();
          case 'length': { const v = ev(x.args[0]); return Array.isArray(v) ? v.length : toStr(v).length; }
          case 'contains': { const [h, nd] = A(); return Array.isArray(h) ? h.map(toStr).includes(toStr(nd)) : toStr(h).toLowerCase().includes(toStr(nd).toLowerCase()); }
          case 'empty': return isEmpty(ev(x.args[0]));
          case 'today': return new Date().toISOString().slice(0, 10);
          case 'now': return new Date().toISOString().slice(0, 16);
          case 'daysBetween': { const [a, b] = A().map(toDate); return a && b ? Math.round((b.getTime() - a.getTime()) / 86400000) : null; }
          case 'year': return toDate(ev(x.args[0]))?.getUTCFullYear() ?? null;
          case 'month': { const d = toDate(ev(x.args[0])); return d ? d.getUTCMonth() + 1 : null; }
          case 'dateAdd': { const d = toDate(ev(x.args[0])); const n2 = toNum(ev(x.args[1])); return d ? new Date(d.getTime() + n2 * 86400000).toISOString().slice(0, 10) : null; }
          case 'start': { const v = ev(x.args[0]); return v && typeof v === 'object' && 'start' in v ? (v as DateValue).start : null; }
          case 'end': { const v = ev(x.args[0]); return v && typeof v === 'object' && 'start' in v ? ((v as DateValue).end ?? (v as DateValue).start) : null; }
          case 'format': { const v = ev(x.args[0]); return typeof v === 'number' ? v.toLocaleString('en-GB', { maximumFractionDigits: 2 }) : toStr(v); }
        }
        return null;
      }
    }
  };
  try { const r = ev(n); return typeof r === 'number' && !Number.isFinite(r) ? null : r; } catch { return '#ERROR'; }
}

/* ------------------------------------------------------------------ display, filter, sort, group */
export type Lookups = { people: Record<string, string>; groups: Record<string, { code: string; color: string }>; files: Record<string, string>; records: Record<string, string> };

export function valueOf(f: Field, r: DbRecord, fields: Field[]): unknown {
  return f.type === 'formula' ? evalFormula(f.formula ?? '', fields, r.values) : r.values[f.id];
}

/** Text used for searching, filtering with "contains" and sorting. */
export function textOf(f: Field, v: unknown, lk: Lookups): string {
  if (v === null || v === undefined) return '';
  switch (f.type) {
    case 'select': return f.options?.find((o) => o.id === v)?.label ?? '';
    case 'multi_select': return (v as string[]).map((id) => f.options?.find((o) => o.id === id)?.label ?? '').join(', ');
    case 'member': return (v as string[]).map((id) => lk.people[id] ?? '').join(', ');
    case 'group': return (v as string[]).map((id) => lk.groups[id]?.code ?? '').join(', ');
    case 'file': return (v as string[]).map((id) => lk.files[id] ?? '').join(', ');
    case 'relation': return (v as string[]).map((id) => lk.records[id] ?? '').join(', ');
    case 'date': return (v as DateValue).start ?? '';
    case 'checkbox': return v ? 'Yes' : 'No';
    case 'number': return String(v);
    default: return typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
}

export function formatNumber(f: Field, v: unknown) {
  if (typeof v !== 'number') return v === null || v === undefined ? '' : String(v);
  if (f.numberFormat === 'percent') return `${(v * 100).toLocaleString('en-GB', { maximumFractionDigits: 1 })}%`;
  if (f.numberFormat === 'euro') return v.toLocaleString('en-GB', { style: 'currency', currency: 'EUR' });
  if (f.numberFormat === 'integer') return Math.round(v).toLocaleString('en-GB');
  if (f.numberFormat === 'raw') return String(Math.round(v));
  return v.toLocaleString('en-GB', { maximumFractionDigits: 4 });
}

export function opsFor(t: FieldType): { op: FilterOp; label: string; needsValue: boolean }[] {
  const base = [{ op: 'empty' as const, label: 'is empty', needsValue: false }, { op: 'not_empty' as const, label: 'is not empty', needsValue: false }];
  if (t === 'checkbox') return [{ op: 'checked', label: 'is ticked', needsValue: false }, { op: 'unchecked', label: 'is not ticked', needsValue: false }];
  if (t === 'number') return [{ op: 'is', label: '=', needsValue: true }, { op: 'is_not', label: '≠', needsValue: true }, { op: 'gt', label: '>', needsValue: true }, { op: 'gte', label: '≥', needsValue: true }, { op: 'lt', label: '<', needsValue: true }, { op: 'lte', label: '≤', needsValue: true }, ...base];
  if (t === 'date') return [{ op: 'is', label: 'is on', needsValue: true }, { op: 'before', label: 'is before', needsValue: true }, { op: 'after', label: 'is after', needsValue: true }, ...base];
  if (t === 'select') return [{ op: 'is', label: 'is', needsValue: true }, { op: 'is_not', label: 'is not', needsValue: true }, ...base];
  if (['multi_select', 'member', 'group', 'file', 'relation'].includes(t)) return [{ op: 'has', label: 'includes', needsValue: true }, { op: 'has_not', label: 'does not include', needsValue: true }, ...base];
  return [{ op: 'contains', label: 'contains', needsValue: true }, { op: 'not_contains', label: 'does not contain', needsValue: true }, { op: 'is', label: 'is', needsValue: true }, { op: 'is_not', label: 'is not', needsValue: true }, ...base];
}

export function matches(r: DbRecord, flt: Filter, fields: Field[], lk: Lookups, me?: string): boolean {
  const f = fields.find((x) => x.id === flt.fieldId); if (!f) return true;
  const v = valueOf(f, r, fields);
  const empty = isEmpty(v) || (f.type === 'checkbox' && !v);
  const want = flt.value === 'me' && me ? me : flt.value;
  switch (flt.op) {
    case 'empty': return empty;
    case 'not_empty': return !empty;
    case 'checked': return v === true;
    case 'unchecked': return v !== true;
    case 'has': return Array.isArray(v) && v.includes(String(want));
    case 'has_not': return !Array.isArray(v) || !v.includes(String(want));
  }
  if (f.type === 'number' || (f.type === 'formula' && typeof v === 'number')) {
    const a = Number(v), b = Number(want);
    if (v === null || v === undefined || !Number.isFinite(b)) return false;
    return flt.op === 'is' ? a === b : flt.op === 'is_not' ? a !== b : flt.op === 'gt' ? a > b : flt.op === 'gte' ? a >= b : flt.op === 'lt' ? a < b : flt.op === 'lte' ? a <= b : true;
  }
  if (f.type === 'date') {
    const s = (v as DateValue | null)?.start?.slice(0, 10); if (!s) return false;
    const w = want === 'today' ? new Date().toISOString().slice(0, 10) : String(want ?? '');
    return flt.op === 'is' ? s === w : flt.op === 'before' ? s < w : flt.op === 'after' ? s > w : true;
  }
  if (f.type === 'select') return flt.op === 'is' ? v === want : flt.op === 'is_not' ? v !== want : true;
  const t = textOf(f, v, lk).toLowerCase(), q = String(want ?? '').toLowerCase();
  return flt.op === 'contains' ? t.includes(q) : flt.op === 'not_contains' ? !t.includes(q) : flt.op === 'is' ? t === q : flt.op === 'is_not' ? t !== q : true;
}

export function applyView(records: DbRecord[], view: View, fields: Field[], lk: Lookups, opts: { search?: string; me?: string } = {}): DbRecord[] {
  let rs = records;
  if (view.filters?.length) rs = rs.filter((r) => (view.filterMode === 'or' ? view.filters.some((f) => matches(r, f, fields, lk, opts.me)) : view.filters.every((f) => matches(r, f, fields, lk, opts.me))));
  if (opts.search?.trim()) {
    const q = opts.search.toLowerCase();
    rs = rs.filter((r) => fields.some((f) => textOf(f, valueOf(f, r, fields), lk).toLowerCase().includes(q)));
  }
  const sorts = view.sorts ?? [];
  rs = [...rs].sort((a, b) => {
    for (const s of sorts) {
      const f = fields.find((x) => x.id === s.fieldId); if (!f) continue;
      const va = valueOf(f, a, fields), vb = valueOf(f, b, fields);
      let c = 0;
      if (isEmpty(va) && isEmpty(vb)) c = 0; else if (isEmpty(va)) c = 1; else if (isEmpty(vb)) c = -1;
      else if (f.type === 'number' || typeof va === 'number') c = Number(va) - Number(vb);
      else if (f.type === 'select') c = (f.options?.findIndex((o) => o.id === va) ?? 0) - (f.options?.findIndex((o) => o.id === vb) ?? 0);
      else if (f.type === 'checkbox') c = Number(!!va) - Number(!!vb);
      else c = textOf(f, va, lk).localeCompare(textOf(f, vb, lk), 'en', { numeric: true, sensitivity: 'base' });
      if (c !== 0 && !(isEmpty(va) || isEmpty(vb))) return s.dir === 'desc' ? -c : c;
      if (c !== 0) return c; // empty values always last
    }
    return a.position - b.position;
  });
  return rs;
}

/** Groups for board views and grouped tables. Select fields keep option order; others group by display text. */
export function groupRecords(rs: DbRecord[], f: Field | undefined, fields: Field[], lk: Lookups): { key: string; label: string; color: string | null; records: DbRecord[] }[] {
  if (!f) return [{ key: '_all', label: 'All', color: null, records: rs }];
  if (f.type === 'select') {
    const gs = [...(f.options ?? []).map((o) => ({ key: o.id, label: o.label, color: o.color, records: [] as DbRecord[] })), { key: '', label: `No ${f.name.toLowerCase()}`, color: null, records: [] as DbRecord[] }];
    for (const r of rs) (gs.find((g) => g.key === (r.values[f.id] ?? '')) ?? gs[gs.length - 1]).records.push(r);
    return gs;
  }
  if (f.type === 'checkbox') {
    return [{ key: 'true', label: f.name, color: '#5E8C4A', records: rs.filter((r) => r.values[f.id] === true) }, { key: 'false', label: `Not ${f.name.toLowerCase()}`, color: null, records: rs.filter((r) => r.values[f.id] !== true) }];
  }
  const map = new Map<string, DbRecord[]>();
  for (const r of rs) { const k = textOf(f, valueOf(f, r, fields), lk) || ''; map.set(k, [...(map.get(k) ?? []), r]); }
  return [...map.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b))).map(([k, recs]) => ({ key: k, label: k || `No ${f.name.toLowerCase()}`, color: null, records: recs }));
}

/* ------------------------------------------------------------------ conversion */
const REF_TYPES: FieldType[] = ['member', 'file', 'group', 'relation'];
/**
 * Converts a stored value when a field changes type. Text-like representations carry over; references only carry over
 * between fields of the same reference type. Select options are created on the new field as needed (mutates `to`).
 */
export function convertValue(from: Field, to: Field, v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (from.type === 'formula' || to.type === 'formula') return null;
  if (REF_TYPES.includes(to.type) || REF_TYPES.includes(from.type)) return from.type === to.type && (to.type !== 'relation' || (from.relationDb ?? null) === (to.relationDb ?? null)) ? v : null;
  const labels = (x: unknown) => (Array.isArray(x) ? x : [x]).map((id) => from.options?.find((o) => o.id === id)?.label).filter((l): l is string => !!l);
  const asText = from.type === 'select' || from.type === 'multi_select' ? labels(v).join(', ')
    : from.type === 'date' ? (v as DateValue).start ?? '' : from.type === 'checkbox' ? (v ? 'Yes' : '') : String(v);
  if (!asText) return null;
  const option = (label: string) => {
    to.options ??= [];
    const hit = to.options.find((o) => o.label.toLowerCase() === label.trim().toLowerCase());
    if (hit) return hit.id;
    if (to.options.length >= 100) return null;
    const o = { id: rid(), label: label.trim().slice(0, 100), color: OPTION_COLORS[to.options.length % OPTION_COLORS.length] };
    to.options.push(o); return o.id;
  };
  try {
    switch (to.type) {
      case 'select': return option(asText.split(',')[0]);
      case 'multi_select': {
        const parts = from.type === 'multi_select' ? labels(v) : asText.split(',').map((x) => x.trim()).filter(Boolean);
        const ids = parts.map(option).filter((x): x is string => !!x); return ids.length ? [...new Set(ids)] : null;
      }
      case 'checkbox': return /^(yes|true|1|x|✓|done|ticked)$/i.test(asText.trim());
      case 'date': return from.type === 'date' ? cleanValue(to, v) : cleanValue(to, asText.trim().slice(0, 10));
      default: return cleanValue(to, asText);
    }
  } catch { return null; }
}

/* ------------------------------------------------------------------ templates */
const opt = (label: string, i: number): SelectOption => ({ id: label.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30) || rid(), label, color: OPTION_COLORS[i % OPTION_COLORS.length] });
export const DATABASE_TEMPLATES: Record<string, { label: string; description: string; icon: string; build: () => { fields: Field[]; views: View[] } }> = {
  blank: {
    label: 'Blank database', description: 'A title and a notes field to start from.', icon: '🗃️',
    build: () => ({ fields: [{ id: TITLE_FIELD, name: 'Name', type: 'text' }, { id: 'notes', name: 'Notes', type: 'rich_text' }], views: [{ id: 'all', name: 'All records', type: 'table', filters: [], sorts: [] }] }),
  },
  literature: {
    label: 'Literature tracker', description: 'Papers with DOI, screening status, year and reviewer.', icon: '📚',
    build: () => {
      const status = ['To screen', 'Included', 'Excluded', 'Needs discussion'].map(opt);
      const fields: Field[] = [
        { id: TITLE_FIELD, name: 'Title', type: 'text' }, { id: 'doi', name: 'DOI / link', type: 'url' }, { id: 'year', name: 'Year', type: 'number', numberFormat: 'raw' },
        { id: 'status', name: 'Screening', type: 'select', options: status }, { id: 'sectors', name: 'Sectors', type: 'multi_select', options: ['Human', 'Animal', 'Environment', 'Food'].map(opt) },
        { id: 'reviewer', name: 'Reviewer', type: 'member' }, { id: 'wg', name: 'Working Group', type: 'group' }, { id: 'notes', name: 'Notes', type: 'rich_text' },
        { id: 'age', name: 'Years since publication', type: 'formula', formula: 'if(empty({Year}), "", year(today()) - {Year})' },
      ];
      return { fields, views: [
        { id: 'all', name: 'All papers', type: 'table', filters: [], sorts: [{ fieldId: 'year', dir: 'desc' }] },
        { id: 'board', name: 'Screening board', type: 'kanban', filters: [], sorts: [], groupBy: 'status' },
        { id: 'mine', name: 'Assigned to me', type: 'list', filters: [{ fieldId: 'reviewer', op: 'has', value: 'me' }], sorts: [] },
      ] };
    },
  },
  stakeholders: {
    label: 'Stakeholder register', description: 'Organisations, sector, influence and contact person.', icon: '🤝',
    build: () => ({
      fields: [
        { id: TITLE_FIELD, name: 'Organisation', type: 'text' }, { id: 'sector', name: 'Sector', type: 'select', options: ['Public health', 'Veterinary', 'Environment', 'Agriculture', 'Policy', 'Civil society'].map(opt) },
        { id: 'country', name: 'Country', type: 'text' }, { id: 'influence', name: 'Influence (1–5)', type: 'number', numberFormat: 'integer' }, { id: 'interest', name: 'Interest (1–5)', type: 'number', numberFormat: 'integer' },
        { id: 'priority', name: 'Priority score', type: 'formula', formula: '{Influence (1–5)} * {Interest (1–5)}' },
        { id: 'contact', name: 'Our contact', type: 'member' }, { id: 'web', name: 'Website', type: 'url' }, { id: 'engaged', name: 'Engaged', type: 'checkbox' },
      ],
      views: [{ id: 'all', name: 'All stakeholders', type: 'table', filters: [], sorts: [{ fieldId: 'priority', dir: 'desc' }] }, { id: 'sector', name: 'By sector', type: 'kanban', filters: [], sorts: [], groupBy: 'sector' }, { id: 'cards', name: 'Cards', type: 'gallery', filters: [], sorts: [] }],
    }),
  },
  events: {
    label: 'Events & training', description: 'Workshops, training schools and conferences with dates.', icon: '📅',
    build: () => ({
      fields: [
        { id: TITLE_FIELD, name: 'Event', type: 'text' }, { id: 'when', name: 'Dates', type: 'date', withEnd: true }, { id: 'type', name: 'Type', type: 'select', options: ['Workshop', 'Training school', 'Conference', 'Webinar', 'STSM'].map(opt) },
        { id: 'place', name: 'Place', type: 'text' }, { id: 'groups', name: 'Groups involved', type: 'group' }, { id: 'organisers', name: 'Organisers', type: 'member' },
        { id: 'days', name: 'Duration (days)', type: 'formula', formula: 'if(empty({Dates}), "", daysBetween(start({Dates}), end({Dates})) + 1)' }, { id: 'link', name: 'Link', type: 'url' },
      ],
      views: [{ id: 'cal', name: 'Calendar', type: 'calendar', filters: [], sorts: [], dateField: 'when' }, { id: 'tl', name: 'Timeline', type: 'timeline', filters: [], sorts: [], dateField: 'when' }, { id: 'all', name: 'All events', type: 'table', filters: [], sorts: [{ fieldId: 'when', dir: 'asc' }] }],
    }),
  },
  datasets: {
    label: 'Data sources', description: 'Datasets with owner, access conditions and related files.', icon: '🧪',
    build: () => ({
      fields: [
        { id: TITLE_FIELD, name: 'Dataset', type: 'text' }, { id: 'access', name: 'Access', type: 'select', options: ['Open', 'On request', 'Restricted', 'Confidential'].map(opt) },
        { id: 'owner', name: 'Data owner', type: 'text' }, { id: 'steward', name: 'Steward in the Action', type: 'member' }, { id: 'files', name: 'Files', type: 'file' },
        { id: 'doi', name: 'DOI / URL', type: 'url' }, { id: 'personal', name: 'Contains personal data', type: 'checkbox' }, { id: 'notes', name: 'Notes', type: 'rich_text' },
      ],
      views: [{ id: 'all', name: 'All datasets', type: 'table', filters: [], sorts: [] }, { id: 'access', name: 'By access', type: 'kanban', filters: [], sorts: [], groupBy: 'access' }],
    }),
  },
};
