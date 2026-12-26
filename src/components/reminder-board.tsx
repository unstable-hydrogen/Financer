"use client";

import { Circle, Ellipsis } from "lucide-react";
import Link from "@/components/ui/link";
import { DropdownMenu } from "radix-ui";
import { startTransition } from "react";
import { actOnReminder } from "@/app/actions/reminders";
import { Button } from "@/components/ui/button";
import { FormNotice, useFormAction } from "@/components/ui/form";
import { Badge, Panel, TextLink } from "@/components/ui/page";

/** A reminder with its text already formatted for the user. */
export type ReminderItem = {
  id: string; dueOn: string; title: string; description: string; when: string; high: boolean; canSnooze: boolean;
  loan: { href: string; label: string } | null;
};
export type ReminderGroup = { title: string; items: ReminderItem[] };

const item = "flex min-h-10 cursor-pointer items-center rounded-md px-3 text-sm outline-none data-highlighted:bg-subtle";

export function ReminderBoard({ groups, done }: { groups: ReminderGroup[]; done: ReminderItem[] }) {
  const [state, run, busy] = useFormAction(actOnReminder);
  const act = (reminder: ReminderItem, what: string) => {
    const form = new FormData();
    form.set("id", reminder.id);
    form.set("due_on", reminder.dueOn);
    form.set("do", what);
    startTransition(() => run(form));
  };
  return (
    <>
      <div className="has-[p]:mb-4"><FormNotice state={state} /></div>
      {groups.map((group) => (
        <Panel key={group.title} title={`${group.title} (${group.items.length})`}>
          <ul>
            {group.items.map((r) => (
              <li key={r.id} className="flex items-start gap-1 py-2 first:pt-0 last:pb-0">
                <Button variant="ghost" size="icon" className="-ml-3 text-muted" disabled={busy} onClick={() => act(r, "complete")} aria-label={`Complete: ${r.title}`}>
                  <Circle className="size-5" aria-hidden />
                </Button>
                <div className="min-w-0 flex-1 py-1.5 text-sm">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="min-w-0 font-medium break-words">{r.title}</span>
                    {r.high && <Badge tone="bad">High priority</Badge>}
                  </p>
                  <p className="text-muted">{r.when}</p>
                  {r.description && <p className="mt-1 whitespace-pre-wrap break-words">{r.description}</p>}
                  {r.loan && (
                    <p className="flex flex-wrap gap-x-4 [&>a]:py-1">
                      <TextLink href={r.loan.href}>{r.loan.label}</TextLink>
                      <TextLink href={`${r.loan.href}/repay`}>Record repayment</TextLink>
                    </p>
                  )}
                </div>
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <Button variant="ghost" size="icon" className="text-muted" disabled={busy} aria-label={`More for ${r.title}`}>
                      <Ellipsis className="size-5" aria-hidden />
                    </Button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content align="end" className="z-20 min-w-48 origin-top-right data-[state=closed]:animate-dialog-out data-[state=open]:animate-dialog-in rounded-lg bg-card p-1 shadow-float">
                      {r.canSnooze && (
                        <>
                          <DropdownMenu.Item className={item} onSelect={() => act(r, "hour")}>Snooze for 1 hour</DropdownMenu.Item>
                          <DropdownMenu.Item className={item} onSelect={() => act(r, "tomorrow")}>Snooze until tomorrow</DropdownMenu.Item>
                          <DropdownMenu.Item className={item} onSelect={() => act(r, "week")}>Snooze for a week</DropdownMenu.Item>
                          <DropdownMenu.Separator className="my-2" />
                        </>
                      )}
                      <DropdownMenu.Item className={item} asChild><Link href={`/reminders/${r.id}`}>Edit</Link></DropdownMenu.Item>
                      <DropdownMenu.Item className={item} onSelect={() => act(r, "dismiss")}>Dismiss</DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
      {done.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">Done</summary>
          <ul className="mt-3 text-sm">
            {done.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-4 py-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.title}</p>
                  <p className="text-muted">{r.when}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button variant="ghost" disabled={busy} onClick={() => act(r, "reopen")} aria-label={`Reopen: ${r.title}`}>Reopen</Button>
                  <Button asChild variant="ghost"><Link href={`/reminders/${r.id}`} aria-label={`Edit: ${r.title}`}>Edit</Link></Button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
