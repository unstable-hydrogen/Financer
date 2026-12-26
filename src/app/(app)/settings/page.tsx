import type { Metadata } from "next";
import { InstallApp } from "@/components/app-setup";
import { PushToggle } from "@/components/push-toggle";
import { DeleteAccountForm, NotificationsForm, PasswordForm, PreferencesForm } from "@/components/settings-forms";
import { PageHeader } from "@/components/ui/page";
import { requireProfile, requireUser } from "@/lib/auth";
import { timezones } from "@/lib/dates";
import { pushEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Profile & Settings" };

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="part mb-16 grid scroll-mt-20 gap-6 md:grid-cols-[14rem_1fr]">
      <h2 className="font-medium">{title}</h2>
      <div className="max-w-md">{children}</div>
    </section>
  );
}

export default async function SettingsPage() {
  const [user, profile] = await Promise.all([requireUser(), requireProfile()]);
  const push = pushEnv();
  return (
    <>
      <PageHeader title="Profile & Settings" description={<span className="break-all">Signed in as {user.email}</span>} />
      <Section title="Profile and preferences">
        <PreferencesForm profile={profile} timezones={timezones(profile.timezone)} />
      </Section>
      <Section title="Notifications" id="notifications">
        <NotificationsForm profile={profile} />
        {push && <PushToggle publicKey={push.publicKey} />}
      </Section>
      <Section title="Install the app"><InstallApp /></Section>
      <Section title="Password"><PasswordForm /></Section>
      <Section title="Delete account"><DeleteAccountForm /></Section>
    </>
  );
}
