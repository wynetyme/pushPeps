-- Run AFTER deploying and creating the two Vault secrets described in README.
-- Safe to rerun. No credentials belong in this file.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.request_push_dispatch() returns bigint
language plpgsql security definer set search_path = '' as $$
declare site text; secret text; request_id bigint;
begin
  select decrypted_secret into site from vault.decrypted_secrets where name='pepup_app_url' limit 1;
  select decrypted_secret into secret from vault.decrypted_secrets where name='pepup_push_secret' limit 1;
  if site is null or secret is null then return null; end if;
  select net.http_post(
    url := rtrim(site,'/') || '/api/push/dispatch',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) into request_id;
  return request_id;
exception when others then
  raise warning 'Push wake-up failed; durable deliveries remain for the retry job';
  return null;
end $$;
revoke all on function public.request_push_dispatch() from public,anon,authenticated;

create or replace function public.trigger_push_dispatch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.request_push_dispatch();
  return null;
end $$;
revoke all on function public.trigger_push_dispatch() from public,anon,authenticated;
drop trigger if exists dispatch_notification_push on public.notifications;
-- Statement trigger runs after row triggers have enqueued their deliveries.
create trigger dispatch_notification_push after insert on public.notifications
for each statement execute function public.trigger_push_dispatch();

-- Reclaims expired leases and retries transient failures even if all phones are closed.
select cron.schedule('pepup-push-retry','* * * * *','select public.request_push_dispatch()');
