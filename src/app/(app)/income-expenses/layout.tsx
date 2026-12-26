import { Empty, PageHeader, TextLink } from "@/components/ui/page";
import { requireProfile } from "@/lib/auth";

/** This section is optional, so it stays closed until the user turns it on. */
export default async function MoneyLayout({ children }: { children: React.ReactNode }) {
  if ((await requireProfile()).expenses_enabled) return children;
  return (
    <>
      <PageHeader title="Income & Expenses" />
      <Empty title="This section is off">
        It&apos;s optional, and savings and lending work without it. You can turn it on
        in <TextLink href="/settings">Profile &amp; Settings</TextLink>.
      </Empty>
    </>
  );
}
