import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { openNotification, readAllNotifications } from "@/app/actions/reminders";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/form";
import { Empty, PageHeader } from "@/components/ui/page";
import { requireUser } from "@/lib/auth";
import { catchUp } from "@/lib/catch-up";
import { createClient } from "@/lib/supabase/server";
import type { Notification } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  await requireUser();
  await catchUp();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notifications").select("id,title,body,read_at").order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error("Could not load notifications", { cause: error });
  const notifications = data as Notification[];
  return (
    <>
      <PageHeader title="Notifications" description="Reminders that are due and payments that are overdue. They appear when you open Financer.">
        {notifications.some((n) => !n.read_at) && (
          <form action={readAllNotifications}><SubmitButton variant="outline">Mark all as read</SubmitButton></form>
        )}
        <Button asChild variant="outline"><Link href="/settings#notifications">Settings</Link></Button>
      </PageHeader>
      {notifications.length === 0 ? <Empty title="No notifications" /> : (
        <ul>
          {notifications.map((n) => (
            <li key={n.id}>
              <form action={openNotification}>
                <input type="hidden" name="id" value={n.id} />
                <button className="row flex w-full items-start gap-3 py-4 text-left text-sm">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", !n.read_at && "bg-primary")} aria-hidden />
                  <span className="min-w-0">
                    <span className={cn("block break-words", !n.read_at && "font-medium")}>
                      {!n.read_at && <span className="sr-only">Unread: </span>}{n.title}
                    </span>
                    <span className="block text-muted">{n.body}</span>
                  </span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
