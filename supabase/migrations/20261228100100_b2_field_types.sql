-- Samuel's yes, Dec 28 ("yes, add all six, as designed in docs/proposals/layers-libraries-editing.md … Delete and drop nothing").
-- Additive only: nothing is dropped, renamed or deleted.
-- B2. Field types like ArcGIS Pro / OpenGov: date and time, and a lookup tied to a library (stores the code, shows the label).
-- The type check is widened (the old list is kept whole, two types added); choice stays for the 7 fields until each becomes a library.

alter table public.fields drop constraint if exists fields_type_check;
alter table public.fields add constraint fields_type_check check (type in ('text', 'note', 'int', 'num', 'year', 'date', 'datetime',
  'bool', 'choice', 'lookup', 'usd', 'cents', 'url', 'email', 'phone', 'list', 'records', 'record', 'photo', 'file', 'location', 'calc'));
alter table public.fields add column if not exists library_id bigint references public.libraries (id);
alter table public.fields drop constraint if exists fields_lookup_library;
alter table public.fields add constraint fields_lookup_library check (type <> 'lookup' or library_id is not null);
