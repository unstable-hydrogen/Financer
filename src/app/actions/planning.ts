"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { mutateFor, read, removeRow, saveRow } from "@/lib/db";
import { addDays, weekday } from "@/lib/dates";
import { date, formValues, id, money as moneyField, optionalMoney, requiredText, text } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import { getLimits } from "@/lib/limits";
import { percentOf, subtractMoney, sumMoney } from "@/lib/money";
import { HIDE_COOKIE, isHidden } from "@/lib/privacy";
import { createClient } from "@/lib/supabase/server";
import type { BorrowerRow, CanLend, ExpectedMoney, Goal, LendingSummary, Loan, MoneyPosition, ProgressSummary, WhatIf } from "@/lib/types";
import { fieldErrors, type FormState } from "@/lib/validation";

const spoken = (iso: string, format: (iso: string) => string) => `${weekday(iso).slice(0, 3)}, ${format(iso)}`;

export type LendAnswer = {
  state: "now" | "later" | "never"; headline: string; detail: string;
  steps: { key: string; name: string; on: string; amount: string }[];
  /** For the person who asked. It says nothing about anyone else or about the balance. */
  reply: string;
};

/** When someone could be given an amount, and what has to come in before that. */
export async function whenCanLend(value: string): Promise<LendAnswer | { error: string }> {
  await requireUser();
  const amount = moneyField.safeParse(value);
  if (!amount.success) return { error: amount.error.issues[0].message };
  const [format, answer, expected] = await Promise.all([
    getFormat(), mutateFor<CanLend[]>("when_can_lend", { p_amount: amount.data }), read<ExpectedMoney>("expected_money"),
  ]);
  if (answer.failure) return { error: answer.failure.error! };
  const [a] = answer.data;
  const [money, asked] = [format.money, format.money(amount.data)];
  const waiting = a.promised === "0.00" ? "" : ` ${money(a.promised)} is kept for the people already waiting.`;
  if (a.ready_on === null) {
    return {
      state: "never", headline: "Not from what is expected", steps: [],
      detail: `You have ${money(a.free)} free, and what is due to come in isn't enough. You'd be ${money(a.missing!)} short.${waiting}`,
      reply: `Sorry, I can't manage ${asked} at the moment.`,
    };
  }
  if (a.ready_on === format.today) {
    return {
      state: "now", headline: `Yes, you can lend ${asked} today`, steps: [],
      detail: `You have ${money(a.free)} free to lend.${waiting}`, reply: `Yes, I can give you ${asked} today.`,
    };
  }
  const on = spoken(a.ready_on, format.date);
  return {
    state: "later", headline: `From ${on}`,
    detail: `You have ${money(a.free)} free today.${waiting} This has to come in first:`,
    steps: expected.filter((e) => e.expected_on <= a.ready_on!).map((e, i) => ({
      key: `${e.loan_id}${i}`, name: e.borrower_name, on: spoken(e.expected_on, format.date), amount: money(Number(e.amount).toFixed(2)),
    })),
    reply: `I can give you ${asked} on ${on}.`,
  };
}

const requestFields = z.object({ id, person: requiredText(120, "Enter a name"), amount: moneyField, note: text(500) });

export async function saveRequest(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = requestFields.safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const { id: requestId, ...row } = input.data;
  const failure = await saveRow("lend_requests", requestId, row, false);
  if (failure) return { ...failure, values };
  revalidatePath("/", "layout");
  return { message: `${row.person} is on the list.` };
}

/** Takes someone off the list, either because they got the money or because they no longer need it. */
export async function closeRequest(form: FormData): Promise<void> {
  await requireUser();
  const input = z.object({ id, status: z.enum(["lent", "declined"]) }).safeParse(formValues(form));
  if (!input.success) return;
  if (input.data.status === "declined") await removeRow("lend_requests", input.data.id);
  else await saveRow("lend_requests", input.data.id, { status: "lent" }, true);
  revalidatePath("/", "layout");
}

export async function saveMargin(form: FormData): Promise<void> {
  const user = await requireUser();
  const days = z.coerce.number().int().min(0).max(30).safeParse(form.get("days"));
  if (!days.success) return;
  const supabase = await createClient();
  await supabase.from("profiles").update({ lend_margin_days: days.data }).eq("id", user.id);
  revalidatePath("/", "layout");
}

const terms = z.object({
  principal: moneyField, model: z.enum(["none", "daily_fixed", "daily_percent", "weekly_fixed", "weekly_percent", "monthly_fixed", "monthly_percent"]),
  charge: optionalMoney.optional(), rate: z.string().trim().regex(/^\d{1,3}(\.\d{1,4})?$/).optional(),
});

async function dateShift(goalId: string | null, t: z.infer<typeof terms>) {
  const [w] = await read<WhatIf>("what_if", { p_goal_id: goalId, p_principal: t.principal, p_model: t.model, p_charge: t.charge ?? null, p_rate: t.rate ?? null });
  return w;
}

export type LoanCheck = { lines: { text: string; warn?: boolean }[] };

/** What to know before lending: is the money there, how much is with one person, what it does for the goal. */
export async function checkLoan(values: Record<string, string>): Promise<LoanCheck | null> {
  await requireUser();
  const t = terms.safeParse(values);
  if (!t.success) return null;
  const on = date.safeParse(values.on).data;
  const due = date.safeParse(values.due).data;
  const { principal, model, charge, rate } = t.data;
  const [format, answer, borrowers, shift, [p], limits, loans, end] = await Promise.all([
    getFormat(), mutateFor<CanLend[]>("when_can_lend", { p_amount: principal }), read<BorrowerRow>("borrowers_overview"), dateShift(null, t.data),
    read<MoneyPosition>("money_position"), getLimits(), read<Loan>("loans_overview"),
    on && due && due >= on ? read<{ interest: string; total: string }>("preview_settlement", { p_principal: principal, p_on: on, p_model: model, p_due: due, p_charge: charge ?? null, p_rate: rate ?? null }) : [],
  ]);
  const { money, date: show } = format;
  const lines: LoanCheck["lines"] = [];
  const person = borrowers.find((b) => b.id === values.borrower_id);
  const left = subtractMoney(p.can_lend, principal);
  if (left !== null) lines.push({ text: `You can lend ${money(p.can_lend)}, and would keep ${money(left)} of it.` });
  else if (answer.data) {
    const [a] = answer.data;
    const kept = [p.in_savings, p.in_reserve, p.for_bills, p.promised].some((x) => x !== "0.00") ? " The rest of your balance is set aside or promised." : "";
    lines.push({ text: `You can only lend ${money(p.can_lend)} now.${kept} ${a.ready_on ? `There should be enough on ${spoken(a.ready_on, show)}.` : "What is expected to come in isn't enough either."}`, warn: true });
  }
  if (p.reserve_wanted !== "0.00") {
    // What is left of the cash after savings, bills and this loan has to cover the reserve.
    const after = subtractMoney(p.cash, sumMoney([p.in_savings, p.for_bills, principal])) ?? "0.00";
    lines.push(subtractMoney(after, p.reserve_wanted) !== null
      ? { text: `Your emergency reserve of ${money(p.reserve_wanted)} stays untouched.` }
      : { text: `Your emergency reserve would drop to ${money(after)}, instead of ${money(p.reserve_wanted)}.`, warn: true });
  }
  if (person) {
    const then = sumMoney([person.outstanding, principal]);
    if (person.outstanding !== "0.00") lines.push({ text: `${person.name} already owes you ${money(person.outstanding)}. It would be ${money(then)}.` });
    if (limits.person && subtractMoney(limits.person, then) === null) lines.push({ text: `That is above your limit of ${money(limits.person)} for one person.`, warn: true });
    if (borrowers.some((b) => b.id !== person.id && b.outstanding !== "0.00")) {
      const share = percentOf(then, sumMoney([...borrowers.map((b) => b.outstanding), principal]));
      lines.push({ text: `${share}% of what you're owed would be with ${person.name}.`, warn: Number(share) >= 50 });
    }
    if (loans.some((l) => l.borrower_id === person.id && l.principal === principal && l.disbursed_on === on)) {
      lines.push({ text: `${person.name} already has a loan of ${money(principal)} from this day. Is this the same one?`, warn: true });
    }
  }
  if (end[0]) lines.push({ text: `On ${show(due!)}, they would owe ${money(end[0].total)}, with ${money(end[0].interest)} of interest.` });
  if (shift.new_reach_on && shift.new_reach_on !== shift.reach_on) {
    lines.push({ text: `Your goals would be reached around ${show(shift.new_reach_on)}${shift.reach_on ? `, instead of ${show(shift.reach_on)}` : ""}.` });
  }
  return { lines };
}

export type WhatIfAnswer = { headline: string; detail: string };

export async function tryWhatIf(goalId: string | null, values: Record<string, string>): Promise<WhatIfAnswer | null> {
  await requireUser();
  const [t, goal] = [terms.safeParse(values), goalId === null ? null : id.safeParse(goalId)];
  if (!t.success || (goal && !goal.success)) return null;
  const [w, { money, date: show }] = await Promise.all([dateShift(goal?.data ?? null, t.data), getFormat()]);
  const adds = `It would add ${money(w.per_period)} every ${{ d: "day", w: "week", m: "month", n: "period" }[t.data.model[0]]}.`;
  if (w.status === "no_goal") return { headline: "No goal yet", detail: `${adds} Create a goal to see what that does for it.` };
  if (w.status === "reached" || w.status === "collect") return { headline: "Already there", detail: "You have enough for this goal without lending more." };
  if (!w.new_reach_on) return { headline: "More than ten years", detail: `${adds} Even then, this goal is far away.` };
  const days = w.reach_on ? Math.round((Date.parse(w.reach_on) - Date.parse(w.new_reach_on)) / 86_400_000) : null;
  const sooner = days === null ? "" : days < 1 ? " That is the same day as now." : ` That is ${days < 60 ? `${days} ${days === 1 ? "day" : "days"}` : days < 730 ? `about ${Math.round(days / 30.44)} months` : `about ${Math.round(days / 365.25)} years`} sooner.`;
  return { headline: show(w.new_reach_on), detail: `${adds}${sooner || " Without it, your loans don't get there."}` };
}

export type Position = { label: string; balance: string; owed: string; interest: string; collected: string; loans: string; sizes: [number, number] };

/** Where the user stood at the end of a day. */
export async function positionOn(value: string): Promise<Position | null> {
  await requireUser();
  const on = date.safeParse(value);
  const { money, today, date: show } = await getFormat();
  if (!on.success || on.data > today) return null;
  const [[p], [l]] = await Promise.all([
    read<ProgressSummary>("progress_summary", { p_goal_id: null, p_today: on.data }), read<LendingSummary>("lending_summary", { p_as_of: on.data }),
  ]);
  const owed = sumMoney([p.lent_out, p.charges_due, p.matured]); // lent, and owed without interest
  return {
    label: spoken(on.data, show), balance: money(p.available), owed: money(owed), interest: money(l.charges_left), collected: money(sumMoney([p.principal_paid, p.interest_paid])),
    loans: String(l.open_loans), sizes: [Number(p.available), Number(owed)],
  };
}

export type Settlement = { total: string; principal: string; interest: string; reply: string };

/** What closes a loan on a day to come, if nothing is paid before then. */
export async function settleOn(loanId: string, value: string): Promise<Settlement | { error: string }> {
  await requireUser();
  const [loan, on] = [id.safeParse(loanId), date.safeParse(value)];
  const { money, today, date: show } = await getFormat();
  if (!loan.success || !on.success) return { error: "Enter a valid date" };
  if (on.data < today) return { error: "Choose today or a later date" };
  if (on.data > addDays(today, 3660)) return { error: "Choose a date within ten years" };
  const [l] = await read<Loan>("loans_overview", { p_loan_id: loan.data, p_as_of: on.data });
  if (!l) return { error: "That loan doesn't exist." };
  return {
    total: money(l.outstanding), principal: money(l.principal_left), interest: money(l.charges_left),
    reply: `To close this on ${show(on.data)}, the amount is ${money(l.outstanding)} (${money(l.principal_left)} + ${money(l.charges_left)} interest).`,
  };
}

/** Shows or hides every amount, on this device only. */
export async function togglePrivacy(): Promise<void> {
  await requireUser();
  const jar = await cookies();
  if (isHidden(jar)) jar.delete(HIDE_COOKIE);
  else jar.set(HIDE_COOKIE, "1", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 31_536_000, secure: process.env.SITE_URL?.startsWith("https://") });
  revalidatePath("/", "layout");
}

export type Found = { key: string; label: string; detail: string; href: string };

/** Everything the search box can open by name. */
export async function searchIndex(): Promise<Found[]> {
  await requireUser();
  const [{ money }, borrowers, loans, owing, goals] = await Promise.all([
    getFormat(), read<BorrowerRow>("borrowers_overview"), read<Loan>("loans_overview"), read<Loan>("loans_overview", { p_owing: true }), read<Goal>("goals_overview"),
  ]);
  return [
    ...owing.filter((o) => o.status !== "closed").map((o) => ({ key: o.id, label: o.borrower_name, detail: `Owing, ${money(o.outstanding)}`, href: `/owing/${o.id}` })),
    ...borrowers.filter((b) => !b.only_owing).map((b) => ({ key: b.id, label: b.name, detail: `Borrower, owes ${money(b.outstanding)}`, href: `/lending/borrowers/${b.id}` })),
    ...loans.filter((l) => l.status !== "closed").flatMap((l) => [
      { key: l.id, label: `${l.borrower_name}: ${money(l.principal)}`, detail: `Loan, ${money(l.outstanding)} owed`, href: `/lending/loans/${l.id}` },
      { key: `${l.id}r`, label: `Repayment from ${l.borrower_name}`, detail: `For the loan of ${money(l.principal)}`, href: `/lending/loans/${l.id}/repay` },
    ]),
    ...goals.map((g) => ({ key: g.id, label: g.name, detail: `Goal, ${g.percent}%`, href: `/goals/${g.id}` })),
  ];
}
