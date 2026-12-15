import { notFound, redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource } from '@/lib/resources';
import { resourceHref } from '@/lib/utils';

/** Stable link resolver: /r/<id> always leads to the item, wherever it lives, if the reader may see it. */
export default async function Resolve({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const r = await asUser(u.id, (tx) => getResource(tx, id));
  if (!r) notFound();
  redirect(resourceHref(r.kind, r.id));
}
