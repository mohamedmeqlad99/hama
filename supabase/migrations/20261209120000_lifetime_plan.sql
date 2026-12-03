-- "Forever" plan: one payment, premium with no end date. Its price lives in
-- billing_config.lifetime_price; 0 hides the plan. Additive and re-runnable.

alter table public.billing_config add column if not exists lifetime_price numeric(10, 2) not null default 0;

alter table public.premium_requests drop constraint if exists premium_requests_plan_check;
alter table public.premium_requests add constraint premium_requests_plan_check check (plan in ('monthly', 'yearly', 'lifetime'));

create or replace function public.request_premium(p_plan text, p_method text, p_amount numeric, p_reference text, p_note text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_id bigint;
begin
  if v_me is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  perform public.assert_not_suspended();
  if p_plan = 'lifetime' and coalesce((select lifetime_price from public.billing_config), 0) <= 0 then
    raise exception 'plan not available' using errcode = '22023';
  end if;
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

-- Approving a lifetime request makes premium permanent (no end date).
create or replace function public.admin_decide_premium_request(p_id bigint, p_approve boolean, p_days integer default null, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.premium_requests%rowtype; v_days integer; v_current timestamptz; v_has boolean;
begin
  perform public.assert_admin();
  select * into r from public.premium_requests where id = p_id for update;
  if not found then raise exception 'request not found' using errcode = 'P0002'; end if;
  if r.status <> 'pending' then raise exception 'request already decided' using errcode = '22023'; end if;
  if p_approve then
    if r.plan = 'lifetime' then
      insert into public.premium_users (user_id, plan, expires_at, granted_by) values (r.user_id, 'lifetime', null, auth.uid())
      on conflict (user_id) do update set plan = 'lifetime', expires_at = null, granted_by = excluded.granted_by;
    else
      v_days := coalesce(p_days, case r.plan when 'yearly' then 366 else 31 end);
      if v_days < 1 or v_days > 3650 then raise exception 'days out of range' using errcode = '22023'; end if;
      select true, expires_at into v_has, v_current from public.premium_users where user_id = r.user_id;
      if not (coalesce(v_has, false) and v_current is null) then
        insert into public.premium_users (user_id, plan, expires_at, granted_by)
        values (r.user_id, r.plan, greatest(coalesce(v_current, now()), now()) + make_interval(days => v_days), auth.uid())
        on conflict (user_id) do update set plan = excluded.plan, expires_at = excluded.expires_at, granted_by = excluded.granted_by;
      end if;
    end if;
  end if;
  update public.premium_requests set status = case when p_approve then 'approved' else 'rejected' end,
    admin_note = nullif(left(btrim(coalesce(p_note, '')), 300), ''), decided_by = auth.uid(), decided_at = now()
  where id = p_id;
  insert into public.admin_actions (admin_id, action, target, details)
  values (auth.uid(), case when p_approve then 'approve_payment' else 'reject_payment' end, r.user_id::text,
          jsonb_build_object('request', r.id, 'plan', r.plan, 'amount', r.amount, 'method', r.method, 'days', v_days));
end $$;

create or replace function public.admin_set_billing_config(p_config jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_admin();
  update public.billing_config set
    monthly_price = coalesce((p_config->>'monthly_price')::numeric, monthly_price),
    yearly_price = coalesce((p_config->>'yearly_price')::numeric, yearly_price),
    lifetime_price = greatest(coalesce((p_config->>'lifetime_price')::numeric, lifetime_price), 0),
    currency = left(coalesce(p_config->>'currency', currency), 8),
    instapay = left(coalesce(p_config->>'instapay', instapay), 120),
    wallet = left(coalesce(p_config->>'wallet', wallet), 120),
    bank = left(coalesce(p_config->>'bank', bank), 400),
    instructions = left(coalesce(p_config->>'instructions', instructions), 1000),
    updated_at = now()
  where id;
  insert into public.admin_actions (admin_id, action, details) values (auth.uid(), 'update_billing', '{}'::jsonb);
end $$;
