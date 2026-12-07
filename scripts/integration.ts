/** Runs against a dedicated connected staging Supabase project. Uses two actual
 * authenticated clients and WebSockets. Leaves clearly prefixed audit data. */
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !key) throw new Error('Configure .env.local first.');
for (const name of [
  'TEST_ADMIN_EMAIL',
  'TEST_ADMIN_PASSWORD',
  'TEST_LABELER_EMAIL',
  'TEST_LABELER_PASSWORD',
])
  if (!process.env[name]) throw new Error(`Missing ${name}. Use a staging project.`);
const make = () =>
  createClient(url!, key!, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = make(),
  labeler = make();
async function login(client: SupabaseClient, kind: 'ADMIN' | 'LABELER') {
  const { data, error } = await client.auth.signInWithPassword({
    email: process.env[`TEST_${kind}_EMAIL`]!,
    password: process.env[`TEST_${kind}_PASSWORD`]!,
  });
  if (error) throw error;
  return data.user!;
}
async function mutation(
  client: SupabaseClient,
  command: string,
  payload: Record<string, unknown>,
  id = randomUUID(),
) {
  const { data, error } = await client.rpc('mutate', {
    p_command: command,
    p_payload: payload,
    p_request_id: id,
  });
  if (error) throw new Error(error.message);
  return data;
}
async function subscribe(
  client: SupabaseClient,
  table: string,
  match: (row: Record<string, unknown>) => boolean,
) {
  let resolveEvent: (row: Record<string, unknown>) => void = () => {};
  let rejectEvent: (e: Error) => void = () => {};
  const event = new Promise<Record<string, unknown>>((resolve, reject) => {
    resolveEvent = resolve;
    rejectEvent = reject;
  });
  // Register the promise handler before the timeout can fire.
  void event.catch(() => {});
  const channel = client.channel(`${table}-${randomUUID()}`);
  const timer = setTimeout(() => rejectEvent(new Error(`Realtime timeout for ${table}`)), 20000);
  await new Promise<void>((resolve, reject) => {
    const readyTimer = setTimeout(() => {
      clearTimeout(timer);
      reject(new Error(`Subscription readiness timeout for ${table}`));
    }, 20000);
    channel
      .on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
        if (match(payload.new)) {
          clearTimeout(timer);
          resolveEvent(payload.new);
        }
      })
      .subscribe((state) => {
        if (state === 'SUBSCRIBED') {
          clearTimeout(readyTimer);
          resolve();
        }
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
          clearTimeout(readyTimer);
          clearTimeout(timer);
          reject(new Error(`Could not subscribe to ${table}`));
        }
      });
  });
  return {
    event,
    stop: async () => {
      clearTimeout(timer);
      await client.removeChannel(channel);
    },
  };
}
const subscriptions: Awaited<ReturnType<typeof subscribe>>[] = [];
try {
  const a = await login(admin, 'ADMIN'),
    l = await login(labeler, 'LABELER');
  assert.notEqual(a.id, l.id);
  const prefix = `QA-${Date.now()}`;
  const product = randomUUID();
  await mutation(
    admin,
    'save_product',
    { name: prefix, variant: 'Test only', sku: prefix },
    product,
  );
  const addition = randomUUID();
  const watching = await subscribe(admin, 'additions', (r) => r.id === addition);
  subscriptions.push(watching);
  await mutation(labeler, 'record_addition', { product_id: product, quantity: 10 }, addition);
  await watching.event;
  console.log('PASS: labeler addition received by admin via Realtime');
  const alerts = await subscribe(
    labeler,
    'notifications',
    (r) => r.kind === 'stock' && r.product_id === product,
  );
  subscriptions.push(alerts);
  await mutation(admin, 'set_availability', {
    id: product,
    version: 1,
    availability: 'out_of_stock',
  });
  await alerts.event;
  console.log('PASS: Out of Stock alert received by labeler');
  const task = randomUUID();
  const requests = await subscribe(labeler, 'tasks', (r) => r.id === task);
  subscriptions.push(requests);
  await mutation(
    admin,
    'create_task',
    { product_id: product, quantity: 50, priority: 'urgent' },
    task,
  );
  await requests.event;
  const progress = await subscribe(
    admin,
    'tasks',
    (r) => r.id === task && r.status === 'in_progress',
  );
  subscriptions.push(progress);
  await mutation(labeler, 'ack_task', { id: task });
  await mutation(labeler, 'update_task', {
    id: task,
    version: 1,
    status: 'in_progress',
    progress: 5,
    note: 'Integration test',
  });
  await progress.event;
  console.log('PASS: request and progress update reach separate sessions');
  const rpc = await labeler.rpc('mutate', {
    p_command: 'manage_employee',
    p_payload: { id: l.id, role: 'admin', active: true },
    p_request_id: randomUUID(),
  });
  assert.ok(rpc.error);
  const direct = await labeler
    .from('products')
    .update({ availability: 'in_stock' })
    .eq('id', product);
  assert.ok(direct.error);
  const directRole = await labeler.from('profiles').update({ role: 'admin' }).eq('id', l.id);
  assert.ok(directRole.error);
  const forged = await labeler.rpc('mutate', {
    p_command: 'set_availability',
    p_payload: { id: product, version: 2, availability: 'in_stock' },
    p_request_id: randomUUID(),
  });
  assert.ok(forged.error);
  console.log('PASS: direct API admin actions and self-promotion denied');
  const retry = randomUUID();
  await Promise.all(
    Array.from({ length: 8 }, () =>
      mutation(labeler, 'record_addition', { product_id: product, quantity: 3 }, retry),
    ),
  );
  await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      mutation(i % 2 ? labeler : admin, 'record_addition', { product_id: product, quantity: 2 }),
    ),
  );
  const { data: totals, error: totalError } = await admin.rpc('addition_totals', {
    p_start: '2000-01-01',
    p_end: '2100-01-01',
  });
  if (totalError) throw totalError;
  assert.equal(
    Number(totals.find((r: { product_id: string }) => r.product_id === product).bottles),
    37,
  );
  console.log('PASS: concurrent writes from both sessions and retries counted exactly once');
  await labeler.removeAllChannels();
  const missed = randomUUID();
  await mutation(
    admin,
    'announce',
    { title: `${prefix} reconnect`, body: 'Missed while disconnected' },
    missed,
  );
  const reopened = make();
  await login(reopened, 'LABELER');
  const { data: missedNotice, error: reopenError } = await reopened
    .from('notifications')
    .select('*')
    .eq('id', missed)
    .single();
  assert.equal(reopenError, null);
  assert.equal(missedNotice.id, missed);
  await reopened.auth.signOut();
  console.log('PASS: a fresh session retrieves updates missed while disconnected');
  const productRow = await admin.from('products').select('*').eq('id', product).single();
  await mutation(admin, 'archive_product', {
    id: product,
    version: productRow.data!.version,
    archived: true,
  });
  console.log(
    `PASS: all connected integration checks. Audit records retained with prefix ${prefix}. Physical-phone installation and background push still require device testing.`,
  );
} finally {
  for (const subscription of subscriptions) await subscription.stop();
  await admin.removeAllChannels();
  await labeler.removeAllChannels();
  await admin.auth.signOut();
  await labeler.auth.signOut();
}
