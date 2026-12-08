import { createClient } from '@supabase/supabase-js';
const email = process.argv[2];
const name = process.argv[3] || 'Admin';
if (!email?.includes('@'))
  throw new Error('Usage: npm run bootstrap:admin -- you@company.com "Your Name"');
if (
  !process.env.SUPABASE_SERVICE_ROLE_KEY ||
  !process.env.NEXT_PUBLIC_SUPABASE_URL ||
  !process.env.APP_URL
)
  throw new Error('Set Supabase URL, service role key, and APP_URL in .env.local first.');
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
async function main() {
  const { count, error: countError } = await db
    .from('profiles')
    .select('id', { head: true, count: 'exact' })
    .eq('role', 'admin')
    .eq('active', true);
  if (countError) throw countError;
  if (count) throw new Error('An active admin already exists. Use Admin → Invite employee.');
  const { data, error } = await db.auth.admin.inviteUserByEmail(email, {
    data: { name },
    redirectTo: `${process.env.APP_URL}/?setup=1`,
  });
  if (error || !data.user) throw new Error(error?.message || 'Invitation failed.');
  const { error: profileError } = await db
    .from('profiles')
    .update({ name, role: 'admin', active: true })
    .eq('id', data.user.id);
  if (profileError)
    throw new Error(
      `Invitation sent, but bootstrap failed. Enable this user in the Supabase SQL Editor: ${data.user.id}`,
    );
  const { error: auditError } = await db.from('audit_log').insert({
    actor_id: data.user.id,
    action: 'bootstrap_admin',
    entity_id: data.user.id,
    detail: { name },
  });
  if (auditError) throw auditError;
  console.log('First admin invited and activated. Open the email to choose a password.');
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
