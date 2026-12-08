import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { apiError, requireEmployee, serviceClient } from '@/lib/server';
import { checkPin, makePinHash, pinName, registrationKey, validPin } from '@/lib/pin';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };

export async function GET() {
  try {
    const db = serviceClient();
    const { data: profiles, error: profileError } = await db
      .from('profiles')
      .select('id')
      .eq('active', true);
    if (profileError) throw profileError;
    const ids = (profiles || []).map((p) => p.id);
    if (!ids.length) return NextResponse.json({ accounts: [] }, { headers });
    const { data, error } = await db
      .from('pin_accounts')
      .select('user_id,display_name')
      .in('user_id', ids)
      .order('display_name');
    if (error) throw error;
    return NextResponse.json(
      { accounts: (data || []).map((a) => ({ id: a.user_id, name: a.display_name })) },
      { headers },
    );
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const input = await request.json();
    const action = String(input.action || '');
    const db = serviceClient();
    if (action === 'register' || action === 'enroll') {
      const pin = String(input.pin || '');
      validPin(pin);
      if (pin !== String(input.confirmPin || '')) throw new Error('The PINs do not match.');
      const name = pinName(String(input.firstName || ''), String(input.lastInitial || ''));
      const hash = makePinHash(pin);
      if (action === 'enroll') {
        const { user } = await requireEmployee(request);
        if (!user.email) throw new Error('Your account has no email address.');
        const { data: existing } = await db
          .from('pin_accounts')
          .select('user_id')
          .ilike('display_name', name)
          .maybeSingle();
        if (existing && existing.user_id !== user.id)
          throw new Error('This name already has an account. Ask an Admin for help.');
        const { error } = await db.from('pin_accounts').upsert(
          {
            user_id: user.id,
            display_name: name,
            email: user.email,
            ...hash,
            failed_attempts: 0,
            locked_until: null,
          },
          { onConflict: 'user_id' },
        );
        if (error) throw error;
        const { error: profileError } = await db
          .from('profiles')
          .update({ name })
          .eq('id', user.id);
        if (profileError) throw profileError;
        return NextResponse.json({ ok: true }, { headers });
      }
      const { data: existing } = await db
        .from('pin_accounts')
        .select('user_id')
        .ilike('display_name', name)
        .maybeSingle();
      if (existing) throw new Error('This name already has an account. Ask an Admin for help.');
      const { data: permitted, error: limitError } = await db.rpc('consume_pin_registration', {
        p_key: registrationKey(request),
      });
      if (limitError) throw limitError;
      if (!permitted)
        return NextResponse.json(
          { error: 'Too many new accounts. Try again in an hour.' },
          { status: 429, headers },
        );
      const email = `pin-${randomBytes(16).toString('hex')}@accounts.pepup.invalid`;
      const { data: created, error: createError } = await db.auth.admin.createUser({
        email,
        password: randomBytes(32).toString('base64url'),
        email_confirm: true,
        user_metadata: { name },
      });
      if (createError || !created.user)
        throw new Error(createError?.message || 'Unable to create account.');
      const { error } = await db.from('pin_accounts').insert({
        user_id: created.user.id,
        display_name: name,
        email,
        ...hash,
      });
      if (error) {
        await db.auth.admin.deleteUser(created.user.id);
        throw new Error('Unable to create this account. Try a different name or ask an Admin.');
      }
      await db.from('audit_log').insert({
        actor_id: created.user.id,
        action: 'pin_registration',
        entity_id: created.user.id,
        detail: { name, pending_approval: true },
      });
      return NextResponse.json({ pending: true }, { headers });
    }
    if (action === 'login') {
      const id = String(input.id || '');
      const pin = String(input.pin || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Choose your name and enter your PIN.');
      const { data: account } = await db
        .from('pin_accounts')
        .select('user_id,email,salt,pin_hash')
        .eq('user_id', id)
        .maybeSingle();
      const { data: profile } = await db
        .from('profiles')
        .select('active')
        .eq('id', id)
        .maybeSingle();
      if (!account || !profile?.active)
        throw new Error('Unable to sign in. Ask an Admin to check your access.');
      const { data: allowed, error: attemptError } = await db.rpc('consume_pin_attempt', {
        p_user_id: id,
      });
      if (attemptError) throw attemptError;
      if (!allowed)
        return NextResponse.json(
          { error: 'Too many attempts. Try again in 15 minutes.' },
          { status: 429, headers },
        );
      if (!checkPin(pin, account.salt, account.pin_hash))
        return NextResponse.json({ error: 'Incorrect PIN.' }, { status: 401, headers });
      const { data: link, error: linkError } = await db.auth.admin.generateLink({
        type: 'magiclink',
        email: account.email,
      });
      if (linkError || !link.properties?.hashed_token)
        throw new Error('Unable to open your session. Try again.');
      const publicClient = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { auth: { persistSession: false, autoRefreshToken: false } },
      );
      const { data: verified, error: verifyError } = await publicClient.auth.verifyOtp({
        type: 'magiclink',
        token_hash: link.properties.hashed_token,
      });
      if (verifyError || !verified.session)
        throw new Error('Unable to open your session. Try again.');
      await db.rpc('clear_pin_attempts', { p_user_id: id });
      return NextResponse.json({ session: verified.session }, { headers });
    }
    throw new Error('Unsupported PIN action.');
  } catch (error) {
    return apiError(error);
  }
}
