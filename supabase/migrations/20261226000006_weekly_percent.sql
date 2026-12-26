-- Weekly charges can be a percentage of the original principal too, like daily and monthly ones.

create or replace function private.is_percent(p_model public.charge_model) returns boolean
language sql immutable set search_path = '' as $$
  select p_model in ('daily_percent', 'weekly_percent', 'monthly_percent');
$$;

alter table public.loans drop constraint loans_charge_rate_check;
alter table public.loans add constraint loans_charge_rate_check
  check ((charge_model in ('daily_percent', 'weekly_percent', 'monthly_percent')) = (rate_percent is not null));

create or replace function public.charge_date(p_model public.charge_model, p_start date, p_n integer) returns date
language sql immutable set search_path = '' as $$
  select case
    when p_model in ('daily_fixed', 'daily_percent') then p_start + p_n
    when p_model in ('weekly_fixed', 'weekly_percent') then p_start + 7 * p_n
    when p_model in ('monthly_fixed', 'monthly_percent') then (p_start + make_interval(months => p_n))::date
  end;
$$;

create or replace function public.periods_completed(p_model public.charge_model, p_start date, p_as_of date) returns integer
language sql immutable set search_path = '' as $$
  select case
    when p_model = 'none' or p_as_of <= p_start then 0
    when p_model in ('daily_fixed', 'daily_percent') then p_as_of - p_start
    when p_model in ('weekly_fixed', 'weekly_percent') then (p_as_of - p_start) / 7
    else m.n - case when (p_start + make_interval(months => m.n))::date > p_as_of then 1 else 0 end
  end
  from (select ((extract(year from p_as_of) - extract(year from p_start)) * 12
              + extract(month from p_as_of) - extract(month from p_start))::integer as n) m;
$$;

create or replace function public.charge_per_period(
  p_model public.charge_model, p_principal numeric, p_charge numeric, p_rate numeric
) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when p_model in ('daily_fixed', 'weekly_fixed', 'monthly_fixed') then p_charge
    when p_model in ('daily_percent', 'weekly_percent', 'monthly_percent') then round(p_principal * p_rate / 100, 2)
    else 0
  end;
$$;
