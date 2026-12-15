import 'server-only';
import { unstable_rethrow } from 'next/navigation';
import { ZodError } from 'zod';
import { PermissionDenied } from './auth';

export type ActionResult<T = unknown> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

export class UserError extends Error {}

/** Runs a server action body and converts failures into plain-English messages. */
export async function run<T>(fn: () => Promise<T>, message?: string): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data, message };
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof PermissionDenied) return { ok: false, error: e.message };
    if (e instanceof UserError) return { ok: false, error: e.message };
    if (e instanceof ZodError) return { ok: false, error: e.issues.map((i) => `${i.path.join('.') || 'Value'}: ${i.message}`).join('; ') };
    const code = (e as { code?: string }).code;
    if (code === '42501') return { ok: false, error: 'You do not have permission to do this.' };
    if (code === '23505') return { ok: false, error: 'This already exists.' };
    if (code === '23503') return { ok: false, error: 'A related item no longer exists.' };
    if (code === '23514' || code === '22P02' || code === '22007') return { ok: false, error: 'Some of the values are not valid.' };
    console.error('[action error]', e);
    return { ok: false, error: 'Something went wrong. Please try again.' };
  }
}

export function str(fd: FormData, k: string): string {
  const v = fd.get(k);
  return typeof v === 'string' ? v.trim() : '';
}
export function optStr(fd: FormData, k: string): string | null {
  const v = str(fd, k);
  return v === '' ? null : v;
}
export function list(fd: FormData, k: string): string[] {
  return fd.getAll(k).filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim());
}
export function csv(fd: FormData, k: string): string[] {
  return str(fd, k).split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
}
