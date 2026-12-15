import { redirect } from 'next/navigation';

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  redirect(`/hub?new=1${sp.to ? `&to=${encodeURIComponent(sp.to)}` : ''}`);
}
