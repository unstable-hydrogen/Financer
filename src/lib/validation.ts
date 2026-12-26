import { z } from "zod";
import { DATE_FORMATS } from "@/lib/dates";
import { CURRENCIES } from "@/lib/labels";

export const THEMES = ["system", "light", "dark"] as const;

export type FormState = {
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string[] | undefined>;
  values?: Record<string, string>;
};

const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address"));

const newPassword = z
  .string()
  .min(10, "Use at least 10 characters")
  // bcrypt ignores everything past 72 bytes.
  .refine((v) => new TextEncoder().encode(v).length <= 72, "Use a shorter password");

const displayName = z.string().trim().max(80, "Use 80 characters or fewer");

const confirmed = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object({ ...shape, password: newPassword, confirm: z.string() })
    .refine((v) => (v as { password: string }).password === (v as { confirm: string }).confirm, {
      path: ["confirm"],
      message: "The passwords don't match",
    });

export const loginSchema = z.object({ email, password: z.string().min(1, "Enter your password") });
export const signupSchema = confirmed({ displayName: displayName.min(1, "Enter your name"), email });
export const forgotSchema = z.object({ email });
export const resetSchema = confirmed({});
export const changePasswordSchema = confirmed({ current: z.string().min(1, "Enter your current password") });

export const preferencesSchema = z.object({
  display_name: displayName,
  currency: z.enum(CURRENCIES),
  date_format: z.enum(DATE_FORMATS),
  timezone: z.string().max(64).refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Choose a timezone from the list"),
  theme: z.enum(THEMES),
  expenses_enabled: z.literal("on").optional().transform((v) => v === "on"),
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1, "Enter your password"),
  confirm: z.literal("DELETE", "Type DELETE to confirm"),
});

export function fieldErrors(error: z.ZodError) {
  return z.flattenError(error).fieldErrors as Record<string, string[] | undefined>;
}
