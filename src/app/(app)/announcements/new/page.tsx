import { redirect } from 'next/navigation';

export default async function NewAnnouncementsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const p = new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === 'string')) as Record<string, string>, new: '1' });
  redirect(`/announcements?${p.toString()}`);
}
