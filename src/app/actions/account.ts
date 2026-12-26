"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { mutateFor } from "@/lib/db";
import { removeFolder } from "@/lib/storage-cleanup";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient, verifyPassword } from "@/lib/supabase/server";
import {
  changePasswordSchema, deleteAccountSchema, fieldErrors, preferencesSchema, type FormState,
} from "@/lib/validation";

export async function savePreferences(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const input = preferencesSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { fieldErrors: fieldErrors(input.error) };

  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update(input.data).eq("id", user.id);
  if (error) return { error: "Your settings couldn't be saved. Please try again." };
  revalidatePath("/", "layout");
  return { message: "Settings saved." };
}

export async function saveNotificationSettings(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ notify_reminders: form.get("notify_reminders") === "on", notify_overdue_loans: form.get("notify_overdue_loans") === "on" })
    .eq("id", user.id);
  if (error) return { error: "Your settings couldn't be saved. Please try again." };
  revalidatePath("/", "layout");
  return { message: "Notification settings saved." };
}

export async function changePassword(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const input = changePasswordSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { fieldErrors: fieldErrors(input.error) };
  const problem = await verifyPassword(user.email, input.data.current);
  if (problem) return { fieldErrors: { current: [problem] } };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: input.data.password });
  if (error) {
    return {
      error:
        error.code === "same_password"
          ? "The new password must be different from the current one."
          : "Your password couldn't be changed. Please try again.",
    };
  }
  await supabase.auth.signOut({ scope: "others" });
  // Whoever was signed in elsewhere must not keep getting the reminders either.
  const { data: devices } = await mutateFor<number>("remove_push_devices", {});
  return {
    // A device that is open elsewhere can keep going until its current session runs out.
    message: `Password changed. Other devices will be signed out within an hour.${devices ? " Turn notifications for when Financer is closed back on where you want them." : ""}`,
  };
}

export async function deleteAccount(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const input = deleteAccountSchema.safeParse(Object.fromEntries(form));
  if (!input.success) return { fieldErrors: fieldErrors(input.error) };
  const problem = await verifyPassword(user.email, input.data.password);
  if (problem) return { fieldErrors: { password: [problem] } };

  const admin = createAdminClient();
  if (!admin) return { error: "Account deletion isn't configured on this site yet." };
  try {
    await removeFolder(admin.storage.from("loan-documents"), user.id);
    // Every table references the user with ON DELETE CASCADE.
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw error;
  } catch (cause) {
    console.error("Account deletion failed", cause instanceof Error ? cause.message : "unknown error");
    return { error: "Your account couldn't be deleted completely. Please try again." };
  }

  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login?notice=deleted");
}
