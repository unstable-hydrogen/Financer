-- Financer schema.
--
-- Conventions
--  * Every table is owned by one user (user_id -> auth.users, cascade on account deletion).
--  * Links between user-owned tables are composite (x_id, user_id), so a row can never
--    point at another user's record, whatever code wrote it.
--  * Those links are DEFERRABLE INITIALLY DEFERRED so that account deletion can cascade
--    through sibling tables in any order.
--  * Money is numeric(14,2). Totals are never stored; they are derived.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

-- The upper bound also rejects NaN and Infinity, which Postgres sorts above all numbers.
create domain public.money_positive as numeric(14, 2)
  check (value > 0 and value <= 999999999999.99);
create domain public.money_nonneg as numeric(14, 2)
  check (value >= 0 and value <= 999999999999.99);

create type public.income_source as enum ('salary', 'stipend', 'business', 'other');
create type public.contribution_source as enum ('income', 'direct', 'opening');
create type public.goal_status as enum ('active', 'paused', 'completed', 'cancelled');
create type public.priority_level as enum ('low', 'medium', 'high');
create type public.charge_model as enum ('none', 'weekly_fixed', 'monthly_percent');
create type public.repayment_kind as enum ('payment', 'waiver');
create type public.investment_category as enum
  ('stocks', 'mutual_funds', 'gold', 'fixed_deposits', 'other');
create type public.repeat_frequency as enum ('none', 'daily', 'weekly', 'monthly', 'yearly');
create type public.reminder_status as enum ('pending', 'completed', 'dismissed');
create type public.reminder_category as enum ('loan', 'savings', 'commitment', 'date', 'personal');
create type public.entry_kind as enum ('income', 'expense');

-- ---------------------------------------------------------------------------
-- Account
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  date_format text not null default 'DD MMM YYYY'
    check (date_format in ('DD MMM YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD')),
  timezone text not null default 'Asia/Kolkata',
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  expenses_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  table_name text not null,
  record_id uuid not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_record_idx on public.audit_logs (user_id, table_name, record_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Recurring rules, income, savings and goals
-- ---------------------------------------------------------------------------

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create unique index expense_categories_name_idx on public.expense_categories (user_id, lower(btrim(name)));

create table public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind public.entry_kind not null,
  amount public.money_positive not null,
  income_source public.income_source,
  category_id uuid,
  description text not null default '' check (char_length(description) <= 500),
  frequency public.repeat_frequency not null check (frequency <> 'none'),
  starts_on date not null,
  ends_on date,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (category_id, user_id) references public.expense_categories (id, user_id)
    deferrable initially deferred,
  check (ends_on is null or ends_on >= starts_on),
  check ((kind = 'income' and income_source is not null and category_id is null)
      or (kind = 'expense' and income_source is null and category_id is not null))
);
create index recurring_rules_user_idx on public.recurring_rules (user_id, active);
create index recurring_rules_category_idx on public.recurring_rules (category_id);

create table public.income_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  amount public.money_positive not null,
  source public.income_source not null default 'other',
  received_on date not null,
  note text not null default '' check (char_length(note) <= 500),
  recurring_rule_id uuid,
  request_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, request_id),
  -- A recurring rule can produce at most one record per date.
  unique (recurring_rule_id, received_on),
  foreign key (recurring_rule_id, user_id) references public.recurring_rules (id, user_id)
    on delete set null (recurring_rule_id)
);
create index income_records_user_date_idx on public.income_records (user_id, received_on desc);

create table public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  target_amount public.money_positive not null,
  starts_on date not null,
  target_date date not null,
  priority public.priority_level not null default 'medium',
  icon text not null default 'target' check (char_length(icon) <= 40),
  status public.goal_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (target_date > starts_on)
);
create index savings_goals_user_idx on public.savings_goals (user_id, status, target_date);

create table public.savings_contributions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  amount public.money_positive not null,
  source public.contribution_source not null,
  income_id uuid,
  goal_id uuid,                       -- null = unallocated savings
  contributed_on date not null,
  note text not null default '' check (char_length(note) <= 500),
  request_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, request_id),
  foreign key (income_id, user_id) references public.income_records (id, user_id)
    deferrable initially deferred,
  foreign key (goal_id, user_id) references public.savings_goals (id, user_id)
    deferrable initially deferred,
  -- Only income-linked contributions feed the savings rate.
  check ((source = 'income') = (income_id is not null)),
  check (source <> 'opening' or goal_id is not null)
);
create index savings_contributions_user_date_idx on public.savings_contributions (user_id, contributed_on desc);
create index savings_contributions_goal_idx on public.savings_contributions (goal_id);
create index savings_contributions_income_idx on public.savings_contributions (income_id);

create table public.savings_withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  amount public.money_positive not null,
  goal_id uuid,
  withdrawn_on date not null,
  note text not null default '' check (char_length(note) <= 500),
  request_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, request_id),
  foreign key (goal_id, user_id) references public.savings_goals (id, user_id)
    deferrable initially deferred
);
create index savings_withdrawals_user_date_idx on public.savings_withdrawals (user_id, withdrawn_on desc);
create index savings_withdrawals_goal_idx on public.savings_withdrawals (goal_id);

-- A null side means unallocated savings. Transfers never change net savings.
create table public.goal_transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  from_goal_id uuid,
  to_goal_id uuid,
  amount public.money_positive not null,
  transferred_on date not null,
  note text not null default '' check (char_length(note) <= 500),
  request_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, request_id),
  foreign key (from_goal_id, user_id) references public.savings_goals (id, user_id)
    deferrable initially deferred,
  foreign key (to_goal_id, user_id) references public.savings_goals (id, user_id)
    deferrable initially deferred,
  check (from_goal_id is distinct from to_goal_id)
);
create index goal_transfers_user_date_idx on public.goal_transfers (user_id, transferred_on desc);
create index goal_transfers_from_idx on public.goal_transfers (from_goal_id);
create index goal_transfers_to_idx on public.goal_transfers (to_goal_id);

-- ---------------------------------------------------------------------------
-- Lending
-- ---------------------------------------------------------------------------

create table public.borrowers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  phone text not null default '' check (char_length(phone) <= 30),
  address text not null default '' check (char_length(address) <= 500),
  notes text not null default '' check (char_length(notes) <= 2000),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index borrowers_user_idx on public.borrowers (user_id, name);

create table public.loans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  borrower_id uuid not null,
  principal public.money_positive not null,
  disbursed_on date not null,
  charge_model public.charge_model not null,
  weekly_charge public.money_positive,
  monthly_rate_percent numeric(7, 4),
  due_on date,
  notes text not null default '' check (char_length(notes) <= 2000),
  request_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, request_id),
  foreign key (borrower_id, user_id) references public.borrowers (id, user_id)
    deferrable initially deferred,
  check (due_on is null or due_on >= disbursed_on),
  check (monthly_rate_percent is null or (monthly_rate_percent > 0 and monthly_rate_percent <= 999)),
  -- Exactly the parameter the model needs, and no other.
  check ((charge_model = 'weekly_fixed') = (weekly_charge is not null)),
  check ((charge_model = 'monthly_percent') = (monthly_rate_percent is not null))
);
create index loans_user_idx on public.loans (user_id, disbursed_on desc);
create index loans_borrower_idx on public.loans (borrower_id);
create index loans_due_idx on public.loans (user_id, due_on) where due_on is not null;

-- One row per correction. Ledger rows it replaced point here through voided_by;
-- the rows posted in their place point here through correction_id.
create table public.loan_corrections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  loan_id uuid not null,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  request_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  unique (id, loan_id, user_id),
  unique (user_id, request_id),
  foreign key (loan_id, user_id) references public.loans (id, user_id)
    deferrable initially deferred
);
create index loan_corrections_loan_idx on public.loan_corrections (loan_id, created_at);

create table public.loan_charge_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  loan_id uuid not null,
  period_no integer not null check (period_no > 0),
  accrued_on date not null,
  amount public.money_positive not null,
  correction_id uuid,
  voided_by uuid,
  created_at timestamptz not null default now(),
  foreign key (loan_id, user_id) references public.loans (id, user_id)
    deferrable initially deferred,
  foreign key (correction_id, loan_id, user_id) references public.loan_corrections (id, loan_id, user_id)
    deferrable initially deferred,
  foreign key (voided_by, loan_id, user_id) references public.loan_corrections (id, loan_id, user_id)
    deferrable initially deferred
);
-- A period can be charged only once.
create unique index loan_charge_events_period_idx
  on public.loan_charge_events (loan_id, period_no) where voided_by is null;
create index loan_charge_events_user_idx on public.loan_charge_events (user_id, accrued_on);

create table public.repayments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  loan_id uuid not null,
  kind public.repayment_kind not null default 'payment',  -- a waiver is never "collected"
  amount public.money_positive not null,
  paid_on date not null,
  note text not null default '' check (char_length(note) <= 500),
  request_id uuid not null default gen_random_uuid(),
  correction_id uuid,
  voided_by uuid,
  -- Posting order, which settles the order of entries on the same date.
  seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  unique (id, loan_id, user_id),
  unique (user_id, request_id),
  foreign key (loan_id, user_id) references public.loans (id, user_id)
    deferrable initially deferred,
  foreign key (correction_id, loan_id, user_id) references public.loan_corrections (id, loan_id, user_id)
    deferrable initially deferred,
  foreign key (voided_by, loan_id, user_id) references public.loan_corrections (id, loan_id, user_id)
    deferrable initially deferred
);
create index repayments_loan_idx on public.repayments (loan_id, paid_on, seq);
create index repayments_user_date_idx on public.repayments (user_id, paid_on desc);

-- The before/after balances make every allocation reproducible on its own.
create table public.repayment_allocations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  loan_id uuid not null,
  repayment_id uuid not null unique,
  charges_before public.money_nonneg not null,
  principal_before public.money_positive not null,
  charges_paid public.money_nonneg not null,
  principal_paid public.money_nonneg not null,
  charges_after public.money_nonneg not null,
  principal_after public.money_nonneg not null,
  created_at timestamptz not null default now(),
  foreign key (repayment_id, loan_id, user_id) references public.repayments (id, loan_id, user_id)
    deferrable initially deferred,
  check (charges_paid + principal_paid > 0),
  check (charges_after = charges_before - charges_paid),
  check (principal_after = principal_before - principal_paid),
  -- Charges first: principal can be touched only once charges are cleared.
  check (principal_paid = 0 or charges_after = 0)
);
create index repayment_allocations_loan_idx on public.repayment_allocations (loan_id);
create index repayment_allocations_user_idx on public.repayment_allocations (user_id);

create table public.loan_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  loan_id uuid not null,
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  created_at timestamptz not null default now(),
  foreign key (loan_id, user_id) references public.loans (id, user_id)
    deferrable initially deferred,
  check (storage_path like user_id::text || '/' || loan_id::text || '/%')
);
create index loan_documents_loan_idx on public.loan_documents (loan_id);
create index loan_documents_user_idx on public.loan_documents (user_id);

-- Expectations only. Received and pending amounts always come from repayments.
create table public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  loan_id uuid not null,
  expected_on date not null,
  expected_amount public.money_positive not null,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (loan_id, user_id) references public.loans (id, user_id)
    on delete cascade
);
create index collections_user_date_idx on public.collections (user_id, expected_on);
create index collections_loan_idx on public.collections (loan_id);

-- ---------------------------------------------------------------------------
-- Investments and optional expenses
-- ---------------------------------------------------------------------------

create table public.investments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  category public.investment_category not null,
  invested_amount public.money_positive not null,
  current_value public.money_nonneg not null,
  purchased_on date not null,
  notes text not null default '' check (char_length(notes) <= 2000),
  request_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, request_id)
);
create index investments_user_idx on public.investments (user_id, category);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  category_id uuid not null,
  amount public.money_positive not null,
  spent_on date not null,
  note text not null default '' check (char_length(note) <= 500),
  recurring_rule_id uuid,
  request_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, request_id),
  unique (recurring_rule_id, spent_on),
  foreign key (category_id, user_id) references public.expense_categories (id, user_id)
    deferrable initially deferred,
  foreign key (recurring_rule_id, user_id) references public.recurring_rules (id, user_id)
    on delete set null (recurring_rule_id)
);
create index expenses_user_date_idx on public.expenses (user_id, spent_on desc);
create index expenses_category_idx on public.expenses (category_id);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  category_id uuid,                   -- null = overall budget for the month
  month date not null check (extract(day from month) = 1),
  amount public.money_positive not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (user_id, month, category_id),
  foreign key (category_id, user_id) references public.expense_categories (id, user_id)
    on delete cascade
);
create index budgets_category_idx on public.budgets (category_id);

-- ---------------------------------------------------------------------------
-- Reminders and notifications
-- ---------------------------------------------------------------------------

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 150),
  description text not null default '' check (char_length(description) <= 2000),
  category public.reminder_category not null default 'personal',
  borrower_id uuid,
  loan_id uuid,
  due_on date not null,
  due_time time,
  repeat public.repeat_frequency not null default 'none',
  priority public.priority_level not null default 'medium',
  status public.reminder_status not null default 'pending',
  snoozed_until timestamptz,
  notify boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (borrower_id, user_id) references public.borrowers (id, user_id)
    on delete set null (borrower_id),
  foreign key (loan_id, user_id) references public.loans (id, user_id)
    on delete set null (loan_id)
);
create index reminders_user_due_idx on public.reminders (user_id, status, due_on);
create index reminders_borrower_idx on public.reminders (borrower_id);
create index reminders_loan_idx on public.reminders (loan_id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  reminder_id uuid,
  title text not null check (char_length(title) <= 200),
  body text not null default '' check (char_length(body) <= 1000),
  link text check (link is null or (link like '/%' and link not like '//%')),
  dedupe_key text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key),
  foreign key (reminder_id, user_id) references public.reminders (id, user_id)
    on delete cascade
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_reminder_idx on public.notifications (reminder_id);
