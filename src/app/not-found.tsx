import Link from 'next/link';
export default function NotFound() {
  return (
    <main id="main" className="paper flex min-h-dvh items-center justify-center p-6">
      <div className="max-w-md text-center animate-rise">
        <p className="font-display text-6xl font-semibold text-accent">404</p>
        <h1 className="mt-3 font-display text-2xl font-semibold">Nothing here — or not for you</h1>
        <p className="mt-2 text-sm text-muted">The page does not exist, or you do not have access to it. If you think you should, ask the owner or a Working Group leader to share it with you.</p>
        <Link href="/" className="mt-6 inline-block rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-fg">Back to my homepage</Link>
      </div>
    </main>
  );
}
