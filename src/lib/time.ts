import { formatInTimeZone } from 'date-fns-tz';
import { formatDistanceToNowStrict } from 'date-fns';

/** All timestamps are stored in UTC; these helpers render them in the viewer's time zone. */
export function fmtDateTime(d: Date | string | null | undefined, tz = 'UTC', pattern = "d MMM yyyy, HH:mm") {
  if (!d) return '—';
  try { return formatInTimeZone(new Date(d), tz, pattern); } catch { return new Date(d).toISOString(); }
}
export function fmtDate(d: Date | string | null | undefined, tz = 'UTC') {
  return fmtDateTime(d, tz, 'd MMM yyyy');
}
export function fmtTime(d: Date | string | null | undefined, tz = 'UTC') {
  return fmtDateTime(d, tz, 'HH:mm');
}
export function ago(d: Date | string | null | undefined) {
  if (!d) return '—';
  const date = new Date(d);
  const s = (Date.now() - date.getTime()) / 1000;
  if (s < 45 && s > -45) return 'just now';
  return formatDistanceToNowStrict(date, { addSuffix: true });
}
/** Date-only values (e.g. due dates) are calendar dates without a time zone. */
export function fmtDay(d: string | Date | null | undefined) {
  if (!d) return '—';
  const s = typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10);
  const [y, m, day] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
export function toDateInput(d: string | Date | null | undefined) {
  if (!d) return '';
  return typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10);
}
export function daysUntil(d: string | Date | null | undefined) {
  if (!d) return null;
  const s = typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10);
  const target = Date.parse(s + 'T00:00:00Z');
  const today = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  return Math.round((target - today) / 86400000);
}
export const COMMON_TIMEZONES = [
  'UTC', 'Europe/Lisbon', 'Europe/London', 'Europe/Dublin', 'Europe/Paris', 'Europe/Brussels', 'Europe/Amsterdam', 'Europe/Berlin',
  'Europe/Madrid', 'Europe/Rome', 'Europe/Vienna', 'Europe/Zurich', 'Europe/Prague', 'Europe/Warsaw', 'Europe/Budapest',
  'Europe/Sarajevo', 'Europe/Belgrade', 'Europe/Zagreb', 'Europe/Ljubljana', 'Europe/Skopje', 'Europe/Tirane', 'Europe/Podgorica',
  'Europe/Sofia', 'Europe/Bucharest', 'Europe/Athens', 'Europe/Istanbul', 'Europe/Helsinki', 'Europe/Tallinn', 'Europe/Riga',
  'Europe/Vilnius', 'Europe/Stockholm', 'Europe/Oslo', 'Europe/Copenhagen', 'Europe/Kyiv', 'Europe/Chisinau', 'Asia/Tbilisi',
  'Asia/Yerevan', 'Asia/Jerusalem', 'Africa/Cairo', 'Africa/Nairobi', 'Africa/Johannesburg', 'Africa/Lagos', 'America/New_York',
  'America/Chicago', 'America/Los_Angeles', 'America/Toronto', 'America/Sao_Paulo', 'Asia/Kolkata', 'Asia/Singapore',
  'Asia/Tokyo', 'Australia/Sydney',
];
