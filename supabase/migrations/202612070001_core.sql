-- PepUp: an addition means bottles FINISHED LABELING, never receipts/on-hand stock.
create type public.employee_role as enum ('admin', 'labeler');
create type public.availability as enum ('in_stock', 'low_stock', 'out_of_stock', 'unknown');
create type public.task_status as enum ('open', 'in_progress', 'completed', 'cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  name text not null check (char_length(name) between 1 and 100),
  role public.employee_role not null default 'labeler',
  active boolean not null default false,
  created_at timestamptz not null default now()
);
create function public.create_employee_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, name) values(new.id, left(coalesce(nullif(new.raw_user_meta_data->>'name',''), split_part(new.email,'@',1), 'Employee'),100));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.create_employee_profile();

create function public.employee_role() returns public.employee_role language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = (select auth.uid()) and active;
$$;
create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  variant text not null check (char_length(variant) between 1 and 100),
  sku text not null unique check (char_length(sku) between 1 and 80),
  unit text not null default 'bottles' check (char_length(unit) between 1 and 30),
  notes text not null default '' check (char_length(notes) <= 2000),
  availability public.availability not null default 'unknown',
  availability_changed_by uuid references public.profiles(id),
  availability_changed_at timestamptz,
  archived boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now()
);
create table public.additions (
  id uuid primary key,
  product_id uuid not null references public.products(id),
  quantity integer not null check (quantity between 1 and 1000000),
  effective_quantity integer not null check (effective_quantity between 0 and 1000000),
  lot text not null default '' check (char_length(lot) <= 150),
  note text not null default '' check (char_length(note) <= 2000),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  version integer not null default 1
);
create index additions_period_idx on public.additions(created_at desc);
create index additions_product_idx on public.additions(product_id, created_at desc);
create table public.corrections (
  id uuid primary key,
  addition_id uuid not null references public.additions(id),
  previous_quantity integer not null,
  corrected_quantity integer not null,
  reason text not null check (char_length(reason) between 1 and 2000),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create table public.tasks (
  id uuid primary key,
  product_id uuid not null references public.products(id),
  quantity integer check (quantity between 1 and 1000000),
  priority text not null default 'normal' check (priority in ('normal','urgent')),
  instructions text not null default '' check (char_length(instructions) <= 2000),
  status public.task_status not null default 'open',
  progress integer not null default 0 check (progress between 0 and 1000000),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_by uuid not null references public.profiles(id),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);
create table public.task_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id),
  actor_id uuid not null references public.profiles(id),
  action text not null,
  note text not null default '' check (char_length(note) <= 2000),
  created_at timestamptz not null default now()
);
create table public.task_acknowledgments (
  task_id uuid not null references public.tasks(id),
  user_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (task_id,user_id)
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('stock','request','announcement','progress','review')),
  title text not null check (char_length(title) between 1 and 250),
  body text not null default '' check (char_length(body) <= 2000),
  product_id uuid references public.products(id),
  task_id uuid references public.tasks(id),
  audience text not null default 'all' check (audience in ('all','admin')),
  actor_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index notifications_time_idx on public.notifications(created_at desc);
create table public.notification_reads (
  notification_id uuid not null references public.notifications(id),
  user_id uuid not null references public.profiles(id),
  read_at timestamptz not null default now(),
  primary key(notification_id,user_id)
);
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id),
  action text not null,
  entity_id uuid,
  detail jsonb not null,
  created_at timestamptz not null default now()
);
create table public.mutation_receipts (
  id uuid primary key,
  actor_id uuid not null references public.profiles(id),
  command text not null,
  payload jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create table public.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id),
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  delivered_at timestamptz,
  last_error text,
  unique(notification_id,subscription_id)
);
create index push_pending_idx on public.push_deliveries(next_attempt_at) where delivered_at is null;

-- The browser has SELECT privileges only. All writes go through authorized RPCs.
-- Even if someone calls PostgREST directly, these permissions still apply.
do $$ declare t text; begin
  foreach t in array array['profiles','products','additions','corrections','tasks','task_events','task_acknowledgments','notifications','notification_reads','audit_log','mutation_receipts','push_subscriptions','push_deliveries'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon, authenticated',t);
    execute format('grant all on public.%I to service_role',t);
  end loop;
  foreach t in array array['products','additions','corrections','tasks','task_events','task_acknowledgments'] loop
    execute format('grant select on public.%I to authenticated',t);
    execute format('create policy employee_read on public.%I for select to authenticated using ((select public.employee_role()) is not null)',t);
  end loop;
end $$;
grant select on public.profiles, public.notifications, public.notification_reads, public.audit_log to authenticated;
create policy profile_read on public.profiles for select to authenticated using (id = (select auth.uid()) or (select public.employee_role()) is not null);
create policy inbox_read on public.notifications for select to authenticated using ((select public.employee_role()) is not null and (audience = 'all' or (select public.employee_role()) = 'admin'));
create policy read_state on public.notification_reads for select to authenticated using (user_id = (select auth.uid()) and (select public.employee_role()) is not null);
create policy audit_admin on public.audit_log for select to authenticated using ((select public.employee_role()) = 'admin');

create function public.enqueue_push() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.push_deliveries(notification_id, subscription_id)
    select new.id,s.id from public.push_subscriptions s join public.profiles p on p.id=s.user_id
    where p.active and (new.audience='all' or p.role='admin');
  return new;
end $$;
create trigger enqueue_notification_push after insert on public.notifications for each row execute function public.enqueue_push();

-- One transactional write boundary. Advisory locks serialize retries; version checks
-- reject stale edits. Receipt identity also binds the payload and the authenticated user.
create function public.mutate(p_command text, p_payload jsonb, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role public.employee_role := public.employee_role();
  receipt public.mutation_receipts;
  prod public.products;
  addition public.additions;
  task public.tasks;
  target public.profiles;
  entity uuid;
  result jsonb;
  before_value jsonb;
  qty integer;
  status_value public.availability;
  task_state public.task_status;
begin
  if actor_role is null then raise exception 'Active employee access required' using errcode='42501'; end if;
  if p_request_id is null or p_payload is null then raise exception 'Missing request identity'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select * into receipt from public.mutation_receipts where id=p_request_id;
  if found then
    if receipt.actor_id <> actor or receipt.command <> p_command or receipt.payload <> p_payload then
      raise exception 'Request identity already used with different data';
    end if;
    return receipt.result;
  end if;
  if p_command in ('save_product','archive_product','set_availability','correct_addition','create_task','announce','manage_employee') and actor_role <> 'admin' then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  entity := coalesce((p_payload->>'id')::uuid,p_request_id);
  case p_command
  when 'record_addition' then
    select * into prod from public.products where id=(p_payload->>'product_id')::uuid for update;
    if not found or prod.archived then raise exception 'Choose an active product'; end if;
    qty := (p_payload->>'quantity')::integer;
    if qty is null or qty < 1 or qty > 1000000 then raise exception 'Enter a positive whole number up to 1000000'; end if;
    insert into public.additions(id,product_id,quantity,effective_quantity,lot,note,actor_id)
      values(p_request_id,prod.id,qty,qty,coalesce(p_payload->>'lot',''),coalesce(p_payload->>'note',''),actor);
    if prod.availability='out_of_stock' then
      insert into public.notifications(kind,title,body,product_id,audience,actor_id)
      values('review','Availability needs review',qty || ' bottles of ' || prod.name || ' · ' || prod.variant || ' were labeled. Availability remains Out of Stock.',prod.id,'admin',actor);
    end if;
    entity := p_request_id;
  when 'correct_addition' then
    select * into addition from public.additions where id=entity for update;
    if not found then raise exception 'Addition not found'; end if;
    if addition.version is distinct from (p_payload->>'version')::integer then raise exception 'This entry changed. Refresh and review before correcting.'; end if;
    qty := (p_payload->>'quantity')::integer;
    if qty is null or qty < 0 or qty > 1000000 or length(trim(coalesce(p_payload->>'reason','')))=0 then raise exception 'Enter a valid replacement quantity and a reason'; end if;
    before_value := to_jsonb(addition);
    insert into public.corrections(id,addition_id,previous_quantity,corrected_quantity,reason,actor_id)
      values(p_request_id,entity,addition.effective_quantity,qty,trim(p_payload->>'reason'),actor);
    update public.additions set effective_quantity=qty,version=version+1 where id=entity;
  when 'save_product' then
    if p_payload->>'id' is not null then
      select * into prod from public.products where id=entity for update;
      if not found or prod.version is distinct from (p_payload->>'version')::integer then raise exception 'Product changed. Refresh and review your edit.'; end if;
      before_value := to_jsonb(prod);
      update public.products set name=trim(p_payload->>'name'),variant=trim(p_payload->>'variant'),sku=trim(p_payload->>'sku'),unit=coalesce(nullif(trim(p_payload->>'unit'),''),'bottles'),notes=coalesce(p_payload->>'notes',''),version=version+1 where id=entity;
    else
      insert into public.products(id,name,variant,sku,unit,notes) values(entity,trim(p_payload->>'name'),trim(p_payload->>'variant'),trim(p_payload->>'sku'),coalesce(nullif(trim(p_payload->>'unit'),''),'bottles'),coalesce(p_payload->>'notes',''));
    end if;
  when 'archive_product' then
    select * into prod from public.products where id=entity for update;
    if not found or prod.version is distinct from (p_payload->>'version')::integer then raise exception 'Product changed. Refresh and review.'; end if;
    before_value := to_jsonb(prod);
    update public.products set archived=(p_payload->>'archived')::boolean,version=version+1 where id=entity;
  when 'set_availability' then
    select * into prod from public.products where id=entity for update;
    if not found or prod.version is distinct from (p_payload->>'version')::integer then raise exception 'Availability changed. Refresh and review.'; end if;
    status_value := (p_payload->>'availability')::public.availability;
    if status_value is null then raise exception 'Choose an availability status'; end if;
    before_value := to_jsonb(prod);
    if prod.availability <> status_value then
      update public.products set availability=status_value,availability_changed_by=actor,availability_changed_at=now(),version=version+1 where id=entity;
      insert into public.notifications(kind,title,body,product_id,actor_id)
      values('stock',prod.name || ' · ' || prod.variant, 'Availability changed to ' || case status_value when 'in_stock' then 'In Stock' when 'low_stock' then 'Low Stock' when 'out_of_stock' then 'Out of Stock' else 'Unknown' end,entity,actor);
    end if;
  when 'create_task' then
    select * into prod from public.products where id=(p_payload->>'product_id')::uuid and not archived for update;
    if not found then raise exception 'Choose an active product'; end if;
    insert into public.tasks(id,product_id,quantity,priority,instructions,created_by,updated_by)
      values(entity,prod.id,(p_payload->>'quantity')::integer,coalesce(p_payload->>'priority','normal'),coalesce(p_payload->>'instructions',''),actor,actor);
    insert into public.task_events(task_id,actor_id,action) values(entity,actor,'created');
    insert into public.notifications(kind,title,body,product_id,task_id,actor_id)
      values('request',case when p_payload->>'priority'='urgent' then 'Urgent: ' else '' end || 'Label ' || prod.name || ' · ' || prod.variant,left(coalesce(p_payload->>'quantity','More') || ' bottles requested. ' || coalesce(p_payload->>'instructions',''),2000),prod.id,entity,actor);
  when 'ack_task' then
    select * into task from public.tasks where id=entity for update;
    if not found then raise exception 'Request not found'; end if;
    insert into public.task_acknowledgments(task_id,user_id) values(entity,actor) on conflict do nothing;
    if found then insert into public.task_events(task_id,actor_id,action) values(entity,actor,'acknowledged'); end if;
  when 'update_task' then
    select * into task from public.tasks where id=entity for update;
    if not found or task.version is distinct from (p_payload->>'version')::integer then raise exception 'Request changed. Refresh and review the latest progress.'; end if;
    task_state := (p_payload->>'status')::public.task_status;
    qty := (p_payload->>'progress')::integer;
    if task_state is null or qty is null then raise exception 'Status and progress are required'; end if;
    if actor_role <> 'admin' and (task_state='cancelled' or task.status in ('completed','cancelled')) then raise exception 'Only admins can cancel or reopen a closed request' using errcode='42501'; end if;
    before_value := to_jsonb(task);
    update public.tasks set status=task_state,progress=qty,updated_by=actor,updated_at=now(),version=version+1 where id=entity;
    insert into public.task_events(task_id,actor_id,action,note) values(entity,actor,task_state::text || ' · ' || qty || ' bottles',coalesce(p_payload->>'note',''));
    insert into public.notifications(kind,title,body,task_id,audience,actor_id)
      values('progress','Labeling request updated',left(replace(task_state::text,'_',' ') || ' · ' || qty || ' bottles progress. ' || coalesce(p_payload->>'note',''),2000),entity,'admin',actor);
  when 'announce' then
    insert into public.notifications(id,kind,title,body,actor_id) values(entity,'announcement',trim(p_payload->>'title'),coalesce(p_payload->>'body',''),actor);
  when 'read_notification' then
    if not exists(select 1 from public.notifications where id=entity and (audience='all' or actor_role='admin')) then raise exception 'Notification not found'; end if;
    insert into public.notification_reads(notification_id,user_id) values(entity,actor) on conflict do nothing;
  when 'manage_employee' then
    -- Serialize all membership changes; never let admins lock out themselves.
    perform pg_advisory_xact_lock(821721);
    if entity=actor then raise exception 'Another admin must change your own access'; end if;
    select * into target from public.profiles where id=entity for update;
    if not found then raise exception 'Employee not found'; end if;
    before_value := to_jsonb(target);
    update public.profiles set role=(p_payload->>'role')::public.employee_role,active=(p_payload->>'active')::boolean where id=entity;
    if not (p_payload->>'active')::boolean then delete from public.push_subscriptions where user_id=entity; end if;
  else raise exception 'Unknown operation';
  end case;
  result := jsonb_build_object('id',entity);
  if p_command <> 'read_notification' then
    insert into public.audit_log(actor_id,action,entity_id,detail) values(actor,p_command,entity,jsonb_build_object('before',before_value,'submitted',p_payload));
  end if;
  insert into public.mutation_receipts(id,actor_id,command,payload,result) values(p_request_id,actor,p_command,p_payload,result);
  return result;
end $$;

-- Server-side aggregate: totals never silently truncate at the API row limit.
create function public.addition_totals(p_start timestamptz,p_end timestamptz)
returns table(product_id uuid,bottles bigint,entries bigint) language plpgsql stable security definer set search_path = '' as $$
begin
  if public.employee_role() is null then raise exception 'Active employee access required' using errcode='42501'; end if;
  if p_start is null or p_end is null or p_end <= p_start then raise exception 'Invalid period'; end if;
  return query select a.product_id,sum(a.effective_quantity),count(*) from public.additions a where a.created_at>=p_start and a.created_at<p_end group by a.product_id;
end $$;

create function public.claim_push(p_limit integer default 30)
returns table(delivery_id uuid,lease uuid,subscription_id uuid,endpoint text,p256dh text,auth text,notification_id uuid,attempts integer)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with candidates as (
    select d.id from public.push_deliveries d
    join public.push_subscriptions s on s.id=d.subscription_id
    join public.profiles p on p.id=s.user_id
    join public.notifications n on n.id=d.notification_id
    where d.delivered_at is null and d.attempts<8 and d.next_attempt_at<=now()
      and p.active and (n.audience='all' or p.role='admin')
    order by d.next_attempt_at for update of d skip locked limit least(greatest(p_limit,1),50)
  ), claimed as (
    update public.push_deliveries d set lease_token=gen_random_uuid(), attempts=d.attempts+1,next_attempt_at=now()+interval '2 minutes'
    from candidates c where d.id=c.id returning d.*
  ) select c.id,c.lease_token,s.id,s.endpoint,s.p256dh,s.auth,c.notification_id,c.attempts from claimed c join public.push_subscriptions s on s.id=c.subscription_id;
end $$;

revoke all on function public.create_employee_profile(),public.enqueue_push(),public.employee_role(),public.mutate(text,jsonb,uuid),public.addition_totals(timestamptz,timestamptz),public.claim_push(integer) from public,anon,authenticated;
grant execute on function public.employee_role(),public.mutate(text,jsonb,uuid),public.addition_totals(timestamptz,timestamptz) to authenticated;
grant execute on function public.claim_push(integer) to service_role;
grant usage,select on all sequences in schema public to service_role;

-- Realtime runs RLS SELECT checks. No business-data DELETE operations are exposed.
do $$ declare t text; begin
  foreach t in array array['profiles','products','additions','corrections','tasks','task_events','task_acknowledgments','notifications','notification_reads'] loop
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I',t);
    end if;
  end loop;
end $$;

create function public.inbox_unread_count() returns bigint language sql stable security definer set search_path = '' as $$
 select count(*) from public.notifications n
 where public.employee_role() is not null and (n.audience='all' or public.employee_role()='admin')
 and not exists(select 1 from public.notification_reads r where r.notification_id=n.id and r.user_id=auth.uid());
$$;
revoke all on function public.inbox_unread_count() from public,anon;
grant execute on function public.inbox_unread_count() to authenticated;
