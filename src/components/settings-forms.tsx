"use client";

import { changePassword, deleteAccount, saveNotificationSettings, savePreferences } from "@/app/actions/account";
import { FormNotice, SelectField, SubmitButton, TextField, useFormAction } from "@/components/ui/form";
import type { Profile } from "@/lib/auth";
import { DATE_FORMATS, formatDate } from "@/lib/dates";
import { CURRENCIES } from "@/lib/labels";

export function PreferencesForm({ profile, timezones }: { profile: Profile; timezones: string[] }) {
  const [state, action] = useFormAction(savePreferences);
  const errors = state.fieldErrors ?? {};
  return (
    // Remounts with the saved values, because React resets a form after its action.
    <form key={JSON.stringify(profile)} action={action} className="space-y-4">
      <TextField label="Name" name="display_name" autoComplete="name" defaultValue={profile.display_name} errors={errors.display_name} />
      <SelectField label="Currency" name="currency" defaultValue={profile.currency} hint="Changes the symbol only. Amounts are not converted." errors={errors.currency}>
        {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
      </SelectField>
      <SelectField label="Date format" name="date_format" defaultValue={profile.date_format} errors={errors.date_format}>
        {DATE_FORMATS.map((f) => <option key={f} value={f}>{formatDate("2026-12-25", f)}</option>)}
      </SelectField>
      <SelectField label="Timezone" name="timezone" defaultValue={profile.timezone} hint="Decides when a new day starts for due dates and charges." errors={errors.timezone}>
        {timezones.map((t) => <option key={t}>{t}</option>)}
      </SelectField>
      <SelectField label="Theme" name="theme" defaultValue={profile.theme} errors={errors.theme}>
        <option value="dark">Dark</option>
        <option value="light">Light</option>
        <option value="system">Match device</option>
      </SelectField>
      <div>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" name="expenses_enabled" defaultChecked={profile.expenses_enabled} aria-describedby="expenses-note" className="size-5 accent-primary" />
          Show Income &amp; Expenses
        </label>
        <p id="expenses-note" className="text-sm text-muted">Optional. Recurring entries are only added while this is on, and any missed ones are added when you turn it back on.</p>
      </div>
      <FormNotice state={state} />
      <SubmitButton>Save settings</SubmitButton>
    </form>
  );
}

export function NotificationsForm({ profile }: { profile: Profile }) {
  const [state, action] = useFormAction(saveNotificationSettings);
  const options = [
    ["notify_reminders", "Reminders that are due", profile.notify_reminders],
    ["notify_overdue_loans", "Loans and scheduled collections that are overdue", profile.notify_overdue_loans],
  ] as const;
  return (
    <form key={options.map(([, , on]) => on).join()} action={action} className="space-y-4">
      <p className="text-sm text-muted">Notifications appear inside Financer when you open it.</p>
      <div>
        {options.map(([name, label, on]) => (
          <label key={name} className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" name={name} defaultChecked={on} className="size-5 shrink-0 accent-primary" />
            {label}
          </label>
        ))}
      </div>
      <FormNotice state={state} />
      <SubmitButton>Save notifications</SubmitButton>
    </form>
  );
}

export function PasswordForm() {
  const [state, action] = useFormAction(changePassword);
  return (
    <form action={action} className="space-y-4" noValidate>
      <TextField label="Current password" name="current" type="password" autoComplete="current-password" errors={state.fieldErrors?.current} />
      <TextField label="New password" name="password" id="new-password" type="password" autoComplete="new-password" hint="At least 10 characters." errors={state.fieldErrors?.password} />
      <TextField label="Confirm new password" name="confirm" type="password" autoComplete="new-password" errors={state.fieldErrors?.confirm} />
      <FormNotice state={state} />
      <SubmitButton>Change password</SubmitButton>
    </form>
  );
}

export function DeleteAccountForm() {
  const [state, action] = useFormAction(deleteAccount);
  return (
    <form action={action} className="space-y-4" noValidate>
      <p className="text-sm text-muted">
        This permanently deletes your account, every record and all uploaded documents. It can&apos;t be undone.
      </p>
      <TextField label="Password" name="password" id="delete-password" type="password" autoComplete="current-password" errors={state.fieldErrors?.password} />
      <TextField label="Type DELETE to confirm" name="confirm" id="delete-confirm" autoComplete="off" errors={state.fieldErrors?.confirm} />
      <FormNotice state={state} />
      <SubmitButton variant="danger">Delete my account</SubmitButton>
    </form>
  );
}
