import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { siteUrl, supabaseEnv } from "@/lib/env";
import { safeNext } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";

const TYPES: EmailOtpType[] = ["signup", "email", "recovery", "email_change"];

/** Landing point for links in confirmation and password-reset emails. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = TYPES.find((t) => t === params.get("type"));
  const code = params.get("code");

  let ok = false;
  if (supabaseEnv()) {
    const supabase = await createClient();
    if (tokenHash && type) {
      ok = !(await supabase.auth.verifyOtp({ token_hash: tokenHash, type })).error;
    } else if (code) {
      ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
    }
  }

  const next = type === "recovery" ? "/reset-password" : safeNext(params.get("next"));
  return NextResponse.redirect(`${siteUrl()}${ok ? next : "/login?notice=link"}`, 303);
}
