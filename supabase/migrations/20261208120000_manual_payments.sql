-- Manual premium payments: users pay by InstaPay / Vodafone Cash / bank
-- transfer, then submit a request with the transfer reference; an admin
-- approves it, which grants premium for the paid period. Additive, re-runnable.

-- Payment details and prices shown on the Upgrade page (one row, admin-edited).
create table if not exists public.billing_config (
  id boolean primary key default true check (id),
  monthly_price numeric(10, 2) not null default 50,
  yearly_price numeric(10, 2) not null default 400,
  currency text not null default 'EGP',
  instapay text not null default '',
  wallet text not null default '',
  bank text not null default '',
  instructions text not null default '',
  updated_at timestamptz not null default now()
);
insert into public.billing_config (id) values (true) on conflict do nothing;
alter table public.billing_config enable row level security;
drop policy if exists "Anyone signed in reads billing config" on public.billing_config;
create policy "Anyone signed in reads billing config" on public.billing_config for select to authenticated using (true);
revoke insert, update, delete on public.billing_config from anon, authenticated;

create table if not exists public.premium_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan text not null check (plan in ('monthly', 'yearly')),
  method text not null check (method in ('instapay', 'wallet', 'bank', 'other')),
  amount numeric(10, 2) not null check (amount > 0 and amount < 1000000),
  reference text not null check (char_length(reference) between 3 and 100),
  note text check (note is null or char_length(note) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note text,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists premium_requests_status_idx on public.premium_requests (status, created_at desc);
create index if not exists premium_requests_user_idx on public.premium_requests (user_id, created_at desc);
alter table public.premium_requests enable row level security;
drop policy if exists "Read own premium requests" on public.premium_requests;
create policy "Read own premium requests" on public.premium_requests for select to authenticated using (auth.uid() = user_id);
revoke insert, update, delete on public.premium_requests from anon, authenticated;

create or replace function public.request_premium(p_plan text, p_method text, p_amount numeric, p_reference text, p_note text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_id bigint;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform public.assert_not_suspended();
  if exists (select 1 from public.premium_requests where user_id = v_me and status = 'pending') then
    raise exception 'you already have a pending request' using errcode = '23505';
  end if;
  if (select count(*) from public.premium_requests where user_id = v_me and created_at > now() - interval '1 day') >= 5 then
    raise exception 'too many requests' using errcode = '54000';
  end if;
  insert into public.premium_requests (user_id, plan, method, amount, reference, note)
  values (v_me, p_plan, p_method, p_amount, btrim(p_reference), nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.request_premium(text, text, numeric, text, text) from public, anon;
grant execute on function public.request_premium(text, text, numeric, text, text) to authenticated;

create or replace function public.cancel_premium_request(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  delete from public.premium_requests where id = p_id and user_id = auth.uid() and status = 'pending';
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.cancel_premium_request(bigint) from public, anon;
grant execute on function public.cancel_premium_request(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------
create or replace function public.admin_premium_requests(p_status text default 'pending') returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.assert_admin();
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select r.id, r.user_id, r.plan, r.method, r.amount, r.reference, r.note, r.status, r.admin_note, r.created_at, r.decided_at,
           u.email, p.username, p.display_name, public.is_premium(r.user_id) is_premium,
           (select expires_at from public.premium_users where user_id = r.user_id) premium_until
    from public.premium_requests r
    join auth.users u on u.id = r.user_id
    left join public.profiles p on p.id = r.user_id
    where p_status is null or p_status = '' or r.status = p_status
    order by r.created_at desc limit 200) x), '[]');
end $$;
revoke all on function public.admin_premium_requests(text) from public, anon;
grant execute on function public.admin_premium_requests(text) to authenticated;

-- Approve: premium for p_days (default 31 / 366 by plan), added on top of any
-- premium time the user still has. A permanent grant stays permanent.
create or replace function public.admin_decide_premium_request(p_id bigint, p_approve boolean, p_days integer default null, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.premium_requests%rowtype; v_days integer; v_current timestamptz; v_has boolean;
begin
  perform public.assert_admin();
  select * into r from public.premium_requests where id = p_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
  if r.status <> 'pending' then raise exception 'request already decided' using errcode = '22023'; end if;
  if p_approve then
    v_days := coalesce(p_days, case r.plan when 'yearly' then 366 else 31 end);
    if v_days < 1 or v_days > 3650 then raise exception 'days out of range' using errcode = '22023'; end if;
    select true, expires_at into v_has, v_current from public.premium_users where user_id = r.user_id;
    if coalesce(v_has, false) and v_current is null then
      null; -- already permanent premium
    else
      insert into public.premium_users (user_id, plan, expires_at, granted_by)
      values (r.user_id, r.plan, greatest(coalesce(v_current, now()), now()) + make_interval(days => v_days), auth.uid())
      on conflict (user_id) do update set plan = excluded.plan, expires_at = excluded.expires_at, granted_by = excluded.granted_by;
    end if;
  end if;
  update public.premium_requests set status = case when p_approve then 'approved' else 'rejected' end,
    admin_note = nullif(left(btrim(coalesce(p_note, '')), 300), ''), decided_by = auth.uid(), decided_at = now()
  where id = p_id;
  insert into public.admin_actions (admin_id, action, target, details)
  values (auth.uid(), case when p_approve then 'approve_payment' else 'reject_payment' end, r.user_id::text,
          jsonb_build_object('request', r.id, 'plan', r.plan, 'amount', r.amount, 'method', r.method, 'days', v_days));
end $$;
revoke all on function public.admin_decide_premium_request(bigint, boolean, integer, text) from public, anon;
grant execute on function public.admin_decide_premium_request(bigint, boolean, integer, text) to authenticated;

create or replace function public.admin_set_billing_config(p_config jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_admin();
  update public.billing_config set
    monthly_price = coalesce((p_config->>'monthly_price')::numeric, monthly_price),
    yearly_price = coalesce((p_config->>'yearly_price')::numeric, yearly_price),
    currency = left(coalesce(p_config->>'currency', currency), 8),
    instapay = left(coalesce(p_config->>'instapay', instapay), 120),
    wallet = left(coalesce(p_config->>'wallet', wallet), 120),
    bank = left(coalesce(p_config->>'bank', bank), 400),
    instructions = left(coalesce(p_config->>'instructions', instructions), 1000),
    updated_at = now()
  where id;
  insert into public.admin_actions (admin_id, action, details) values (auth.uid(), 'update_billing', '{}'::jsonb);
end $$;
revoke all on function public.admin_set_billing_config(jsonb) from public, anon;
grant execute on function public.admin_set_billing_config(jsonb) to authenticated;
