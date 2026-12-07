import { NextResponse } from 'next/server';
import { apiError, requireEmployee, serviceClient } from '@/lib/server';
import { inviteSchema } from '@/lib/validation';
export async function POST(request: Request) {
  try {
    const { client, user } = await requireEmployee(request, true);
    const input = inviteSchema.parse(await request.json());
    const service = serviceClient();
    // A durable receipt makes re-sending after a lost response safe.
    const { data: previous } = await service
      .from('audit_log')
      .select('entity_id,detail')
      .eq('action', 'invite_employee')
      .contains('detail', { request_id: input.requestId })
      .maybeSingle();
    if (previous) {
      const detail = previous.detail as Record<string, unknown>;
      if (detail.email !== input.email || detail.role !== input.role || detail.actor !== user.id)
        throw new Error('This invite request was already used.');
      return NextResponse.json({ ok: true });
    }
    if (!process.env.APP_URL)
      throw new Error('APP_URL must be configured before inviting employees.');
    const { data, error } = await service.auth.admin.inviteUserByEmail(input.email, {
      data: { name: input.name },
      redirectTo: `${process.env.APP_URL}/?setup=1`,
    });
    if (error || !data.user) throw new Error(error?.message || 'Invite failed');
    const { error: accessError } = await client.rpc('mutate', {
      p_command: 'manage_employee',
      p_payload: { id: data.user.id, role: input.role, active: true },
      p_request_id: input.requestId,
    });
    if (accessError)
      throw new Error(
        `Invitation sent, but access is inactive. Enable the employee in Admin. ${accessError.message}`,
      );
    const { error: auditError } = await service
      .from('audit_log')
      .insert({
        actor_id: user.id,
        action: 'invite_employee',
        entity_id: data.user.id,
        detail: {
          request_id: input.requestId,
          email: input.email,
          role: input.role,
          actor: user.id,
        },
      });
    if (auditError)
      throw new Error(
        'Employee invited and enabled; audit write failed. Check employee access before retrying.',
      );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
