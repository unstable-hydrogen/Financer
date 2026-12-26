import "server-only";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { read } from "@/lib/db";
import { id as idField } from "@/lib/fields";
import type { Investment } from "@/lib/types";

/** Loads one of the user's investments, or shows the not-found page. */
export async function getInvestment(rawId: string): Promise<Investment> {
  await requireUser();
  const id = idField.safeParse(rawId);
  if (!id.success) notFound();
  const [investment] = await read<Investment>("investments_overview", { p_id: id.data });
  if (!investment) notFound();
  return investment;
}
