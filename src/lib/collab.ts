import 'server-only';
import { signToken } from './crypto';
import type { CurrentUser } from './auth';

/** Short-lived token for the collaboration server. It proves identity only; permissions are re-checked there. */
export function collabToken(u: CurrentUser, documentName: string) {
  return signToken({ u: u.id, s: u.sessionId, d: documentName }, 60 * 60 * 8);
}
export const realtimeUrl = () => process.env.NEXT_PUBLIC_REALTIME_URL || process.env.REALTIME_URL || 'ws://localhost:1234';
