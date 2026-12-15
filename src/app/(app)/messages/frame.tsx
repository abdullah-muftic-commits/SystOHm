'use client';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

/** Two-pane chat frame; on small screens the list and the conversation are shown one at a time. */
export function MessagesFrame({ sidebar, children }: { sidebar: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname();
  const inChannel = path !== '/messages';
  return (
    <div className="-mx-4 -mb-24 -mt-6 flex h-[calc(100dvh-3.5rem-4rem)] overflow-hidden border-line bg-surface/40 sm:-mx-2 sm:mb-0 sm:mt-0 sm:h-[calc(100dvh-3.5rem-3rem)] sm:rounded-2xl sm:border sm:shadow-sm lg:-mt-2 lg:h-[calc(100dvh-3.5rem-3.5rem)]">
      <div className={cn('w-full shrink-0 border-r border-line bg-surface/70 sm:w-64 lg:w-72', inChannel ? 'hidden sm:block' : 'block')}>{sidebar}</div>
      <div className={cn('min-w-0 flex-1', inChannel ? 'flex' : 'hidden sm:flex')}>{children}</div>
    </div>
  );
}
