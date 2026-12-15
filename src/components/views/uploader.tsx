'use client';
import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Upload, CheckCircle2, CircleAlert, X, CloudUpload, Copy } from 'lucide-react';
import { Dialog } from '@/components/ui-client';
import { btn } from '@/components/ui';
import { cn, formatBytes } from '@/lib/utils';

type Item = { id: string; file: File; progress: number; state: 'hashing' | 'waiting' | 'uploading' | 'done' | 'error' | 'skipped'; error?: string; resourceId?: string };
type Target = { groupId?: string | null; folderId?: string | null; visibility?: string; replaceId?: string };
type Dup = { sha256: string; id: string; title: string; groupCode: string | null };

const Ctx = createContext<(files: File[]) => void>(() => {});
export const useUpload = () => useContext(Ctx);

async function sha256(f: File) {
  const buf = await f.arrayBuffer();
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function send(item: Item, target: Target, onProgress: (p: number) => void): Promise<{ id?: string; error?: string }> {
  return new Promise((resolve) => {
    const fd = new FormData();
    fd.append('files', item.file);
    if (target.groupId) fd.append('group_id', target.groupId);
    if (target.folderId) fd.append('folder_id', target.folderId);
    if (target.visibility) fd.append('visibility', target.visibility);
    if (target.replaceId) fd.append('replace_id', target.replaceId);
    const x = new XMLHttpRequest();
    x.open('POST', '/api/files/upload');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    x.onload = () => {
      try { const r = JSON.parse(x.responseText).results?.[0]; resolve(r?.id ? { id: r.id } : { error: r?.error ?? JSON.parse(x.responseText).error ?? 'Upload failed' }); }
      catch { resolve({ error: 'Upload failed' }); }
    };
    x.onerror = () => resolve({ error: 'Network error — check your connection and try again.' });
    x.send(fd);
  });
}

/** Drag-and-drop + bulk upload with progress, duplicate detection (SHA-256) and per-file results. */
export function UploadZone({ target, children, className, disabled }: { target: Target; children: React.ReactNode; className?: string; disabled?: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState(0);
  const [dups, setDups] = useState<{ dups: Dup[]; pending: Item[] } | null>(null);
  const router = useRouter();
  const patch = (id: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const runUploads = useCallback(async (list: Item[]) => {
    for (const it of list) {
      patch(it.id, { state: 'uploading', progress: 0 });
      const r = await send(it, target, (p) => patch(it.id, { progress: p }));
      patch(it.id, r.id ? { state: 'done', progress: 100, resourceId: r.id } : { state: 'error', error: r.error });
    }
    router.refresh();
  }, [target, router]);

  const add = useCallback(async (files: File[]) => {
    if (disabled || !files.length) return;
    const list: Item[] = files.map((f) => ({ id: crypto.randomUUID(), file: f, progress: 0, state: 'hashing' }));
    setItems((xs) => [...xs.filter((x) => x.state !== 'done' && x.state !== 'skipped'), ...list]);
    const hashes = await Promise.all(list.map((it) => (it.file.size <= 200 * 1024 * 1024 ? sha256(it.file).catch(() => null) : Promise.resolve(null))));
    list.forEach((it) => patch(it.id, { state: 'waiting' }));
    const known = hashes.filter(Boolean) as string[];
    let found: Dup[] = [];
    if (known.length && !target.replaceId) {
      const r = await fetch('/api/files/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hashes: known }) });
      found = r.ok ? (await r.json()).duplicates : [];
    }
    if (found.length) {
      const shaOf = new Map(list.map((it, i) => [it.id, hashes[i]]));
      setDups({ dups: found, pending: list.map((it) => ({ ...it, error: found.some((d) => d.sha256 === shaOf.get(it.id)) ? 'dup' : undefined })) });
      return;
    }
    runUploads(list);
  }, [disabled, target.replaceId, runUploads]);

  const done = items.filter((x) => x.state === 'done').length;
  return (
    <Ctx.Provider value={add}>
      <div className={cn('relative', className)}
        onDragEnter={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag((d) => d + 1); } }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
        onDragLeave={() => setDrag((d) => Math.max(0, d - 1))}
        onDrop={(e) => { e.preventDefault(); setDrag(0); add([...e.dataTransfer.files]); }}>
        {children}
        {drag > 0 && !disabled && (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-accent-soft/70 backdrop-blur-[2px] animate-fade-in">
            <div className="flex flex-col items-center gap-2 text-accent animate-pop"><CloudUpload className="h-10 w-10 animate-bounce" /><span className="font-display text-lg font-semibold">Drop to upload</span></div>
          </div>
        )}
      </div>
      {items.length > 0 && (
        <div className="fixed bottom-20 right-4 z-50 w-[22rem] overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl animate-slide-in-right lg:bottom-4" role="status" aria-live="polite">
          <div className="flex items-center justify-between border-b border-line bg-surface-2/60 px-4 py-2.5">
            <span className="text-sm font-medium text-ink">{done === items.length ? `Uploaded ${done} file${done === 1 ? '' : 's'}` : `Uploading ${done + 1} of ${items.length}`}</span>
            <button className={btn('ghost', 'icon-sm')} onClick={() => setItems([])} aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
          <ul className="max-h-72 divide-y divide-line overflow-y-auto">
            {items.map((it) => (
              <li key={it.id} className="px-4 py-2.5">
                <div className="flex items-center gap-2 text-sm">
                  {it.state === 'done' ? <CheckCircle2 className="h-4 w-4 shrink-0 text-success animate-pop" /> : it.state === 'error' ? <CircleAlert className="h-4 w-4 shrink-0 text-danger" /> : <Upload className="h-4 w-4 shrink-0 text-muted" />}
                  {it.resourceId ? <a href={`/files/${it.resourceId}`} className="truncate text-ink hover:underline">{it.file.name}</a> : <span className="truncate text-ink">{it.file.name}</span>}
                  <span className="ml-auto shrink-0 text-xs text-muted">{it.state === 'hashing' ? 'Checking…' : it.state === 'skipped' ? 'Skipped' : formatBytes(it.file.size)}</span>
                </div>
                {(it.state === 'uploading' || it.state === 'waiting') && <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${it.progress}%` }} /></div>}
                {it.error && it.state === 'error' && <p className="mt-1 text-xs text-danger">{it.error}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Dialog open={!!dups} onOpenChange={(o) => !o && setDups(null)} title="Possible duplicates" description="These files already exist in places you can access. Uploading again creates a second copy — consider linking or sharing the existing file instead.">
        <ul className="space-y-1.5 text-sm">
          {dups?.dups.map((d) => <li key={d.id + d.sha256} className="flex items-center gap-2"><Copy className="h-4 w-4 text-ochre" /><a className="text-primary underline" href={`/files/${d.id}`} target="_blank" rel="noreferrer">{d.title}</a>{d.groupCode && <span className="text-xs text-muted">({d.groupCode})</span>}</li>)}
        </ul>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button className={btn('ghost')} onClick={() => { if (dups) { setItems((xs) => xs.map((x) => (dups.pending.some((p) => p.id === x.id) ? { ...x, state: 'skipped' } : x))); } setDups(null); }}>Cancel all</button>
          <button className={btn('secondary')} onClick={() => { if (!dups) return; const keep = dups.pending.filter((p) => p.error !== 'dup'); setItems((xs) => xs.map((x) => (dups.pending.some((p) => p.id === x.id && p.error === 'dup') ? { ...x, state: 'skipped' } : x))); setDups(null); runUploads(keep.map((k) => ({ ...k, error: undefined }))); }}>Skip duplicates</button>
          <button className={btn('primary')} onClick={() => { if (!dups) return; const all = dups.pending.map((k) => ({ ...k, error: undefined })); setDups(null); runUploads(all); }}>Upload anyway</button>
        </div>
      </Dialog>
    </Ctx.Provider>
  );
}

export function UploadButton({ label = 'Upload', variant = 'primary', multiple = true }: { label?: string; variant?: 'primary' | 'secondary'; multiple?: boolean }) {
  const add = useUpload();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={btn(variant, 'sm')} onClick={() => ref.current?.click()}><Upload className="h-4 w-4" />{label}</button>
      <input ref={ref} type="file" multiple={multiple} hidden onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ''; }} />
    </>
  );
}
