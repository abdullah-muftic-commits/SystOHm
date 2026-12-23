import { describe, expect, it } from 'vitest';
import { inQuietHours } from '@/lib/worker-tasks';
import { zenodoMetadata, depositSchema } from '@/lib/zenodo';
import { toCsv } from '@/lib/workspace-export';
import { classificationCeiling, aiStatus } from '@/lib/assistant';
import { checkFormula, evalFormula, cleanValue, convertValue, type Field } from '@/lib/database-model';
import { motifOf, patternColors } from '@/lib/pattern';

describe('quiet hours', () => {
  const q = { enabled: true, start: '20:00', end: '08:00' };
  it('spans midnight in the person’s own time zone', () => {
    expect(inQuietHours(q, 'Europe/Brussels', new Date('2026-12-14T21:30:00Z'))).toBe(true); // 22:30 Brussels
    expect(inQuietHours(q, 'Europe/Brussels', new Date('2026-12-14T06:30:00Z'))).toBe(true); // 07:30 Brussels
    expect(inQuietHours(q, 'Europe/Brussels', new Date('2026-12-14T11:00:00Z'))).toBe(false);
    expect(inQuietHours(q, 'Asia/Tokyo', new Date('2026-12-14T11:00:00Z'))).toBe(true); // 20:00 Tokyo
  });
  it('is off when disabled', () => expect(inQuietHours({ ...q, enabled: false }, 'Europe/Brussels', new Date('2026-12-14T23:00:00Z'))).toBe(false));
});

describe('CSV export', () => {
  it('neutralises spreadsheet formulas and quotes separators', () => {
    const csv = toCsv([{ a: '=HYPERLINK("x")', b: 'one, two', c: '+1', d: 'plain' }]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('"one, two"');
    expect(csv).toContain("'+1");
    expect(csv.startsWith('﻿')).toBe(true);
  });
});

describe('Zenodo deposit metadata', () => {
  const meta = { title: 'Report', description: 'First paragraph about the work.\n\nSecond <b>para</b>.', uploadType: 'publication:report', licence: 'cc-by-4.0',
    publicationDate: '2026-12-14', keywords: ['One Health'], notes: '', creators: [{ name: 'Doe, Jane', affiliation: 'Univ', orcid: '0000-0002-1825-0097' }] };
  it('produces Zenodo’s API format with escaped HTML and open access', () => {
    const z = zenodoMetadata(depositSchema.parse(meta));
    expect(z).toMatchObject({ upload_type: 'publication', publication_type: 'report', access_right: 'open', license: 'cc-by-4.0' });
    expect(z.description).toBe('<p>First paragraph about the work.</p><p>Second &lt;b&gt;para&lt;/b&gt;.</p>');
    expect(z.creators[0]).toEqual({ name: 'Doe, Jane', affiliation: 'Univ', orcid: '0000-0002-1825-0097' });
  });
  it('requires authors as “Family, Given” and valid ORCID iDs', () => {
    expect(() => depositSchema.parse({ ...meta, creators: [] })).toThrow();
    expect(() => depositSchema.parse({ ...meta, creators: [{ name: 'Jane Doe' }] })).toThrow();
    expect(() => depositSchema.parse({ ...meta, creators: [{ name: 'Doe, Jane', orcid: '1234' }] })).toThrow();
  });
});

describe('assistant data-protection rules', () => {
  const base = { enabled: true, endpoint: '', model: '', dataProtectionConfirmed: true };
  it('never lets an external provider receive restricted material', () => {
    expect(classificationCeiling({ ...base, provider: 'anthropic', maxClassification: 'restricted' })).toBe(2);
    expect(classificationCeiling({ ...base, provider: 'anthropic' })).toBe(1); // default: up to internal
    expect(classificationCeiling({ ...base, provider: 'self_hosted', maxClassification: 'restricted' })).toBe(3);
  });
  it('blocks external use without the data-protection confirmation or the permission', () => {
    expect(aiStatus({ ...base, provider: 'anthropic', dataProtectionConfirmed: false }, true).ok).toBe(false);
    expect(aiStatus({ ...base, provider: 'anthropic' }, false).ok).toBe(false);
    expect(aiStatus({ ...base, provider: 'anthropic' }, true).ok).toBe(true);
    expect(aiStatus({ ...base, enabled: false, provider: 'anthropic' }, true).ok).toBe(false);
  });
});

describe('database model', () => {
  const fields: Field[] = [
    { id: 'title', name: 'Title', type: 'text' } as Field,
    { id: 'y', name: 'Year', type: 'number' } as Field,
    { id: 's', name: 'Status', type: 'select', options: [{ id: 'o1', label: 'Included', color: '#000' }] } as Field,
  ];
  it('validates and evaluates formulas', () => {
    expect(checkFormula('{Year} + 1', fields)).toBeNull();
    expect(checkFormula('{Nope} + 1', fields)).toMatch(/Nope/);
    expect(evalFormula('{Year} + 1', fields, { y: 2020 })).toBe(2021);
  });
  it('cleans values by type and converts between types', () => {
    expect(cleanValue(fields[1], '12.5')).toBe(12.5);
    const asText = { id: 's', name: 'Status', type: 'text' } as Field;
    expect(convertValue(fields[2], asText, 'o1')).toBe('Included');
  });
});

describe('group patterns', () => {
  const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  it('gives each Working Group and committee its own motif', () => {
    const codes = ['WG1', 'WG2', 'WG3', 'WG4', 'WG5', 'MC', 'YRI'];
    expect(new Set(codes.map(motifOf)).size).toBe(codes.length);
    expect(motifOf('WG1 · Lead')).toBe(motifOf('WG1'));
  });
  it('keeps white text readable on any colour an administrator picks', () => {
    for (const c of ['#D9482B', '#E5A220', '#148294', '#FFFFFF', '#FFFF00', '#000000']) expect(1.05 / (lum(patternColors(c).shade) + 0.05)).toBeGreaterThanOrEqual(7);
  });
});
