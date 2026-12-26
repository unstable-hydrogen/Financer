import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { id as idField } from "@/lib/fields";
import { createClient } from "@/lib/supabase/server";

/** Sends the owner to a download link that expires after a minute. */
export async function GET(_: Request, { params }: RouteContext<"/lending/documents/[id]">) {
  await requireUser();
  const id = idField.safeParse((await params).id);
  if (!id.success) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data } = await supabase.from("loan_documents").select("storage_path,file_name").eq("id", id.data).maybeSingle();
  if (!data) return new NextResponse("Not found", { status: 404 });
  const { data: signed, error } = await supabase.storage
    .from("loan-documents")
    .createSignedUrl(data.storage_path, 60, { download: data.file_name });
  if (error) return new NextResponse("The document couldn't be opened. Please try again.", { status: 502 });
  const response = NextResponse.redirect(signed.signedUrl, 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
