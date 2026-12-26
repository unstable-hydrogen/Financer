-- New accounts start in the dark theme. Light, and matching the device, are still in Settings.
alter table public.profiles alter column theme set default 'dark';
