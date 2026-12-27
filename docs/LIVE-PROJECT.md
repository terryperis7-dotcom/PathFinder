# The live Supabase project, as it stands

This is the state of the PathFinder Supabase project as it was left after the
console work of 27 December, so nobody re-runs a file that would undo it.

**Applied**

| Thing | Where it came from |
| --- | --- |
| every function matches the files in this repo (checked function by function) | the v33–v39 migrations |
| `platform_settings` — the 10% commission row, `pf_set_my_rate()` | `supabase/extras/20261119090600_platform_settings.sql` (this repo has it; it was applied as-is plus `notify pgrst, 'reload schema'`) |
| the session board and chat views | `20261119121500_session_board.sql` |
| `tutor_profiles` row for one tutor, `rate_kes = 450`, no checks recorded | a data fix for that one account — **not** a repo file, and not reversible from here |
| `tutor_directory` updated in place: the app's columns (`tutor_id`, `county`, `verified`, …) **plus** the original `id`, verified-only, signed-in-only, `slots` as separate `day`/`band` | recorded by Supabase as `20261227110053_tutor_directory_add_app_columns.sql` |
| message insert blocked for browsers; lesson rows read-only; payments not writable | the moderation and lesson files |

**Deliberately not in this repo**

- The 27 Dec `20261227110053_tutor_directory_add_app_columns.sql` is **not** here,
  because this repo already produces that view from two places:
  `supabase/schema.sql` and `20261119120000_tutor_directory.sql`. Both define the
  same shape the live database now has (`id` first, then the app's columns,
  verified-only, granted to `authenticated` only, `slots` as jsonb `{day, band}`).
  **Do not keep two definitions of one view in the same folder**: if that file is
  also in the repo, make it a `drop view if exists … cascade; create view …`, or a
  re-run will fail with `cannot change name of view column` when the two orders
  differ. One of them has to go.
- `verify.sql` will no longer report the booking-status line as `MISSING`: this
  repo's copy asks the `bookings_status_check` constraint instead of an enum the
  database no longer uses. The live warning came from the older copy of the file.

**Missing from this repo, present in the live project**

Supabase's migration history also records four names with no file in this repo:
`owner_admin_and_guards`, `safeguarding_v1`, `safeguarding_scan_fix`,
`tutor_directory_and_retention`. `owner_admin_and_guards` is here under another
name (`20261227134236_restore_owner_guard_and_message_rule.sql`, the owner account
and `guard_profile`). The other three are **not**. A database rebuilt from this
repo alone would be missing whatever they added. Pull them before trusting a
rebuild:

```
supabase db pull            # writes the live schema into supabase/migrations/
```

then read what it writes and keep the four as named files in this folder.

**What the app needs from all this**

1. The directory is `authenticated`-only, so every read carries the signed-in
   token (`tutorDirectoryLoad` in `assets/js/supabase.js`). A 401/403 says "sign in
   again", not "connection problem".
2. The directory lists verified tutors only, so `pf_record_check()` (or an admin
   ticking the four checks in the console) is what puts a tutor in front of
   learners. `v_tutor_listing` says why somebody is not there yet.
3. The commission lives in two places on purpose for now: `platform_settings` in
   the database (the server's copy, unread) and `S.commission` in the browser
   (0.1, what the app uses). Wiring them is a separate change.
