'use client';
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en"><body style={{ fontFamily: 'system-ui', padding: 40, background: '#F7F8F5', color: '#18201B' }}>
      <h1>Something went wrong</h1>
      <p>The error has been logged. Please try again.</p>
      <button onClick={reset} style={{ padding: '8px 14px', borderRadius: 2, background: '#163020', color: '#fff', border: 0 }}>Try again</button>
    </body></html>
  );
}
