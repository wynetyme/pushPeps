import { z } from 'zod';
export function wholeNumber(value: string, allowZero = false): number {
  if (!/^\d+$/.test(value.trim())) throw new Error('Enter a whole number of bottles.');
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < (allowZero ? 0 : 1) || result > 1_000_000)
    throw new Error(`Enter ${allowZero ? '0' : '1'} to 1,000,000 bottles.`);
  return result;
}
export const inviteSchema = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(1).max(100),
  role: z.enum(['admin', 'labeler']),
  requestId: z.uuid(),
});
export const subscriptionSchema = z.object({
  endpoint: z.url().max(2048),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}={0,2}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{20,30}={0,2}$/),
  }),
});
// Do not turn the server's push sender into an arbitrary URL fetcher.
export function allowedPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      (u.hostname === 'fcm.googleapis.com' ||
        u.hostname === 'web.push.apple.com' ||
        u.hostname === 'updates.push.services.mozilla.com' ||
        u.hostname.endsWith('.push.services.mozilla.com'))
    );
  } catch {
    return false;
  }
}
export function periodBounds(start: string, end: string): { start: string; end: string } {
  const a = new Date(`${start}T00:00:00`);
  const b = new Date(`${end}T00:00:00`);
  b.setDate(b.getDate() + 1);
  if (!Number.isFinite(+a) || !Number.isFinite(+b) || b <= a)
    throw new Error('Choose a valid date range.');
  return { start: a.toISOString(), end: b.toISOString() };
}
export function localDate(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
