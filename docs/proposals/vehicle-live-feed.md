# Live car data (TD-00189): what to apply

Built by OTTO: Vehicle, tested on made-up data only. **Applied and deployed Dec 26 by OTTO: Lead (Samuel's OK): migration applied, `vehicle-ingest` v1 live with verify_jwt off.** A WiCAN Pro reader in the car
posts to an Edge Function; Vehicle › Live shows the readings. Until step 1 is done the page says its tables are not there yet.

## Apply (OTTO: Lead)
1. **Migration** `supabase/migrations/20261226000000_vehicle_live_feed.sql`. Only adds: tables `vehicle_feeds`, `vehicle_live`,
   `vehicle_live_minutes`, view `v_vehicle_live`, functions `vehicle_feed_new_key`, `vehicle_feed_ingest`.
2. **Edge Function** `vehicle-ingest` (`index.ts` + `readings.ts`) with **`verify_jwt = false`**: the reader can only send its own
   key as a Bearer token, and the function checks it. No new secrets. *Needs Samuel's OK, like every deploy.*
3. **Merge** the branch and number the build.
4. **Check it live without touching a car:** make the simulated reader's key by calling `vehicle_feed_new_key` with no car while
   signed in as the owner, and run `tools/vehicle-feed-sim.mjs` with the address and key in its environment variables. The rows
   sit under a reader with no car; the database refuses simulated posts for a real car. Afterwards remove that one test reader
   (`vehicle_feeds where simulated`; its own rows go with it).

## The key
Samuel makes it himself in **Vehicle › Live › Reader setup › Make a key**. It is shown once, only on his screen; the database
keeps a hash. A new key stops the old one. Never put a key in chat, code or notes.

## How it works
- **Now:** `vehicle_live`, one row per reader, replaced by every post. **History:** `vehicle_live_minutes`, one row per minute with
  the engine running: 60 rows an hour instead of 1,800 at a post every 2 s. Raw posts are not kept.
- **Old values never look live.** From the firmware (branch `wican-pro`, `components/autopid/autopid.c`): when the car's computer
  stops answering, the reader keeps posting its last values with a new timestamp. So "Live" needs a post in the last 10 s *and* a
  value that changed in the last 30 s (or engine speed 0). Otherwise speed and engine speed are dashes.
- **Field names** are in `readings.ts`. To change one without a deploy, edit that reader's `vehicle_feeds.field_map`. Names OTTO
  doesn't know are still shown, under "Other readings from the car".
- **First post after a start** holds Wi-Fi names, passwords and tokens. Only units and the firmware version are read from it.
- **Check engine:** the standard reading gives the light and how many codes, not the codes themselves.
- The reader does not keep posts it could not send. A gap is left as a gap; distance is not guessed across it.
- Drives from the reader are listed on the Live page only. They are not written to `vehicle_trips` (the reader has no GPS, and the
  same drive is already found from the phone).

## Not known until the reader is in the Jeep
Which readings this car offers and how fast they come; whether tire pressure, odometer, oil and transmission temperature exist at
all; that the reader's own certificate list accepts Supabase's address; the exact wording of its settings pages. The warning limits
(coolant 239 °F, battery 12.0 V running / 11.8 V off, fuel 10%) are typical values, not Jeep's.

## Tests
`node supabase/functions/_tests/vehicle_ingest_test.mjs` (simulated posts → real function → real migration on a throwaway local
Postgres) · `node next/tests/run.mjs vehicle_live` (calculations, and the page at phone, iPad and desktop size).
