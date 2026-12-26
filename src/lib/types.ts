// Rows returned by the database's reader functions. Money is always a string.

export type SavingsSummary = {
  total_income: string; income_linked: string; direct: string; contributions: string;
  withdrawals: string; net: string; unallocated: string; savings_rate: string | null;
};

export type SavingsEntry = {
  kind: "contribution" | "withdrawal" | "transfer";
  id: string; entry_date: string; amount: string; source: "income" | "direct" | "opening" | null;
  goal_id: string | null; goal_name: string | null; to_goal_id: string | null; to_goal_name: string | null;
  income_amount: string | null;
  /** Set when the income was recorded on its own and is edited there. */
  income_id: string | null;
  note: string;
};

export type EntryChange = {
  changed_at: string; old_amount: string; new_amount: string; old_date: string; new_date: string;
};

export type GoalStatus = "active" | "paused" | "completed" | "cancelled";
export type Goal = {
  id: string; name: string; description: string; icon: string; priority: "low" | "medium" | "high";
  status: GoalStatus; starts_on: string; target_date: string;
  target: string; saved: string; remaining: string; percent: string; days_left: number;
  required_daily: string | null; required_weekly: string | null; required_monthly: string | null;
  pace_monthly: string | null; projected_on: string | null;
  progress: "reached" | "overdue" | "not_started" | "ahead" | "behind" | "on_track";
};

export type ChargeModel = "none" | "daily_fixed" | "daily_percent" | "weekly_fixed" | "weekly_percent" | "monthly_fixed" | "monthly_percent";
export type Loan = {
  id: string; borrower_id: string; borrower_name: string; principal: string; disbursed_on: string;
  charge_model: ChargeModel; charge_amount: string | null; rate_percent: string | null; per_period: string;
  due_on: string | null; notes: string;
  principal_recovered: string; principal_waived: string; principal_left: string;
  charges_accrued: string; charges_collected: string; charges_waived: string; charges_left: string;
  outstanding: string; next_charge_on: string | null; status: "active" | "overdue" | "closed";
  has_repayments: boolean; last_repayment_on: string | null;
  /** Money owed without interest, which has a section of its own. */
  is_owing: boolean;
};

/** What a loan would come to after its first periods, before it is saved. */
export type LoanPreview = { period_no: number; charged_on: string; per_period: string; charges: string; owed: string };

/** Actual money and what current loans are expected to add. See 20261226000004_progress.sql. */
export type ProgressSummary = {
  target: string | null; target_date: string | null;
  available: string; had_before: string; set_aside: string; lent_out: string; charges_due: string; matured: string; reserved: string;
  actual: string; expected: string; difference: string; remaining: string | null; percent: string | null;
  open_loans: number; status: "no_goal" | "reached" | "collect" | "projected" | "far" | "short" | "no_loans";
  reach_on: string | null; most: string | null;
  income: string; direct: string; spent: string; invested: string; lent: string; principal_paid: string; interest_paid: string;
};
export type ProgressUnit = "day" | "week" | "month" | "year";
export type ProgressPoint = { unit: ProgressUnit; on_date: string; actual: string | null; expected: string };

/** Planning. See 20261226000008_planning.sql. */
export type LendingRoom = {
  free: string; available: string; set_aside: string; promised: string; late: string; undated: string; expected: string;
  margin_days: number; monthly_rate: string | null; reserve: string; bills: string; can_lend: string;
};
/** Where the money is. See 20261227000002_safety.sql. */
export type MoneyPosition = {
  cash: string; in_savings: string; in_reserve: string; for_bills: string; promised: string; can_lend: string; short: string;
  reserve_wanted: string; promised_wanted: string; principal_out: string; interest_due: string; interest_collected: string; principal_collected: string;
  assets: string; overdue: string; total: string;
};
export type Activity = {
  kind: "lent" | "owing" | "interest" | "repayment" | "waiver" | "correction" | "saved" | "withdrawn" | "moved" | "invested" | "income" | "expense";
  on_date: string; recorded_at: string | null; amount: string | null; name: string; note: string;
  ref: "loan" | "saving" | "investment" | "income" | "expense"; ref_id: string;
};
export type Issue = {
  key: string; kind: "books" | "same_repayment" | "same_loan" | "same_income" | "same_expense" | "same_person" | "promise";
  name: string; amount: string | null; on_date: string | null; times: number; ref: "loan" | "borrower" | "income" | "expense" | "plan"; ref_id: string;
};
export type CanLend = { ready_on: string | null; free: string; promised: string; missing: string | null };
/** The amounts here are numbers from the database, only for showing. */
export type ExpectedMoney = { loan_id: string; borrower_name: string; expected_on: string; amount: number; free_after: number };
export type LendRequest = { id: string; person: string; amount: string; note: string; asked_on: string; ready_on: string | null };
export type FlowEntry = { on_date: string; name: string; kind: "payment" | "income" | "expense"; amount: string; balance: string };
export type WhatIf = { status: ProgressSummary["status"]; reach_on: string | null; new_status: string; new_reach_on: string | null; per_period: string };
export type Habit = {
  borrower_id: string; name: string; judged: number; on_time: number; average_late: number; longest_late: number; late_now: number;
  interest_paid: string; owed: string; share: string;
};
export type LoanReturn = {
  loan_id: string; borrower_name: string; principal: string; disbursed_on: string; status: Loan["status"]; interest_paid: string; days_out: number;
  monthly_percent: string | null;
};
export type Brief = {
  due_today: string; due_today_count: number; overdue: string; overdue_count: number; interest_today: string;
  received_today: string; received_yesterday: string; reminders_today: number; first_record: string | null;
};

export type LendingSummary = {
  principal_lent: string; principal_recovered: string; principal_waived: string; principal_left: string;
  charges_accrued: string; charges_collected: string; charges_waived: string; charges_left: string;
  outstanding: string; open_loans: number; overdue_loans: number;
};

export type BorrowerRow = {
  id: string; name: string; open_loans: number; total_loans: number;
  principal_lent: string; principal_recovered: string; charges_accrued: string; charges_collected: string;
  principal_left: string; charges_left: string; outstanding: string; only_owing: boolean;
};

export type Borrower = { id: string; name: string; notes: string };

export type LedgerLine = {
  line: number; event: "loan" | "charge" | "payment" | "waiver"; event_date: string; amount: string;
  period_no: number | null; repayment_id: string | null; note: string;
  charges_part: string; principal_part: string; principal_left: string; charges_left: string; outstanding: string;
};

export type RepaymentPreview = {
  entries: {
    kind: "payment" | "waiver"; paid_on: string; amount: string; charges_paid: string; principal_paid: string;
    charges_after: string; principal_after: string; outstanding_after: string;
  }[];
  outstanding_today: string;
  /** Something to look at again before saving. */
  warning?: string;
};

/** An expected payment: the full amount on a loan's due date, or an amount the user scheduled. */
export type Collection = {
  collection_id: string | null; loan_id: string; borrower_id: string; borrower_name: string; loan_principal: string;
  source: "scheduled" | "due"; expected_on: string; expected: string; received: string; pending: string;
  note: string; status: "pending" | "overdue" | "received" | "closed";
};
export type CollectionTotals = {
  expected: string; settled: string; pending: string; received: string; overdue: string; overdue_count: number;
};
export type Receipt = {
  id: string; loan_id: string; borrower_id: string; borrower_name: string; loan_principal: string; paid_on: string;
  amount: string; charges_part: string; principal_part: string; note: string;
};

export type ReminderCategory = "loan" | "savings" | "commitment" | "date" | "personal";
export type Repeat = "none" | "daily" | "weekly" | "monthly" | "yearly";
export type Reminder = {
  id: string; title: string; description: string; category: ReminderCategory;
  borrower_id: string | null; borrower_name: string | null; loan_id: string | null; loan_principal: string | null;
  due_on: string; due_time: string | null; repeat: Repeat; priority: "low" | "medium" | "high";
  status: "pending" | "completed" | "dismissed"; snoozed_until: string | null; notify: boolean;
  bucket: "overdue" | "today" | "upcoming" | "done";
};
export type Notification = {
  id: string; title: string; body: string; read_at: string | null;
};

export type SavingsMonth = {
  month: string; income: string; contributions: string; withdrawals: string; net: string; balance: string;
  savings_rate: string | null;
};
export type LendingMonth = {
  month: string; lent: string; principal_recovered: string; charges_collected: string; collected: string;
  charges_accrued: string;
};

export type InvestmentCategory = "stocks" | "mutual_funds" | "gold" | "fixed_deposits" | "other";
export type Investment = {
  id: string; name: string; category: InvestmentCategory; invested: string; current_value: string;
  profit: string; profit_percent: string; purchased_on: string; notes: string;
  /** When the current value was entered. */
  valued_at: string;
};
export type InvestmentChange = { changed_at: string; invested: string; current_value: string };
export type InvestmentGroup = {
  category: InvestmentCategory; holdings: number; invested: string; current_value: string; profit: string; profit_percent: string;
};
/** The percentage is null when there are no investments. */
export type InvestmentSummary = {
  holdings: number; invested: string; current_value: string; profit: string; profit_percent: string | null;
};

export type IncomeSource = "salary" | "stipend" | "business" | "other";
export type Category = { id: string; name: string; archived: boolean; in_use: boolean };
export type MoneyEntry = {
  kind: "income" | "expense"; id: string; entry_date: string; amount: string; income_source: IncomeSource | null;
  category_id: string | null; category_name: string | null; note: string; recurring: boolean; saved: string | null;
  /** The savings entry an income was recorded with, on one form. Both are edited there. */
  allocation_id: string | null;
};
export type RecurringRule = {
  id: string; kind: "income" | "expense"; amount: string; income_source: IncomeSource | null; category_id: string | null;
  category_name: string | null; description: string; frequency: Exclude<Repeat, "none">; starts_on: string;
  ends_on: string | null; active: boolean; next_on: string | null;
};
export type MoneyMonth = {
  income: string; expenses: string; difference: string; budget: string | null; budget_left: string | null; budget_used: string | null;
};
export type CategoryMonth = { category_id: string; name: string; spent: string; budget: string | null; budget_left: string | null };
export type MoneyTrend = { month: string; income: string; expenses: string };
export type CategorySpending = { category_id: string; name: string; spent: string; share: string };