"use client";

import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { previewLoan, saveBorrower, saveLoan, submitRepayment, uploadDocument, type RepaymentState } from "@/app/actions/lending";
import { BeforeYouLend } from "@/components/planner";
import { Button } from "@/components/ui/button";
import { FormNotice, MoneyField, SelectField, SubmitButton, TextArea, TextField, useFormAction, useFormId } from "@/components/ui/form";
import Link from "@/components/ui/link";
import { Segments } from "@/components/ui/segments";
import { formatDate, type DateFormat } from "@/lib/dates";
import { FREQUENCIES, fromModel, PERIOD, toModel, type ChargeType } from "@/lib/loan-terms";
import { formatMoney } from "@/lib/money";
import type { Borrower, Loan, LoanPreview } from "@/lib/types";

export function BorrowerForm({ borrower, id, then }: { borrower?: Borrower; id: string; then?: "loan" }) {
  const [state, action] = useFormAction(saveBorrower);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="mode" value={borrower ? "edit" : "new"} />
      <input type="hidden" name="id" value={useFormId(id)} />
      {then && <input type="hidden" name="then" value={then} />}
      <TextField label="Name" name="name" maxLength={120} autoComplete="off" defaultValue={v.name ?? borrower?.name} errors={e.name} />
      <TextArea label="Notes (optional)" name="notes" maxLength={2000} defaultValue={v.notes ?? borrower?.notes} errors={e.notes} />
      <SubmitButton className="w-full">{borrower ? "Save changes" : then ? "Save and add loan" : "Add borrower"}</SubmitButton>
    </form>
  );
}

const TYPES = [["fixed", "Fixed amount"], ["percent", "% of principal"]] as const;
const USUAL = {
  daily: { fixed: "100", percent: "1" }, weekly: { fixed: "1000", percent: "10" }, monthly: { fixed: "1000", percent: "40" }, none: { fixed: "", percent: "" },
};

/** What the terms come to, calculated by the database while the form is being filled in. */
function TermsPreview({ rows, period, currency, dateFormat }: { rows: LoanPreview[]; period: string; currency: string; dateFormat: DateFormat }) {
  return (
    <div className="animate-arrive rounded-lg bg-subtle px-4 py-3 text-sm">
      <p><span className="font-medium">{formatMoney(rows[0].per_period, currency)}</span> is added every {period}, always on the original amount.</p>
      <dl className="mt-2 grid grid-cols-3 gap-2 tabular-nums">
        {rows.map((r) => (
          <div key={r.period_no}>
            <dt className="text-xs text-muted">{formatDate(r.charged_on, dateFormat)}</dt>
            <dd className="font-medium">{formatMoney(r.owed, currency)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-muted">What would be owed on those dates if nothing is repaid.</p>
    </div>
  );
}

export function LoanForm({ loan, borrowers = [], borrowerId = "", requestId, today, currency, dateFormat }: {
  loan?: Loan; borrowers?: { id: string; name: string }[]; borrowerId?: string; requestId?: string; today: string;
  currency: string; dateFormat: DateFormat;
}) {
  const [state, action] = useFormAction(saveLoan);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  const start = fromModel(loan?.charge_model ?? "weekly_fixed");
  const [frequency, setFrequency] = useState(start.frequency);
  const [type, setType] = useState<ChargeType>(start.type);
  const model = toModel(frequency, type);
  const formId = useFormId(requestId ?? "");
  const locked = loan?.has_repayments ?? false;

  const form = useRef<HTMLFormElement>(null);
  const [edits, setEdits] = useState(0);
  const [preview, setPreview] = useState<{ model: string; rows: LoanPreview[] } | null>(null);
  const [typed, setTyped] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (locked) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const values = Object.fromEntries([...new FormData(form.current!)].filter((x): x is [string, string] => typeof x[1] === "string"));
      if (!loan) setTyped(values.principal ? values : null);
      const rows = values.principal && model !== "none" ? await previewLoan(values).catch(() => null) : null;
      if (!stale) setPreview(rows?.length ? { model, rows } : null);
    }, 350);
    return () => { stale = true; clearTimeout(timer); };
  }, [edits, model, locked, loan]);

  // The amounts already typed or saved belong to one model. Another one starts from its usual amount.
  const own = v.model === model ? v : undefined;
  const saved = loan?.charge_model === model ? loan : undefined;
  return (
    <form ref={form} action={action} onChange={() => setEdits((n) => n + 1)} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="mode" value={loan ? "edit" : "new"} />
      {loan ? <input type="hidden" name="id" value={loan.id} /> : (
        <>
          <input type="hidden" name="request_id" value={formId} />
          <SelectField label="Borrower" name="borrower_id" defaultValue={v.borrower_id ?? borrowerId} errors={e.borrower_id}>
            <option value="">Choose a person</option>
            {borrowers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </SelectField>
          <Button asChild variant="outline" className="w-full">
            <Link href="/lending/borrowers/new?then=loan"><Plus className="size-4" aria-hidden /> Add a new person</Link>
          </Button>
        </>
      )}
      <input type="hidden" name="model" value={locked ? loan!.charge_model : model} />
      {locked ? (
        <>
          <p className="rounded-lg bg-subtle px-3 py-2 text-sm text-muted">
            The amount, start date and charges are locked because a repayment has been recorded.
          </p>
          <input type="hidden" name="principal" value={loan!.principal} />
          <input type="hidden" name="on" value={loan!.disbursed_on} />
          {loan!.charge_amount && <input type="hidden" name="charge" value={loan!.charge_amount} />}
          {loan!.rate_percent && <input type="hidden" name="rate" value={loan!.rate_percent} />}
        </>
      ) : (
        <>
          <MoneyField label="Amount lent" name="principal" defaultValue={v.principal ?? loan?.principal} errors={e.principal} />
          <TextField label="Date given" name="on" type="date" max={today} defaultValue={v.on ?? loan?.disbursed_on ?? today} errors={e.on} />
          <Segments label="How often is interest added?" value={frequency} options={FREQUENCIES} onChange={setFrequency} />
          {frequency !== "none" && <Segments label="How is it worked out?" value={type} options={TYPES} onChange={setType} />}
          {frequency !== "none" && (model.endsWith("fixed") ? (
            <MoneyField
              key={model} label={`Interest per ${PERIOD[frequency]}`} name="charge" errors={own && e.charge}
              defaultValue={own?.charge ?? saved?.charge_amount ?? USUAL[frequency].fixed}
              hint={`Added after each completed ${frequency === "weekly" ? "7 days" : PERIOD[frequency]}. It doesn't compound. Enter 0 for no interest.`}
            />
          ) : (
            <TextField
              key={model} label={`Percentage per ${PERIOD[frequency]}`} name="rate" inputMode="decimal" autoComplete="off" errors={own && e.rate}
              defaultValue={own?.rate ?? saved?.rate_percent ?? USUAL[frequency].percent}
              hint={`Of the original amount, added after each completed ${frequency === "weekly" ? "7 days" : PERIOD[frequency]}. It doesn't compound. Enter 0 for no interest.`}
            />
          ))}
          <div aria-live="polite" className="empty:hidden">
            {frequency !== "none" && preview?.model === model && <TermsPreview rows={preview.rows} period={PERIOD[frequency]} currency={currency} dateFormat={dateFormat} />}
          </div>
        </>
      )}
      <TextField label="Repayment due date (optional)" name="due" type="date" defaultValue={v.due ?? loan?.due_on ?? ""} errors={e.due} />
      <TextArea label="Notes (optional)" name="notes" maxLength={2000} defaultValue={v.notes ?? loan?.notes} errors={e.notes} />
      {!locked && model !== "none" && (
        <p className="text-sm text-muted">
          Financer records the charges you enter. It doesn&apos;t check whether they&apos;re legal. Lending and
          interest are regulated, and high charges may be unenforceable or prohibited where you live.
        </p>
      )}
      {!loan && <BeforeYouLend values={typed} />}
      <SubmitButton className="w-full">{loan ? "Save changes" : "Create loan"}</SubmitButton>
    </form>
  );
}

type Existing = { id: string; kind: "payment" | "waiver"; amount: string; date: string; note: string };

/** Two steps: review how the money is split, then save it. */
export function RepaymentForm({ loanId, requestId, today, start, lastRepaymentOn, currency, dateFormat, mode, existing }: {
  loanId: string; requestId: string; today: string; start: string; lastRepaymentOn: string | null;
  currency: string; dateFormat: DateFormat; mode: "record" | "replace" | "remove"; existing?: Existing;
}) {
  const [state, run] = useFormAction<RepaymentState>(submitRepayment);
  const [on, setOn] = useState(existing?.date ?? today);
  // Editing any field makes the reviewed split out of date.
  const [editedAfter, setEditedAfter] = useState<RepaymentState | null>(null);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  const backdated = mode === "record" && lastRepaymentOn !== null && on !== "" && on < lastRepaymentOn;
  const action = backdated ? "add" : mode;
  const preview = editedAfter === state ? undefined : state.preview;
  const key = `${mode}-`;
  return (
    <form action={run} onChange={() => setEditedAfter(state)} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="request_id" value={useFormId(requestId)} />
      <input type="hidden" name="loan_id" value={loanId} />
      <input type="hidden" name="action" value={action} />
      {existing && <input type="hidden" name="repayment_id" value={existing.id} />}
      {mode !== "remove" && (
        <>
          <MoneyField id={`${key}amount`} label="Amount" name="amount" defaultValue={v.amount ?? existing?.amount} errors={e.amount} />
          <TextField id={`${key}on`} label="Date" name="on" type="date" min={start} max={today} defaultValue={v.on ?? existing?.date ?? today} onChange={(x) => setOn(x.target.value)} errors={e.on} />
          <SelectField id={`${key}kind`} label="Type" name="kind" defaultValue={v.kind ?? existing?.kind ?? "payment"} errors={e.kind} hint="A waiver reduces the debt but isn't counted as money collected.">
            <option value="payment">Repayment received</option>
            <option value="waiver">Waived (forgiven)</option>
          </SelectField>
          <TextField id={`${key}note`} label="Note (optional)" name="note" maxLength={500} defaultValue={v.note ?? existing?.note} errors={e.note} />
        </>
      )}
      {action !== "record" && (
        <TextField
          id={`${key}reason`} label="Reason for this change" name="reason" maxLength={500} defaultValue={v.reason} errors={e.reason}
          hint={backdated ? "There's a later repayment, so it will be split again. The original stays on record." : "The original stays on record."}
        />
      )}
      {preview && (
        <div className="rounded-lg bg-subtle p-4 text-sm" role="status">
          {preview.warning && <p className="mb-3 flex gap-2.5"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-warning" aria-hidden />{preview.warning}</p>}
          {preview.entries.map((p, i) => (
            <dl key={i} className="mb-3 grid grid-cols-2 gap-x-4 gap-y-1 pb-3 tabular-nums">
              <dt className="font-medium">{p.kind === "waiver" ? "Waiver" : "Repayment"} on {formatDate(p.paid_on, dateFormat)}</dt>
              <dd className="text-right font-medium">{formatMoney(p.amount, currency)}</dd>
              <dt className="text-muted">Towards charges</dt><dd className="text-right">{formatMoney(p.charges_paid, currency)}</dd>
              <dt className="text-muted">Towards principal</dt><dd className="text-right">{formatMoney(p.principal_paid, currency)}</dd>
              <dt className="text-muted">Left after this</dt><dd className="text-right">{formatMoney(p.outstanding_after, currency)}</dd>
            </dl>
          ))}
          <p className="flex justify-between font-medium tabular-nums">
            <span>Owed today</span><span>{formatMoney(preview.outstanding_today, currency)}</span>
          </p>
        </div>
      )}
      {preview ? (
        <SubmitButton key="save" name="intent" value="save" className="w-full" variant={mode === "remove" ? "danger" : "primary"}>
          {mode === "remove" ? "Remove repayment" : mode === "replace" ? "Save correction" : "Record repayment"}
        </SubmitButton>
      ) : (
        <SubmitButton key="review" name="intent" value="review" className="w-full" variant="outline">Review</SubmitButton>
      )}
    </form>
  );
}

export function DocumentForm({ loanId }: { loanId: string }) {
  const [state, action] = useFormAction(uploadDocument);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="loan_id" value={loanId} />
      <TextField label="Add a document" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="h-auto py-2" hint="PDF, JPEG, PNG or WebP, up to 4 MB. Only you can open it." />
      <FormNotice state={state} />
      <SubmitButton variant="outline">Upload</SubmitButton>
    </form>
  );
}
