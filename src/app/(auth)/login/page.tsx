import type { Metadata } from "next";
import { LoginForm } from "@/components/auth-forms";
import { safeNext } from "@/lib/routes";
import type { FormState } from "@/lib/validation";

export const metadata: Metadata = { title: "Log in" };

const NOTICES: Record<string, FormState> = {
  link: { error: "That link has expired or was already used. If you've just confirmed your email, log in below." },
  deleted: { message: "Your account and all of its data have been deleted." },
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, notice } = await searchParams;
  return (
    <>
      <h1 className="mb-6 text-2xl font-medium tracking-tight">Log in</h1>
      <LoginForm
        next={next ? safeNext(next) : undefined}
        initial={(typeof notice === "string" && Object.hasOwn(NOTICES, notice) && NOTICES[notice]) || {}}
      />
    </>
  );
}
