import { NextResponse } from 'next/server';
import { apiError, requireEmployee, serviceClient } from '@/lib/server';
export async function POST(request: Request) {
  try {
    const { user } = await requireEmployee(request);
    const { endpoint } = await request.json();
    const { error } = await serviceClient()
      .from('push_subscriptions')
      .delete()
      .eq('user_id', user.id)
      .eq('endpoint', String(endpoint));
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
