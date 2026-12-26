import { NextResponse } from "next/server";
import { siteUrl, supabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

/** Clears a session whose account no longer exists. */
export async function GET() {
  if (supabaseEnv()) {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" });
  }
  return NextResponse.redirect(`${siteUrl()}/login`, 303);
}
