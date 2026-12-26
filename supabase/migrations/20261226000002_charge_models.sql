-- More ways to charge for a loan. These have a file of their own because Postgres can't use a new
-- enum value in the transaction that adds it to an existing type.
alter type public.charge_model add value 'daily_fixed';
alter type public.charge_model add value 'daily_percent';
alter type public.charge_model add value 'monthly_fixed';
