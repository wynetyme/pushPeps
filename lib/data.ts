import { supabase } from './supabase';
import { Profile, Snapshot } from './types';
export async function loadSnapshot(
  userId: string,
  start: string,
  end: string,
  noticeLimit: number,
): Promise<{ profile: Profile; snapshot: Snapshot }> {
  if (!supabase) throw new Error('Connect Supabase first.');
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single()
    .throwOnError();
  if (!profile?.active)
    throw new Error('Your account is not active. Ask an admin to enable your access.');
  async function all(table: string) {
    const rows = [];
    for (let offset = 0; ; offset += 500) {
      const { data } = await supabase!
        .from(table)
        .select('*')
        .order('id')
        .range(offset, offset + 499)
        .throwOnError();
      rows.push(...(data || []));
      if (!data || data.length < 500) return rows;
    }
  }
  const [profiles, products, additions, tasks, notices, ack, events, audit, totals, unread] =
    await Promise.all([
      all('profiles'),
      all('products'),
      supabase
        .from('additions')
        .select('*')
        .gte('created_at', start)
        .lt('created_at', end)
        .order('created_at', { ascending: false })
        .limit(100)
        .throwOnError(),
      supabase
        .from('tasks')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500)
        .throwOnError(),
      supabase
        .from('notifications')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .limit(noticeLimit)
        .throwOnError(),
      supabase
        .from('task_acknowledgments')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1000)
        .throwOnError(),
      supabase
        .from('task_events')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1000)
        .throwOnError(),
      profile.role === 'admin'
        ? supabase
            .from('audit_log')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(100)
            .throwOnError()
        : Promise.resolve({ data: [] }),
      supabase.rpc('addition_totals', { p_start: start, p_end: end }).throwOnError(),
      supabase.rpc('inbox_unread_count').throwOnError(),
    ]);
  const ids = (notices.data || []).map((n) => n.id);
  const { data: readState } = ids.length
    ? await supabase
        .from('notification_reads')
        .select('*')
        .in('notification_id', ids)
        .throwOnError()
    : { data: [] };
  return {
    profile: profile as Profile,
    snapshot: {
      profiles,
      products,
      additions: additions.data || [],
      tasks: tasks.data || [],
      notifications: notices.data || [],
      reads: readState || [],
      acknowledgments: ack.data || [],
      events: events.data || [],
      audit: audit.data || [],
      totals: totals.data || [],
      unread: Number(unread.data || 0),
      noticeCount: notices.count || 0,
    } as Snapshot,
  };
}
export async function api(path: string, body: unknown) {
  const { data } = await supabase!.auth.getSession();
  if (!data.session) throw new Error('Sign in again to continue.');
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${data.session.access_token}`,
    },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request failed.');
  return result;
}
