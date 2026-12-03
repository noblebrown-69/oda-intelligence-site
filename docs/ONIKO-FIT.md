# Oniko Fit

Novice workout logger for the member. Lives on odaintelligence.com behind a WordPress login, because she is not on Tailscale. Plugin: `plugin/oniko-fit/`. the home server side: `server/oniko-fit-pull.py`.

## Program

| | Gym (5x5, StrongLifts style) | Home (Bill: 3 x 8–12, double progression) |
|---|---|---|
| A | Hammer V-Squat 5x5 · Hammer Iso-Lateral Bench Press 5x5 · Hammer Iso-Lateral Row 5x5 | Goblet Squat 3x8–12 · Push-Up 3x8–12 · One-Arm DB Row / Band Row 3x8–12 · optional Band Pull-Apart, DB Glute Bridge |
| B | Hammer V-Squat 5x5 · Hammer Iso-Lateral Shoulder Press 5x5 · DB Straight-Leg Deadlift 1x5 (1x8 light option, first 4 weeks) | Goblet Squat 3x8–12 · DB Overhead Press 3x8–12 · DB Romanian Deadlift 2x10–12 |

All program text, cues, start-weight guesses and media slots are in `plugin/oniko-fit/data/program.json`.

**Images (1.0.2).** The 7 home exercises have an Oniko character card (`media_url`, shown at the top of "How to do it") and a plain form diagram (`diagram_url`, shown under "What you should feel"). Files live in `plugin/oniko-fit/assets/img/cards/` and `assets/img/diagrams/`, named by exercise: `goblet-squat`, `push-up`, `db-row`, `db-overhead-press`, `db-rdl`, `band-pull-apart`, `glute-bridge` (all `.jpg`). Paths starting with `assets/img/` are turned into the plugin URL by `includes/data.php` (with `?v=<version>`); a full URL also works. `media_ratio` / `diagram_ratio` (width/height) reserve space so nothing jumps. Gym exercises have no images and still show "Diagram coming soon". A missing or broken image hides itself.

**Extra exercises (1.0.6).** She can log ab, glute, calf, or any other move any day, from an open workout or on its own, without changing the Gym/Home A/B rotation or next-session weights. The “Add an exercise” card has a short chip list (hanging leg lifts, calf raises, planks, side planks, hip thrusts, cable crunches, ab wheel, leg raises, glute bridges, cable kickbacks, back extensions) plus a free-text field. Typed names are remembered as new chips (user meta `oniko_fit_custom_ex`, also backed up in localStorage). Most extras take sets × reps × weight; planks and other timed moves take a hold in seconds (typed exercises let her pick reps vs time). Extras are ordinary sets on that day’s session. An extras-only day is stored as `program=extra`, `workout=X` so `suggestWorkout` / `phase()` ignore it. Timed sets store seconds in `reps` (and send `secs` + `kind` on the outbox payload). No schema migration. The the home server puller already stores the full outbox JSON in `raw` and integer `reps`, so it does not need a change.

**Replace an image:** resize to max 900 px on the long edge, JPEG q80 (cards) or q85 (diagrams), keep it under 150 KB, overwrite the file with the same name, update the ratio if the shape changed, run `node tests/images.test.js`, bump `ONIKO_FIT_VERSION` (so the `?v=` and service-worker cache change), and upload. `video_url` is still an optional link.

## Progression (assets/engine.js, tested in tests/engine.test.js)

- Home: all sets at 12 → next session add load (next dumbbell: 2, 3, 5, 8, 10, 12, 15, 17.5, 20, 25…) and restart at 8 (hinge at 10). Otherwise same load, +1 rep from the lowest set (+2 if she tapped Easy). Easy and one rep short of 12 on every set also counts as ready. Grind → hold. Before the next dumbbell the app lists the micro-steps in order: 4th set, 3-second lowering, 1-second pause, thicker/second band.
- Push-ups: surface ladder counter → stairs → knees → floor, then reps to 12, then a 4th set.
- Miss rule (home): two or more sets under 8 in two sessions in a row at the same load → drop one step (~10%).
- Gym 5x5: all 25 clean (and not tapped Grind) → +5 lb (dumbbell ladder for the DB hinge). Three non-clean sessions in a row → −10% and rebuild.
- Deload: every 6th week; also after joint pain in the last 2 weeks, low energy on every session for 2 weeks, or two failed lifts in a row → ~12% lighter and 2 sets. Back after 8+ days off → ~90%; 14+ days → ~80%.
- Warm-up sets never count toward top set, volume, progress callouts or progression.
- Callouts compare top-set load (then reps) and volume (sets × reps × weight) with the last session of that exercise. Regressions are said gently.
- With no history the recommendation is labelled **Guess** and shows Bill's start weight.

## Where the data lives (decision)

- **Authoritative:** WordPress tables `wp_oniko_sessions`, `wp_oniko_sets`, `wp_oniko_outbox`. Small, per user, isolated by `user_id = current user` in every query, and included in normal site backups. The page needs it to show "Last time" and recommendations without the home server being reachable.
- **Long-term archive:** the home server pulls every completed workout (poller-only REST) into `~/.local/share/oniko-fit/oniko-fit.db`, idempotent by `workout_id` + revision. The live DB stays off Dropbox (SQLite + sync = corruption risk). A nightly `--backup` writes a consistent copy to `~/Dropbox/Oniko/backup/` (keeps 30).
- **Bots:** "Log workout" queues the record for the poller and, if `oniko_fit_notify_emails` is set, sends a plain-text note via `wp_mail`. Mail failing never blocks the queue.

### Privacy tradeoff, plainly

This is health-adjacent data (sets, reps, weights, effort, "low energy" and "joint pain" flags, her free-text notes) stored on a public web host. What limits it:

- No PII beyond her WordPress account (login, display name, email).
- No third parties: no CDN, no external fonts, no analytics, no tracking pixels; the page only calls same-site WordPress REST.
- `noindex, nofollow` (meta, `wp_robots`, `X-Robots-Tag`), `Cache-Control: no-store` on the page and every API response.
- The site cannot reach the home server. the home server pulls over HTTPS with an application password for a user that can only read the outbox and ack it.
- Risk that remains: anyone who compromises the WordPress host or an admin login can read the tables. Notify emails travel through whatever mail provider the site uses. If that is not acceptable, leave the notify list empty and rely on the poller only, and/or periodically delete old rows from WordPress once archived (not automated yet).

## Security

- Capability `oniko_fit_use` (granted to administrators on activation; per user for the member). Poller role `oniko_poller` with only `oniko_fit_poll`. Admins do not get poll and there is no cross-user write path: every member endpoint writes only the current user's rows.
- REST cookie auth requires the `X-WP-Nonce` (CSRF). Prepared statements everywhere. Output built with `textContent` in JS and `esc_*` in PHP. Body limit 16 KB, notes 1000 chars, reps 0–100, weight 0–2000, dates validated (no future beyond tomorrow), 80 sets/day cap. Rate limits: 240 writes / 10 min, 20 completions / hour per user.
- Registration stays off. No secrets in the repo.

## PWA

Manifest at `/?oniko_fit=manifest` (scope and start URL = the app page path). Service worker at `/?oniko_fit=sw` with `Service-Worker-Allowed` set to the page path; it caches only the plugin's CSS/JS/icons and never pages, `/wp-json/`, login or admin. Registered only over HTTPS. Since 1.0.4 the shell CSS/JS are cached under their exact `?ver=` URL, fetched with `cache: 'reload'` (the host sends `max-age=1 year`), matched exactly (no `ignoreSearch`), and only a 200 with the right content type is stored. Before that, the precache came out of the browser's year-long HTTP cache and was served for every `?ver=`, so 1.0.3's app.js ran with a cached 1.0.0 engine.js (no `azToday`) and hung on the Loading splash.

Days that mix workouts (1.0.5): the day's cards and the "Workout logged!" summary list the workout's own exercises plus any other exercise of the same program that has sets on that day (marked "From Workout B"), so nothing logged is hidden. Before, the summary showed only the letter's template, so on 11/23 and 11/24 the swapped press (and after the letter fix, the SLDL or row) vanished from the done view, and the edit view listed it under "Also logged today". "Also logged today" now only appears for an exercise from the other program (gym vs home).

Extra logs (1.0.6) show up on the same day’s cards and on the finished-workout summary, marked as extras. An extras-only day does not open as “Workout logged!”; it stays a log view of those extra cards. Completing a gym or home session still queues the outbox as before (extras already on that session ride along). Logging an extra on a day that is already complete, or on an extras-only day, queues the outbox immediately (no notify email).

Boot safety (1.0.4): the page carries `ONIKO_CFG.version` and an inline `onikoRecover()` (includes/front.php). app.js refuses an engine.js whose `OnikoEngine.VERSION` differs, and an inline guard after app.js catches a script that never started. First failure in a tab: unregister the Oniko Fit service worker, delete `oniko-fit-*` caches, reload once. Second failure: a message with the reason and a Reload button. Never a stuck Loading screen. Keep `VERSION` in assets/engine.js equal to `ONIKO_FIT_VERSION` (tests/boot.test.js checks). Icons are drawn in code (`assets/icons/icon-maskable.svg`, rasterised by `tools/oniko-icons.sh`).

**iPhone:** open the page in Safari, sign in, tap Share → Add to Home Screen → Add. It opens full screen with the Oniko icon. If she is signed out it shows the sign-in wall; sign in once inside the app.

## Dates

A workout day is an Arizona day (America/Phoenix, UTC-7, no DST), on the server (`oniko_fit_today()` in includes/data.php) and in the app (`OnikoEngine.azToday()`), whatever the WordPress timezone setting is. Before 1.0.3 the day came from the site timezone (UTC), so a workout after 5 PM Arizona time was filed on the next day.

## Tests

```
node plugin/oniko-fit/tests/engine.test.js        # progression + content data + Arizona day + extras (picker, timed vs reps, outbox shape, rotation)
php plugin/oniko-fit/tests/today.test.php         # server Arizona day + date guard (no WordPress needed)
php plugin/oniko-fit/tests/extras.test.php        # server extras helpers + timed/custom summary text (no WordPress needed)
node plugin/oniko-fit/tests/boot.test.js          # app boot never hangs: live-shaped history, stale engine, extras UI + POST /extra, SW cache rules
node plugin/oniko-fit/tests/images.test.js        # exercise images exist and are small
python3 plugin/oniko-fit/tests/rest_e2e.py        # needs a throwaway local WordPress; see the header
```
Screens (390×844): `docs/screens/01-login-wall.png` … `05-summary.png`.
