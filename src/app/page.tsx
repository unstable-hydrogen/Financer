import { LandingPreview } from "@/components/landing-preview";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";

const FEATURES: [title: string, body: string][] = [
  ["Savings and goals", "Record what you set aside, with or without your income, and see what each goal still needs."],
  ["Lending", "Know exactly what each person owes, with charges and principal kept separate."],
  ["Collections and reminders", "See who should pay you back this week, what is overdue and what else you need to remember."],
  ["Investments", "Keep their values in one place. You enter them yourself, so nothing is linked to your accounts."],
  ["Income and expenses", "Optional. Turn it on for spending, budgets and recurring entries, or leave it out."],
  ["Private", "Nobody else who uses Financer can see your records, including the people you lend to."],
];

export default function LandingPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-page">
      <header className="flex items-center justify-between py-5">
        <Logo />
        <Button asChild variant="ghost"><Link href="/login">Log in</Link></Button>
      </header>
      <main className="flex-1 pb-20 pt-10 sm:pt-16">
        <div className="leaves grid items-center gap-12 lg:min-h-[calc(100svh-9rem)] lg:grid-cols-2 lg:gap-16">
          <div>
            <h1 className="text-4xl leading-[1.06] font-medium tracking-tight text-balance sm:text-5xl xl:text-6xl">
              Know what you&apos;ve saved and who owes you.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-muted">
              Financer tracks savings, goals, money you&apos;ve lent and investments. It&apos;s free, and it never needs your bank details.
            </p>
            <div className="mt-8"><Button asChild className="h-12 px-6 text-base"><Link href="/signup">Create a free account</Link></Button></div>
          </div>
          <LandingPreview />
        </div>
        <dl className="grid content-center gap-x-16 gap-y-16 py-24 sm:grid-cols-2 lg:min-h-svh lg:grid-cols-3 lg:gap-y-28">
          {FEATURES.map(([title, body]) => (
            <div key={title} className="part">
              <dt className="text-2xl font-medium tracking-tight">{title}</dt>
              <dd className="mt-3 text-base leading-7 text-muted">{body}</dd>
            </div>
          ))}
        </dl>
      </main>
    </div>
  );
}
