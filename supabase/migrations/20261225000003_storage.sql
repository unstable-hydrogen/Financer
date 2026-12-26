-- Private bucket for loan documents. Object paths are <user id>/<loan id>/<file>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('loan-documents', 'loan-documents', false, 5242880,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy loan_documents_select on storage.objects for select to authenticated
  using (bucket_id = 'loan-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text);

-- The second folder must be one of the user's own loans (the subquery is under RLS).
create policy loan_documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'loan-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (select 1 from public.loans l
                where l.id::text = (storage.foldername(name))[2]));

create policy loan_documents_delete on storage.objects for delete to authenticated
  using (bucket_id = 'loan-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text);
