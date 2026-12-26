# Financer

A free, multi-user personal finance app for savings, goals, lending, investments and reminders.
Built with Next.js, TypeScript, Tailwind CSS and Supabase.

**Status:** all five phases are built and pass their tests on this computer. It has not yet been
connected to a real Supabase project or deployed. "Going live" below lists what to check then.

## Try it with sample data

No Supabase project needed. Everything stays in this computer's memory and is lost when it stops.

    npm install
    npm run build
    npm run demo

Open http://localhost:3000 and log in as `demo@example.test` with the password `demo1234`. Any other
made-up email with that password starts an empty account. Never deploy the demo.

## Set up with Supabase

1. Install Node.js 24 or later, then run `npm install`.
2. Create a Supabase project for development.
3. Copy `.env.example` to `.env.local` and fill in the three Supabase values from
   **Project Settings > API Keys**. Never commit this file or paste the secret key anywhere else.
4. Create the database, in one of these ways. Stay with the same one for later migrations.
   - Run `npm run db:bundle`. Paste the file it writes into the **SQL Editor** and run it once.
     Later migrations are run there one by one.
   - With the Supabase CLI: `npx supabase link --project-ref <ref>`, then `npx supabase db push`.
5. In **Authentication > URL Configuration**, set the Site URL to `http://localhost:3000` and add
   the redirect URL `http://localhost:3000/**`.
6. In **Authentication**, keep email confirmation on and set the minimum password length to 10.
7. Run `npm run dev` and open http://localhost:3000.

Recommended: point the email templates straight at the app, so the links also work when they are
opened on a different device from the one used to sign up.

- Confirm signup: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`
- Reset password: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`

## Going live

Dashboards and free-plan limits change, so check the providers' current pages as you go.

1. **Supabase.** Create a second project for the live site, in the region closest to your users
   (Mumbai for India). Repeat steps 4 to 6 with the live address in place of localhost.
2. **Email.** Supabase's built-in email is only for testing. It sends a few messages an hour, to
   members of your own team. Add your own email provider under **Authentication > SMTP Settings**,
   or nobody else will get their confirmation link.
3. **Limits.** Logins reach Supabase from the server, so all users share its limits per address.
   Raise them under **Authentication > Rate Limits**.
4. **Keys.** Under **Project Settings > JWT Keys**, use an asymmetric signing key. The app can then
   check sessions by itself instead of asking Supabase on every page view. In return, a device that
   is signed out from elsewhere can keep going until its session runs out, an hour at most.
5. **Vercel.** Import the GitHub repository and add these variables, for Production only:
   `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and `SITE_URL` with the
   site's `https://` address. In the function settings, choose the region closest to the database.
6. **Check it**, with two real email addresses:
   - Sign up, confirm by email, reset the password and log in.
   - Add a loan with a document as the first person. Open its address as the second, who must get
     "Page not found".
   - Try to delete a borrower who has a loan, and an expense category that is in use. Both must be
     refused with a clear message.
   - Install the app on a phone, then delete one of the accounts.
7. **Backups.** Check what your Supabase plan includes. Free projects have had no automatic
   backups, and were paused after a week without use.

Before inviting the public, also consider a privacy policy (people will store other people's
names and phone numbers), and a CAPTCHA on sign-up, which this app doesn't have yet.

## Push notifications

Optional. Until this is set up, the option is hidden and notifications only appear inside the app.

1. Run `npx web-push generate-vapid-keys` and set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.
   After changing them later, everyone has to turn push on again.
2. Set `CRON_SECRET` to a long random text.
3. Have something call `/api/push` every five minutes. With Supabase, enable the `pg_cron` and
   `pg_net` extensions, then run this in the SQL Editor:

       select vault.create_secret('the value of CRON_SECRET', 'cron_secret');
       select cron.schedule('financer-push', '*/5 * * * *', $$
         select net.http_post(
           url := 'https://YOUR-SITE/api/push',
           headers := jsonb_build_object('Authorization', 'Bearer ' ||
             (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
           timeout_milliseconds := 60000)
       $$);

4. In Financer, open **Profile & Settings > Notifications** and turn it on. A first message
   confirms that it works on that device. iPhones and iPads need the app to be installed first.

The tests cover everything up to handing the encrypted message to the browser maker's service, and
showing it once it arrives. Delivery through Google, Apple, Mozilla or Microsoft, and the SQL above,
have not been tested. Try them on your own phone before telling users about it.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm test` | Unit and database tests, on an in-memory Postgres |
| `npm run test:e2e` | Browser tests in Microsoft Edge (run `npm run build` first). Uses the real migrations, with imitations of Supabase Auth, Storage and REST. Never contacts a real service |
| `npm run lint` / `npm run typecheck` | Static checks |
| `npm run demo` | The last build with sample data, described above |
| `npm run db:bundle` | Joins the migrations into one file for the SQL Editor |

## How data is protected

- Every table has Row Level Security. `tests/db/isolation.test.ts` fails if a new table lacks it,
  and `tests/e2e/security.spec.ts` fails if a new page isn't tried with another user's record.
- Links between tables include the owner's id, so a record can't reference another user's.
- Savings and ledger tables are read-only to users. Only database functions write to them.
- Ledger entries can't be edited or deleted. A correction voids the old entry, which stays visible.
- All Supabase calls run on the server. No Supabase key is sent to the browser.
- `SUPABASE_SECRET_KEY` bypasses these rules. It is used only to delete accounts and, if push is set
  up, to collect the messages to send.
- The installed app keeps no records on the device. It stores only a page that says it is offline.
- Push messages are encrypted for the device that receives them. They never include loan amounts,
  and an overdue payment doesn't say whose it is, because they can show on a locked screen.

Whoever administers the Supabase project can still read its database directly.

## Lost connections

While a page is offline, anything it tries to send is held back and sent when the connection
returns. This uses the experimental `useOffline` setting of Next.js. Sending something twice is
harmless: forms that add a record carry an id, and the database records each id once.

## How lending is calculated

- The rules live only in the database: `20261226000003_loan_terms.sql` for terms, and
  `20261225000005_lending_functions.sql` for repayments. Previews run
  the same code as saving, then undo it.
- A period that ends on the repayment date counts as completed.
- Months are counted from the original date: 31 Jan, 28/29 Feb, 31 Mar, 30 Apr.
- Charges can be daily, weekly or monthly, and either a fixed amount or a percentage of the
  original principal. None of them compounds.
- Repayments pay charges first, then principal. Overpayments are refused.
- `tests/helpers/random-loans.ts` checks 1,000 random loan histories against a separate model.
  Set `TEST_SEED` to try different ones.

## Available balance and projected goal date

Both come from `20261226000004_progress.sql` and `20261226000007_due_date_assets.sql`, which use the lending functions above.

- Available balance = income + savings added directly + repayments received - expenses - money lent
  - investments bought. It is worked out from records, not from a bank.
- Nobody can lend money they don't have. If the records alone would go below zero, the difference
  is shown as "Money you had before".
- Actual progress = available balance + principal still lent out + interest owed on loans that have reached
  their due date. This is what goals and the graph count. Before that, interest counts once it is paid.
- Total collected = principal and interest received. Total assets = principal still lent out + all
  interest until today, due or not. These are the bars on the dashboard.
- Projected = actual + interest owed today + interest that active loans will still add. It assumes
  that nobody repays early. A loan stops adding interest on its due date, unless that has passed.
- `tests/db/progress.test.ts` checks this against a separate day-by-day model.

## Owing

Money owed without interest is stored as a loan with `is_owing` set, which can never have charges.
It uses the same repayment and correction code. Functions about lending leave it out.

## Planning

`20261226000008_planning.sql` has the calculations. `tests/db/planning.test.ts` checks them.

- Free to lend = total balance - what is set aside as savings.
- "When can I lend?" adds expected payments in date order. Only loans with a due date and scheduled
  collections count, and late payments don't. People on the waiting list come first, in the order
  they asked. The extra days from the Plan page are added to every date that depends on others.
- "What if" assumes a loan given today without a due date. What was lent is the user's own money, so
  only its interest brings a goal closer.
- Due dates kept: a loan counts once it has been repaid or its date has passed. Changing a due date
  changes the result, because only the current one is known.
- What a loan earned a month = interest received / the principal that was out, day by day.
- The time machine uses the records as they are now, including later corrections.

Privacy mode replaces every amount on the server, so hidden amounts aren't in the page at all.
Forms for changing a record still show its amounts, and so does text the user wrote.

Keys: Ctrl+K or / searches, N adds a loan, R a repayment, P hides amounts, F shows the goal graph
on the full screen, and the left and right arrows turn to the next page in the menu.

## Savings rate, income and budgets

- Savings rate = savings linked to an income ÷ all recorded income. Savings added directly don't count.
- Income can be recorded on its own and saved from later. It lowers the rate until then.
- In monthly views, savings linked to an income count in the month the income arrived.
- A budget applies from the month it is set until it is changed. Earlier months keep their own.
- Recurring entries are added when the user opens the app, never for dates before the entry was
  created. They wait while Income & Expenses is turned off.

## Goal status

A goal is "on track" while its balance is within 5% of the target from a straight line between
the start and target dates. Average pace appears after 7 days and ignores the starting amount.

## Design

- Neutral charcoal (or off-white) and one brass accent. Red and green only say that something is
  overdue or on track.
- No boxes around sections. Space, alignment and type separate them. Only things that float, such
  as dialogs and tooltips, have a surface of their own.
- All colors are at the top of `src/app/globals.css`. Chart tones alternate between light and dark,
  so neighbours differ without relying on hue.
- Motion has three rules, all in `src/components/motion.tsx` and `globals.css`. Pages turn like the
  faces of one cube, in the order of the menu, and records tip forward. Within a page, the scroll
  position itself drives the fades. Graphs draw themselves once they are on screen.
- It uses the browser's own view transitions and scroll timelines. Where those are missing, or the
  device asks for less motion, pages simply change and everything is visible.
- The solid bars on the dashboard are plain CSS 3D (`.solid`), without a 3D library.

## Credits

The goal graph uses TradingView Lightweight Charts™, Copyright (c) TradingView, Inc.,
https://www.tradingview.com/, under the Apache License 2.0. Keep the link below the graph: the
license asks for it.

## Legal note

Lending charges are rules the user chooses to record. Financer does not check whether they are
lawful. Moneylending and interest are regulated, so take legal advice before relying on them.
