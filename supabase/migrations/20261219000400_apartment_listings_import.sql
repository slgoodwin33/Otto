-- Apartment listings layer (Samuel, Dec 19): he imports or refreshes listings from a GeoJSON file in the
-- app; each point opens price, location, room type, available date and the source link.
-- Additive only: three nullable columns and a unique index. Nothing is renamed or removed.
-- Run AFTER 20261219000100_backup_before_new_otto.sql.
alter table public.apartment_listings
  add column if not exists room_type text,                -- e.g. Studio, 1 bedroom, Room in a shared apartment
  add column if not exists import_key text,               -- the listing's id in the imported file (or its link); a refresh updates the same row
  add column if not exists last_imported_at timestamptz;  -- when a file last included this listing

create unique index if not exists apartment_listings_import_key_uq on public.apartment_listings (import_key);

comment on column public.apartment_listings.room_type is 'Room type from the listing (Studio, 1 bedroom, Room in shared apartment…)';
comment on column public.apartment_listings.import_key is 'Stable id of the listing in an imported GeoJSON file (feature id, listing id or URL). Null for listings added by hand.';
comment on column public.apartment_listings.last_imported_at is 'Last import that included this listing. Older than the latest import = no longer in the file (kept, never deleted).';
