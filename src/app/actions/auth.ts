"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { mutate } from "@/lib/db";
import { siteUrl, supabaseEnv } from "@/lib/env";
import { safeNext } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import {
  fieldErrors, forgotSchema, loginSchema, resetSchema, signupSchema, type FormState,
} from "@/lib/validation";

const UNAVAILABLE: FormState = {
  error: "Accounts aren't available yet: this site hasn't been connected to its database.",
};
const FAILED = "Something went wrong. Please try again in a moment.";
const TOO_MANY = "Too many attempts. Please wait a few minutes and try again.";

const text = (form: FormData, key: string) => String(form.get(key) ?? "");

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const values = { email: text(form, "email") };
  const input = loginSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  if (!supabaseEnv()) return { ...UNAVAILABLE, values };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(input.data);
  if (error) {
    if (error.code === "email_not_confirmed") {
      return { error: "Confirm your email first, using the link we sent you.", values };
    }
    if (error.code === "invalid_credentials") return { error: "Incorrect email or password.", values };
    return { error: error.status === 429 ? TOO_MANY : FAILED, values };
  }
  redirect(safeNext(form.get("next")));
}

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  const values = { email: text(form, "email"), displayName: text(form, "displayName") };
  const input = signupSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  if (!supabaseEnv()) return { ...UNAVAILABLE, values };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: input.data.email,
    password: input.data.password,
    options: {
      data: { display_name: input.data.displayName },
      emailRedirectTo: `${siteUrl()}/auth/confirm`,
    },
  });
  if (error && error.code !== "user_already_exists") {
    if (error.code === "weak_password") {
      return { fieldErrors: { password: ["Choose a stronger password"] }, values };
    }
    return { error: error.status === 429 ? TOO_MANY : FAILED, values };
  }
  if (data.session) redirect("/dashboard");
  // Same answer whether or not the address is registered, so accounts can't be discovered.
  return {
    message: "Check your email for a confirmation link. If you already have an account, log in instead.",
  };
}

export async function forgotPassword(_: FormState, form: FormData): Promise<FormState> {
  const values = { email: text(form, "email") };
  const input = forgotSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  if (!supabaseEnv()) return { ...UNAVAILABLE, values };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(input.data.email, {
    redirectTo: `${siteUrl()}/auth/confirm?next=/reset-password`,
  });
  if (error) return { error: error.status === 429 ? TOO_MANY : FAILED, values };
  return { message: "If that address has an account, a reset link is on its way." };
}

export async function resetPassword(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = resetSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { fieldErrors: fieldErrors(input.error) };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: input.data.password });
  if (error) {
    if (error.code === "same_password") return { error: "Choose a password you haven't used before." };
    if (error.code === "weak_password") return { error: "Choose a stronger password." };
    return { error: FAILED };
  }
  // Anyone who was signed in with the old password loses access, and stops getting reminders.
  await supabase.auth.signOut({ scope: "others" });
  await mutate("remove_push_devices", {});
  redirect("/dashboard");
}

export async function logout() {
  if (supabaseEnv()) {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" });
  }
  redirect("/login");
}
