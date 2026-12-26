"use client";

import { AlertDialog } from "radix-ui";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FormNotice, SubmitButton, useFormAction } from "@/components/ui/form";
import type { FormState } from "@/lib/validation";

/** A button that asks before running a Server Action. */
export function Confirm({ action, fields, trigger, title, children, confirm, danger }: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  fields: Record<string, string>;
  trigger: string; title: string; children: ReactNode; confirm: string; danger?: boolean;
}) {
  const [state, run] = useFormAction(action);
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger asChild>
        <Button variant={danger ? "danger" : "outline"}>{trigger}</Button>
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-20 bg-black/60 backdrop-blur-sm data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-30 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg bg-card p-7 shadow-float data-[state=closed]:animate-dialog-out data-[state=open]:animate-dialog-in">
          <AlertDialog.Title className="font-medium">{title}</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 text-sm text-muted">{children}</div>
          </AlertDialog.Description>
          <form action={run} className="mt-5 space-y-4">
            {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
            <FormNotice state={state} />
            <div className="flex justify-end gap-2">
              <AlertDialog.Cancel asChild><Button type="button" variant="outline">Go back</Button></AlertDialog.Cancel>
              <SubmitButton variant={danger ? "danger" : "primary"}>{confirm}</SubmitButton>
            </div>
          </form>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
