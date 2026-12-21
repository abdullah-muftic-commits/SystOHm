'use client';
import { btn } from '@/components/ui';

export function PrintButton() {
  return <button type="button" onClick={() => window.print()} className={btn('secondary')}>Print or PDF</button>;
}
