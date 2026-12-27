# Parcels I visit (TD-00193)

Samuel, Dec 27: "I'd love to have a parcels layer that just shows the parcels I travel to".

Status: **draft, waiting for Samuel's yes** on the database change (draft `docs/proposals/visited-parcels.sql` (moves to `supabase/migrations/20261227000000_visited_parcels.sql` when applied), tested twice on a throwaway Postgres 16 + PostGIS with ZZ data; not applied).

## What his data holds today (checked Dec 27)
- `visits`: 57 rows, all `source = detected`: 31 confirmed, 22 suggested, 4 declined. 53 of them (not declined) have coordinates, at 24 spots on a ~100 m grid.
- 2 visits are in New Hampshire; the rest, including one in western Massachusetts, are in Massachusetts.
- Visits run Oct 10 to Nov 27, 2026, then stop, because OwnTracks stopped (TD-00069 replaces it). The layer fills in again as new visits arrive.

## Design
- **Only visited parcels are stored, once each** (`parcels`, unique on service + parcel id). Visit count, confirmed count, first and last visit are **computed** in `v_parcels_visited` from `visits`, never copied.
- **Matching happens in the database.** `v_visit_parcels` gives each visit (declined ones left out) the smallest parcel its point falls in. If he corrected the visit, `visits.parcel_id` wins.
- **Stops, not drive-bys:** only `visits` (stays the detector found) count, not every `location_points` fix.
- **Fetching (in his browser, no Edge Function):** when the layer is on, OTTO finds visits with no parcel yet. It snaps each to a ~500 m square, asks the public service for the parcels touching that square, and keeps only those a visit falls in.
  - Services: MassGIS L3 parcels for Massachusetts, NH GRANIT parcel mosaic for New Hampshire.
  - **What the services see:** the squares he has been in (about 500 m on a side), not his exact points, times or visit count.
  - A square that found nothing is not asked again for 30 days.
- **Map:** polygons shaded by number of visits (the usual graduated ramp). Tapping one shows its address, town, use and visits, with the list of visits there.
- **Wrong parcel** (GPS on the neighbour's lot): from a visit, "Wrong parcel?" shows the parcels next to it. Tapping one sets `visits.parcel_id`, and "Back to automatic" clears it.
- **Owner names are left out**: they are other people's names, and nothing here needs them.

## Not verified yet
This container cannot reach either service. The services' field names (address, town, use code, lot size, parcel id) are read by a list of likely names, with every field kept in `properties`. They get checked on his phone the first time it runs.

## Database change (additive only)
- P1 table `parcels` (RLS owner policy copied from zones'; in `change_log`).
- P2 column `visits.parcel_id`, nullable (a correction only).
- P3 views `v_visit_parcels`, `v_parcels_visited` (security_invoker).
- P4 a `layer_sources` row `parcels`, "Parcels I visit", in Places.

Nothing is dropped, renamed or deleted.
