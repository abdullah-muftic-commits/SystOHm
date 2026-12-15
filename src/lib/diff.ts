/** Small, dependency-free diff for version comparison: paragraphs first, then words inside changed paragraphs. */
export type DiffPart = { type: 'same' | 'add' | 'del'; text: string };

function lcs<T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): [number, number][] {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = eq(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: [number, number][] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (eq(a[i], b[j])) { out.push([i, j]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
  }
  return out;
}

function diffSeq(a: string[], b: string[]): { type: 'same' | 'add' | 'del'; items: string[] }[] {
  const pairs = lcs(a, b, (x, y) => x === y);
  const out: { type: 'same' | 'add' | 'del'; items: string[] }[] = [];
  const push = (type: 'same' | 'add' | 'del', item: string) => {
    const last = out[out.length - 1];
    if (last && last.type === type) last.items.push(item); else out.push({ type, items: [item] });
  };
  let i = 0, j = 0;
  for (const [pi, pj] of [...pairs, [a.length, b.length] as [number, number]]) {
    while (i < pi) push('del', a[i++]);
    while (j < pj) push('add', b[j++]);
    if (pi < a.length && pj < b.length) { push('same', a[pi]); i = pi + 1; j = pj + 1; }
  }
  return out;
}

/** Returns one array of parts per output paragraph. */
export function diffText(oldText: string, newText: string): DiffPart[][] {
  const A = oldText.split(/\n+/).filter(Boolean), B = newText.split(/\n+/).filter(Boolean);
  if (A.length * B.length > 4_000_000) return [[{ type: 'del', text: '(Documents too large to compare paragraph by paragraph.)' }]];
  const blocks = diffSeq(A, B);
  const paras: DiffPart[][] = [];
  for (let k = 0; k < blocks.length; k++) {
    const blk = blocks[k];
    if (blk.type === 'same') { for (const p of blk.items) paras.push([{ type: 'same', text: p }]); continue; }
    const next = blocks[k + 1];
    if (blk.type === 'del' && next?.type === 'add') {
      // Changed paragraphs: pair them up and show word-level changes.
      const n = Math.max(blk.items.length, next.items.length);
      for (let x = 0; x < n; x++) {
        const o = blk.items[x] ?? '', nw = next.items[x] ?? '';
        const ow = o.split(/(\s+)/), nwW = nw.split(/(\s+)/);
        if (ow.length * nwW.length > 1_000_000) { paras.push([{ type: 'del', text: o }, { type: 'add', text: nw }]); continue; }
        paras.push(diffSeq(ow, nwW).map((d) => ({ type: d.type, text: d.items.join('') })));
      }
      k++;
      continue;
    }
    for (const p of blk.items) paras.push([{ type: blk.type, text: p }]);
  }
  return paras;
}
