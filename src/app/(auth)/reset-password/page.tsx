import type { Metadata } from "next";
import { ResetForm } from "@/components/auth-forms";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage() {
  await requireUser();
  return (
    <>
      <h1 className="mb-6 text-2xl font-medium tracking-tight">Choose a new password</h1>
      <ResetForm />
    </>
  );
}
