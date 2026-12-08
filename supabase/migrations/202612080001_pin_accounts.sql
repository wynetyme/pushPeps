-- PIN accounts remain inactive until an Admin enables their profile.
create table public.pin_accounts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 3 and 64),
  email text not null,
  salt text not null,
  pin_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create unique index pin_accounts_name_key on public.pin_accounts (lower(display_name));
alter table public.pin_accounts enable row level security;
revoke all on public.pin_accounts from anon, authenticated;

create table public.pin_registration_limits (
  key text primary key,
  window_started timestamptz not null default now(),
  attempts integer not null default 0
);
alter table public.pin_registration_limits enable row level security;
revoke all on public.pin_registration_limits from anon, authenticated;

create function public.consume_pin_registration(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare current_attempts integer;
begin
  insert into public.pin_registration_limits(key, window_started, attempts)
  values(p_key, now(), 1)
  on conflict(key) do update set
    window_started = case when public.pin_registration_limits.window_started < now() - interval '1 hour' then now() else public.pin_registration_limits.window_started end,
    attempts = case when public.pin_registration_limits.window_started < now() - interval '1 hour' then 1 else public.pin_registration_limits.attempts + 1 end
  returning attempts into current_attempts;
  return current_attempts <= 5;
end $$;
revoke all on function public.consume_pin_registration(text) from public, anon, authenticated;
grant execute on function public.consume_pin_registration(text) to service_role;

create function public.consume_pin_attempt(p_user_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare account public.pin_accounts%rowtype;
begin
  select * into account from public.pin_accounts where user_id = p_user_id for update;
  if not found or (account.locked_until is not null and account.locked_until > now()) then
    return false;
  end if;
  update public.pin_accounts
  set failed_attempts = case when account.locked_until is not null then 1 else failed_attempts + 1 end,
      locked_until = case
        when (case when account.locked_until is not null then 1 else account.failed_attempts + 1 end) >= 5
        then now() + interval '15 minutes' else null end
  where user_id = p_user_id;
  return true;
end $$;
revoke all on function public.consume_pin_attempt(uuid) from public, anon, authenticated;
grant execute on function public.consume_pin_attempt(uuid) to service_role;

create function public.clear_pin_attempts(p_user_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.pin_accounts set failed_attempts = 0, locked_until = null where user_id = p_user_id;
$$;
revoke all on function public.clear_pin_attempts(uuid) from public, anon, authenticated;
grant execute on function public.clear_pin_attempts(uuid) to service_role;
