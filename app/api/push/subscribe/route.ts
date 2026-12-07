import { NextResponse } from 'next/server';
import { apiError, requireEmployee, serviceClient } from '@/lib/server';
import { subscriptionSchema, allowedPushEndpoint } from '@/lib/validation';
export async function POST(request: Request) {
  try {
    const { user } = await requireEmployee(request);
    const input = subscriptionSchema.parse(await request.json());
    if (!allowedPushEndpoint(input.endpoint))
      throw new Error('This push provider is not supported. Your inbox will still work.');
    const service = serviceClient();
    const { count } = await service
      .from('push_subscriptions')
      .select('id', { head: true, count: 'exact' })
      .eq('user_id', user.id);
    if ((count || 0) >= 10)
      throw new Error('Device limit reached. Disable notifications on an old device first.');
    const { error } = await service
      .from('push_subscriptions')
      .upsert(
        { user_id: user.id, endpoint: input.endpoint, ...input.keys },
        { onConflict: 'endpoint' },
      );
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
