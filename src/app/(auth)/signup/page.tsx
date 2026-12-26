import type { Metadata } from "next";
import { SignupForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Create an account" };

export default function SignupPage() {
  return (
    <>
      <h1 className="text-2xl font-medium tracking-tight">Create your account</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Financer is free, and other users can&apos;t see your records.</p>
      <SignupForm />
    </>
  );
}
