import Link from 'next/link';
export const metadata = { title: 'Awaiting approval' };
export default function Pending() {
  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">Thank you — almost there</h1>
      <p className="mt-3 text-sm text-ink-2 leading-relaxed">Your account has been created and is waiting for approval by the platform administrators. You will receive an email as soon as it is approved. This usually takes one or two working days.</p>
      <Link href="/login" className="mt-6 inline-block text-sm text-primary underline">Back to sign in</Link>
    </div>
  );
}
