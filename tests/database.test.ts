import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
const db = new PGlite();
const admin = '11111111-1111-4111-8111-111111111111';
const labeler = '22222222-2222-4222-8222-222222222222';
const outsider = '33333333-3333-4333-8333-333333333333';
const product = '44444444-4444-4444-8444-444444444444';
async function actor(id: string) {
  await db.exec(
    `reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id}',false);`,
  );
}
async function root() {
  await db.exec('reset role');
}
async function mutate(command: string, payload: Record<string, unknown>, id = randomUUID()) {
  return db.query('select public.mutate($1,$2::jsonb,$3::uuid) as result', [
    command,
    JSON.stringify(payload),
    id,
  ]);
}
async function scalar(sql: string) {
  return (await db.query<Record<string, unknown>>(sql)).rows[0];
}
before(async () => {
  await db.exec(
    `create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth,public to anon,authenticated,service_role;grant execute on function auth.uid() to public;create publication supabase_realtime;`,
  );
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/202612070001_core.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../supabase/migrations/202612080001_pin_accounts.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.query(
    `insert into auth.users values($1,'admin@example.test','{"name":"Admin"}'),($2,'labeler@example.test','{"name":"Labeler"}'),($3,'outsider@example.test','{}')`,
    [admin, labeler, outsider],
  );
  await db.query(
    "update public.profiles set active=true,role=case when id=$1 then 'admin'::public.employee_role else 'labeler'::public.employee_role end where id<>$2",
    [admin, outsider],
  );
  await actor(admin);
  await mutate('save_product', { name: 'Test peptide', variant: '5 mg', sku: 'TEST-005' }, product);
});
after(async () => await db.close());
test('invite-only profile trigger defaults inactive; unapproved accounts see no business data', async () => {
  await actor(outsider);
  assert.equal((await db.query('select * from public.products')).rows.length, 0);
  await assert.rejects(
    mutate('record_addition', { product_id: product, quantity: 3 }),
    /Active employee/,
  );
});
test('labelers are denied admin RPCs and direct table writes, including self promotion', async () => {
  await actor(labeler);
  for (const [command, payload] of [
    ['set_availability', { id: product, availability: 'in_stock', version: 1 }],
    ['save_product', { name: 'hack', variant: '1', sku: 'hack' }],
    ['manage_employee', { id: labeler, role: 'admin', active: true }],
    ['correct_addition', { id: randomUUID(), quantity: 100, version: 1, reason: 'hack' }],
    ['create_task', { product_id: product }],
    ['announce', { title: 'hack' }],
    ['archive_product', { id: product, version: 1, archived: true }],
  ] as const)
    await assert.rejects(mutate(command, payload), /Admin access/);
  await assert.rejects(
    db.query("update public.profiles set role='admin' where id=$1", [labeler]),
    /permission denied/,
  );
  await assert.rejects(
    db.query("update public.products set availability='in_stock' where id=$1", [product]),
    /permission denied/,
  );
  await assert.rejects(
    db.query(
      'insert into public.additions(id,product_id,quantity,effective_quantity,actor_id) values($1,$2,1,1,$3)',
      [randomUUID(), product, labeler],
    ),
    /permission denied/,
  );
  assert.equal((await db.query('select * from public.audit_log')).rows.length, 0);
  await assert.rejects(db.query('select public.claim_push(10)'), /permission denied/);
});
test('same-state stock updates do not duplicate alerts, additions do not change availability', async () => {
  await actor(admin);
  await mutate('set_availability', { id: product, availability: 'out_of_stock', version: 1 });
  await mutate('set_availability', { id: product, availability: 'out_of_stock', version: 2 });
  await actor(labeler);
  assert.equal(
    (await scalar("select count(*)::int as count from public.notifications where kind='stock'"))!
      .count,
    1,
  );
  await mutate('record_addition', {
    product_id: product,
    quantity: 20,
    lot: 'LOT-A',
    note: 'Test labeling',
  });
  assert.equal(
    (await scalar(`select availability from public.products where id='${product}'`))!.availability,
    'out_of_stock',
  );
  assert.equal(
    (await db.query("select * from public.notifications where kind='review'")).rows.length,
    0,
  );
  await actor(admin);
  assert.equal(
    (await db.query("select * from public.notifications where kind='review'")).rows.length,
    1,
  );
});
test('repeated submission identity saves exactly once and cannot be reused for changed payloads or users', async () => {
  await actor(labeler);
  const id = randomUUID();
  const payload = { product_id: product, quantity: 5 };
  await Promise.all(Array.from({ length: 8 }, () => mutate('record_addition', payload, id)));
  assert.equal(
    (await scalar(`select count(*)::int as count from public.additions where id='${id}'`))!.count,
    1,
  );
  await assert.rejects(
    mutate('record_addition', { ...payload, quantity: 6 }, id),
    /different data/,
  );
  await actor(admin);
  await assert.rejects(mutate('record_addition', payload, id), /different data/);
});
test('independent submissions accumulate without overwriting quantities', async () => {
  await actor(labeler);
  const before = Number(
    (await scalar('select sum(effective_quantity) as n from public.additions'))!.n,
  );
  await Promise.all(
    Array.from({ length: 12 }, () =>
      mutate('record_addition', { product_id: product, quantity: 7 }),
    ),
  );
  const after = Number(
    (await scalar('select sum(effective_quantity) as n from public.additions'))!.n,
  );
  assert.equal(after - before, 84);
});
test('invalid bottle quantities are rejected at the database boundary', async () => {
  await actor(labeler);
  for (const quantity of [0, -1, 1.5, '1e3', 1000001, null])
    await assert.rejects(mutate('record_addition', { product_id: product, quantity }));
});
test('correction preserves original and actor, appends history, adjusts totals and rejects stale correction', async () => {
  const id = randomUUID();
  await actor(labeler);
  await mutate('record_addition', { product_id: product, quantity: 10 }, id);
  await actor(admin);
  await mutate('correct_addition', { id, quantity: 3, version: 1, reason: 'Wrong count' });
  const a = await scalar(
    `select quantity,effective_quantity,actor_id,version from public.additions where id='${id}'`,
  );
  assert.deepEqual(a, { quantity: 10, effective_quantity: 3, actor_id: labeler, version: 2 });
  assert.equal(
    (await scalar(
      `select count(*)::int as count from public.corrections where addition_id='${id}'`,
    ))!.count,
    1,
  );
  await assert.rejects(
    mutate('correct_addition', { id, quantity: 8, version: 1, reason: 'Stale edit' }),
    /changed/,
  );
  await mutate('correct_addition', { id, quantity: 0, version: 2, reason: 'Void accidental run' });
  assert.equal(
    (await scalar(`select effective_quantity from public.additions where id='${id}'`))!
      .effective_quantity,
    0,
  );
  const totals = await db.query<{ bottles: string }>(
    'select * from public.addition_totals($1,$2)',
    ['2000-01-01', '2100-01-01'],
  );
  assert.equal(
    Number(totals.rows[0].bottles),
    Number((await scalar('select sum(effective_quantity) as n from public.additions'))!.n),
  );
});
test('requests, acknowledgment and progress are audited without counting bottles a second time', async () => {
  const id = randomUUID();
  await actor(admin);
  await mutate(
    'create_task',
    { product_id: product, quantity: 50, priority: 'urgent', instructions: 'Do this run' },
    id,
  );
  await actor(labeler);
  const before = Number(
    (await scalar('select sum(effective_quantity) as n from public.additions'))!.n,
  );
  await mutate('ack_task', { id });
  await mutate('ack_task', { id });
  assert.equal(
    (await scalar(
      `select count(*)::int as count from public.task_acknowledgments where task_id='${id}'`,
    ))!.count,
    1,
  );
  await mutate('update_task', {
    id,
    version: 1,
    status: 'in_progress',
    progress: 25,
    note: 'Halfway',
  });
  await assert.rejects(
    mutate('update_task', { id, version: 1, status: 'completed', progress: 50 }),
    /changed/,
  );
  await mutate('update_task', { id, version: 2, status: 'completed', progress: 50, note: 'Done' });
  assert.equal(
    Number((await scalar('select sum(effective_quantity) as n from public.additions'))!.n),
    before,
  );
  await assert.rejects(
    mutate('update_task', { id, version: 3, status: 'open', progress: 0 }),
    /Only admins/,
  );
  await actor(admin);
  assert.equal(
    (await scalar(`select count(*)::int as count from public.task_events where task_id='${id}'`))!
      .count,
    4,
  );
});
test('notification read state belongs to each user and is idempotent', async () => {
  await actor(admin);
  const id = randomUUID();
  await mutate('announce', { title: 'Team update', body: 'Hello' }, id);
  await actor(labeler);
  const before = Number((await scalar('select public.inbox_unread_count() as n'))!.n);
  await mutate('read_notification', { id });
  await mutate('read_notification', { id });
  assert.equal(Number((await scalar('select public.inbox_unread_count() as n'))!.n), before - 1);
  await actor(admin);
  assert.equal(
    (await db.query('select * from public.notification_reads where notification_id=$1', [id])).rows
      .length,
    0,
  );
});
test('access revocation blocks reads and writes, removes subscriptions, and an admin cannot disable self', async () => {
  await root();
  await db.query(
    "insert into public.push_subscriptions(user_id,endpoint,p256dh,auth) values($1,'https://fcm.googleapis.com/test','abc','abc')",
    [labeler],
  );
  await actor(admin);
  await assert.rejects(
    mutate('manage_employee', { id: admin, role: 'labeler', active: false }),
    /Another admin/,
  );
  await mutate('manage_employee', { id: labeler, role: 'labeler', active: false });
  await actor(labeler);
  assert.equal((await db.query('select * from public.products')).rows.length, 0);
  await assert.rejects(
    mutate('record_addition', { product_id: product, quantity: 1 }),
    /Active employee/,
  );
  await root();
  assert.equal(
    (await db.query('select * from public.push_subscriptions where user_id=$1', [labeler])).rows
      .length,
    0,
  );
  await actor(admin);
  await mutate('manage_employee', { id: labeler, role: 'labeler', active: true });
});
test('push queue leases prevent concurrent workers claiming the same delivery', async () => {
  await root();
  await db.query(
    "insert into public.push_subscriptions(user_id,endpoint,p256dh,auth) values($1,'https://fcm.googleapis.com/test-2','abc','abc')",
    [labeler],
  );
  await actor(admin);
  await mutate('announce', { title: 'Queue test', body: 'A push' });
  await root();
  await db.exec('set role service_role');
  const first = await db.query('select * from public.claim_push(30)');
  const second = await db.query('select * from public.claim_push(30)');
  assert.equal(first.rows.length, 1);
  assert.equal(second.rows.length, 0);
});

test('maximum-length request instructions and progress notes remain valid', async () => {
  await actor(admin);
  const id = randomUUID();
  await mutate(
    'create_task',
    { product_id: product, quantity: 10, instructions: 'a'.repeat(2000) },
    id,
  );
  await actor(labeler);
  await mutate('update_task', {
    id,
    version: 1,
    status: 'in_progress',
    progress: 1,
    note: 'b'.repeat(2000),
  });
  const row = await scalar(`select instructions from public.tasks where id='${id}'`);
  assert.equal(String(row!.instructions).length, 2000);
});

test('PIN details stay private and five attempts lock sign-in until reset', async () => {
  await root();
  await db.query(
    "insert into public.pin_accounts(user_id,display_name,email,salt,pin_hash) values($1,'Admin A.','admin@example.test','salt','hash')",
    [admin],
  );
  await actor(labeler);
  await assert.rejects(db.query('select * from public.pin_accounts'), /permission denied/);
  await root();
  await db.exec('set role service_role');
  for (let i = 0; i < 5; i++) {
    const result = await db.query<{ allowed: boolean }>(
      'select public.consume_pin_attempt($1) as allowed',
      [admin],
    );
    assert.equal(result.rows[0].allowed, true);
  }
  const locked = await db.query<{ allowed: boolean }>(
    'select public.consume_pin_attempt($1) as allowed',
    [admin],
  );
  assert.equal(locked.rows[0].allowed, false);
  await db.query('select public.clear_pin_attempts($1)', [admin]);
  const unlocked = await db.query<{ allowed: boolean }>(
    'select public.consume_pin_attempt($1) as allowed',
    [admin],
  );
  assert.equal(unlocked.rows[0].allowed, true);
  for (let i = 0; i < 6; i++) {
    const result = await db.query<{ allowed: boolean }>(
      "select public.consume_pin_registration('test-network') as allowed",
    );
    assert.equal(result.rows[0].allowed, i < 5);
  }
});
