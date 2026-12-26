"use client";

import Link from "@/components/ui/link";
import { forgotPassword, login, resetPassword, signup } from "@/app/actions/auth";
import { FormNotice, SubmitButton, TextField, useFormAction } from "@/components/ui/form";
import type { FormState } from "@/lib/validation";

const link = "font-medium underline decoration-primary/60 underline-offset-4 transition-colors hover:decoration-primary";
const PASSWORD_HINT = "At least 10 characters.";

export function LoginForm({ next, initial }: { next?: string; initial: FormState }) {
  const [state, action] = useFormAction(login, initial);
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      {next && <input type="hidden" name="next" value={next} />}
      <TextField label="Email" name="email" type="email" autoComplete="email" defaultValue={state.values?.email} errors={state.fieldErrors?.email} />
      <TextField label="Password" name="password" type="password" autoComplete="current-password" errors={state.fieldErrors?.password} />
      <SubmitButton className="w-full">Log in</SubmitButton>
      <p className="flex justify-between text-sm">
        <Link href="/forgot-password" className={link}>Forgot password?</Link>
        <Link href="/signup" className={link}>Create an account</Link>
      </p>
    </form>
  );
}

export function SignupForm() {
  const [state, action] = useFormAction(signup);
  if (state.message) return <FormNotice state={state} />;
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <TextField label="Name" name="displayName" autoComplete="name" defaultValue={state.values?.displayName} errors={state.fieldErrors?.displayName} />
      <TextField label="Email" name="email" type="email" autoComplete="email" defaultValue={state.values?.email} errors={state.fieldErrors?.email} />
      <TextField label="Password" name="password" type="password" autoComplete="new-password" hint={PASSWORD_HINT} errors={state.fieldErrors?.password} />
      <TextField label="Confirm password" name="confirm" type="password" autoComplete="new-password" errors={state.fieldErrors?.confirm} />
      <SubmitButton className="w-full">Create account</SubmitButton>
      <p className="text-sm text-muted">
        Already registered? <Link href="/login" className={link}>Log in</Link>
      </p>
    </form>
  );
}

export function ForgotForm() {
  const [state, action] = useFormAction(forgotPassword);
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <TextField label="Email" name="email" type="email" autoComplete="email" defaultValue={state.values?.email} errors={state.fieldErrors?.email} />
      <SubmitButton className="w-full">Send reset link</SubmitButton>
      <p className="text-sm"><Link href="/login" className={link}>Back to log in</Link></p>
    </form>
  );
}

export function ResetForm() {
  const [state, action] = useFormAction(resetPassword);
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <TextField label="New password" name="password" type="password" autoComplete="new-password" hint={PASSWORD_HINT} errors={state.fieldErrors?.password} />
      <TextField label="Confirm new password" name="confirm" type="password" autoComplete="new-password" errors={state.fieldErrors?.confirm} />
      <SubmitButton className="w-full">Save password</SubmitButton>
    </form>
  );
}
