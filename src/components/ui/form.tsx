"use client";

import { LoaderCircle } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useActionState, useState, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FormState } from "@/lib/validation";

/**
 * The id a form was opened with. It stays the same when the page refreshes itself, so sending
 * the form again after a lost connection can't record it twice.
 */
export const useFormId = (id: string) => useState(id)[0];

/**
 * useActionState for our Server Actions. If a request fails altogether, what was typed stays in
 * the form. Without this, the error page would replace it.
 */
export function useFormAction<S extends FormState = FormState>(
  action: (state: S, form: FormData) => Promise<S>, initial: S = {} as S,
) {
  return useActionState<FormState, FormData>(async (state, form) => {
    try {
      return await action(state as S, form);
    } catch (error) {
      unstable_rethrow(error); // Redirects arrive as errors too.
      return {
        error: "This couldn't be sent, but nothing you typed has been lost. Please try again. If it keeps happening, reload the page.",
        values: Object.fromEntries([...form].filter((e): e is [string, string] => typeof e[1] === "string")),
      };
    }
  }, initial) as [S, (form: FormData) => void, boolean];
}

const control =
  "h-11 w-full rounded-t-md border-b border-input bg-subtle px-3.5 text-base transition-colors hover:border-foreground sm:text-sm aria-invalid:border-danger";

function Field({ id, label, hideLabel, hint, errors, children }: {
  id: string; label: string; hideLabel?: boolean; hint?: ReactNode; errors?: string[]; children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={hideLabel ? "sr-only" : "block text-sm font-medium"}>{label}</label>
      {children}
      {errors?.length ? (
        <p id={`${id}-note`} className="text-sm text-danger">{errors[0]}</p>
      ) : hint ? (
        <p id={`${id}-note`} className="text-sm text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

/** hideLabel is for fields whose purpose is clear on screen. Screen readers still announce it. */
type Extra = { label: string; hideLabel?: boolean; name: string; hint?: ReactNode; errors?: string[] };

const describe = (id: string, { errors, hint }: Pick<Extra, "errors" | "hint">) => ({
  "aria-invalid": errors?.length ? true : undefined,
  "aria-describedby": errors?.length || hint ? `${id}-note` : undefined,
});

export function TextField({ label, hideLabel, hint, errors, className, ...props }: Extra & ComponentProps<"input">) {
  const id = props.id ?? props.name;
  return (
    <Field id={id} label={label} hideLabel={hideLabel} hint={hint} errors={errors}>
      <input {...props} id={id} className={cn(control, className)} {...describe(id, { errors, hint })} />
    </Field>
  );
}

export function MoneyField(props: Extra & ComponentProps<"input">) {
  return <TextField inputMode="decimal" autoComplete="off" className="tabular-nums" {...props} />;
}

export function TextArea({ label, hideLabel, hint, errors, className, ...props }: Extra & ComponentProps<"textarea">) {
  const id = props.id ?? props.name;
  return (
    <Field id={id} label={label} hideLabel={hideLabel} hint={hint} errors={errors}>
      <textarea rows={3} {...props} id={id} className={cn(control, "h-auto py-2", className)} {...describe(id, { errors, hint })} />
    </Field>
  );
}

export function SelectField({ label, hideLabel, hint, errors, className, ...props }: Extra & ComponentProps<"select">) {
  const id = props.id ?? props.name;
  return (
    <Field id={id} label={label} hideLabel={hideLabel} hint={hint} errors={errors}>
      {/* Keyed so that a new default is applied when React resets the form after an action. */}
      <select key={String(props.defaultValue)} {...props} id={id} className={cn(control, className)} {...describe(id, { errors, hint })} />
    </Field>
  );
}

/** Choices for a SelectField, from one of the lists in lib/labels. */
export function Options({ labels }: { labels: Record<string, string> }) {
  return Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>);
}

export function SubmitButton({ children, ...props }: ComponentProps<typeof Button>) {
  const { pending, data } = useFormStatus();
  // In a form with several buttons, only the one that was pressed shows progress.
  const busy = pending && (!props.name || data.get(props.name) === props.value);
  return (
    <Button type="submit" disabled={pending} aria-busy={busy} {...props}>
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {children}
    </Button>
  );
}

export function FormNotice({ state }: { state: FormState }) {
  return (
    <div aria-live="polite" className="empty:mb-0">
      {state.error && <p className="rounded-lg bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{state.error}</p>}
      {state.message && <p className="rounded-lg bg-accent px-3.5 py-2.5 text-sm">{state.message}</p>}
    </div>
  );
}
