# Design decisions

How the app behaves where more than one answer would have made sense.

## Savings and goals

- Only active goals can receive money. Dates can't be in the future.
- A withdrawal is checked against what that goal held on that date.
- Deleting savings that were entered together with an income deletes that income too.
- A goal is "on track" within 5% of a straight line from start to finish. Average pace appears
  after 7 days.

## Lending and collections

- A loan with recorded repayments can't be deleted.
- A repayment moved to another day goes after the ones already on that day.
- Documents can be PDF, JPEG, PNG or WebP, up to 4 MB each and 10 per loan.
- A repayment fills the earliest scheduled amount first. Repayments from before an amount was
  scheduled don't count towards it.
- An amount can't be scheduled after the loan's due date.
- Weeks start on Monday.

## Available balance, progress and the projected goal date

- The available balance is worked out from records. If more was lent or spent than was recorded as
  income, the difference counts as money you already had.
- "Total assets" is the money out on loans: principal left and interest until today. Goals count
  something else: your balance, that principal, and interest only once a loan is due or it is paid.
- Money withdrawn from savings still counts as available until it is recorded as spent.
- Investments count as money moved out. They are not part of the progress towards a goal.
- Progress towards one goal leaves out what is set aside for other goals. "All goals" adds up every
  active goal.
- Goal progress on the dashboard counts all your money. The Goals page counts only what was set
  aside for that goal, so the two percentages differ.
- The projection assumes no early repayments. A loan stops adding interest on its due date, but an
  overdue loan goes on. Goals more than ten years away get no date.
- From its due date on, a loan counts as an asset with all of its interest, even if it hasn't been
  paid. The available balance still counts only money received.
- Borrowers no longer have a phone number or address. The database columns are still there, unused.

## Owing

- For people who owe money without interest. It is left out of everything about lending.
- It counts in the balance, assets, goals, calendar and "When can I lend?", because the money is out.
- Typing 0 as a loan's interest makes it a loan without charges.

## Safety

- What can be lent = balance - savings - emergency reserve - recurring bills of the next 30 days -
  what is promised to people who are waiting.
- If there isn't enough cash for all of that, it is divided in this order: savings, reserve, bills,
  promises.
- Limits warn. They never stop a loan.
- A borrower gets a verdict only after three loans that were repaid or fell due.
- Checks only report. Accepting a finding hides it until another record joins it.

## Planning

- Money set aside as savings, late payments and loans without a date aren't counted as free to lend.
- The waiting list is first come, first served.
- The reply to copy never names another borrower or the balance.
- The app warns when half or more of what is owed is with one person. It never stops a loan.
- Privacy mode is kept per device. The single-key shortcuts can be turned off in the search box.

## Reminders and notifications

- A reminder without a time is due from the start of its day.
- Completing a repeating reminder keeps a completed copy and moves on to its next future date,
  skipping missed ones.
- Snoozing lasts an hour, until 9 am tomorrow, or until 9 am in a week. It is offered once a
  reminder is due.
- Notifications inside the app appear when it is opened, and clear once dealt with.
- If push notifications are set up:
  - reminders without a time, and overdue payments, arrive at 9 am
  - an overdue payment doesn't say whose it is, because it may show on a locked screen
  - logging out turns push off on that device, and changing the password turns it off everywhere

## Investments, income and expenses

- An empty current value means the same as the amount invested.
- A monthly budget continues until it is changed.
- Income recorded on its own lowers the savings rate straight away, and can be saved from later.
- A month's savings rate belongs to the month the income arrived, even if it was saved later.
- Income can't be deleted while part of it is in savings.
- Recurring entries start today or later and are added when the app is opened. They wait while the
  section is turned off, and missed ones are added when it is turned back on.
- A category that has been used can be archived, but not deleted.

## Accounts

- Passwords need at least 10 characters.
- After a password change, other devices are signed out within an hour.
- Sending the same form twice records it once. If the reply was lost and the form was changed
  before sending it again, savings, income, goals, loans and repayments ask for a new form. For
  everything else, the last version wins.
