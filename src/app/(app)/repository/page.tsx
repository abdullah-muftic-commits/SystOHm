import { requireMember } from '@/lib/auth';
import { RepositoryView } from '@/components/views/repository-view';

export const metadata = { title: 'Repository' };

export default async function RepositoryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireMember();
  return (
    <div className="mx-auto max-w-7xl">
      <RepositoryView u={u} base="/repository" sp={await searchParams} summary />
    </div>
  );
}
