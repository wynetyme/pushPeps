import { timingSafeEqual } from 'node:crypto';
import * as webpush from 'web-push';
import { NextResponse } from 'next/server';
import { serviceClient } from '@/lib/server';
import { allowedPushEndpoint } from '@/lib/validation';
export const runtime = 'nodejs';
export const maxDuration = 60;
export async function POST(request: Request) {
  const expected = process.env.PUSH_DISPATCH_SECRET;
  const supplied = request.headers.get('authorization')?.replace(/^Bearer /, '') || '';
  if (
    !expected ||
    Buffer.byteLength(expected) !== Buffer.byteLength(supplied) ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))
  )
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (
    !process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    !process.env.VAPID_PRIVATE_KEY ||
    !process.env.VAPID_SUBJECT
  )
    return NextResponse.json({ error: 'Push is not configured' }, { status: 503 });
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT,
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  );
  const db = serviceClient();
  const { data: jobs, error } = await db.rpc('claim_push', { p_limit: 30 });
  if (error) return NextResponse.json({ error: 'Unable to claim deliveries' }, { status: 500 });
  const outcomes = await Promise.all(
    (jobs || []).map(
      async (job: {
        delivery_id: string;
        lease: string;
        subscription_id: string;
        endpoint: string;
        p256dh: string;
        auth: string;
        notification_id: string;
        attempts: number;
      }) => {
        try {
          if (!allowedPushEndpoint(job.endpoint))
            throw Object.assign(new Error('Unsupported endpoint'), { statusCode: 410 });
          await webpush.sendNotification(
            { endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.auth } },
            JSON.stringify({
              title: 'PepUp · Team update',
              body: 'There’s a new update in your team inbox.',
              tag: job.notification_id,
              url: '/?tab=notifications',
            }),
            { TTL: 3600, timeout: 10000 },
          );
          const { error: saveError } = await db
            .from('push_deliveries')
            .update({ delivered_at: new Date().toISOString(), last_error: null })
            .eq('id', job.delivery_id)
            .eq('lease_token', job.lease);
          return saveError ? 'retry' : 'sent';
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) {
            await db.from('push_subscriptions').delete().eq('id', job.subscription_id);
            return 'expired';
          }
          await db
            .from('push_deliveries')
            .update({
              last_error: `Push provider error ${code || 'network'}`,
              next_attempt_at: new Date(
                Date.now() + Math.min(60 * 60, 30 * 2 ** job.attempts) * 1000,
              ).toISOString(),
            })
            .eq('id', job.delivery_id)
            .eq('lease_token', job.lease);
          return 'retry';
        }
      },
    ),
  );
  return NextResponse.json({
    processed: outcomes.length,
    sent: outcomes.filter((x) => x === 'sent').length,
  });
}
