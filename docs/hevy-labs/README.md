# BARRA VBT 1.16.0 · Hevy Labs

**Best Niche Solution** · Submission draft

## Application copy

**Project name** — BARRA VBT 1.16.0 · Bar speed for powerlifting

**Category** — Best Niche Solution

**Short description** — Pick a squat, bench press, or deadlift set from Hevy and review the bar speed of each rep using a side-view video on your phone. BARRA uses the selected set’s load and rep count, then shows mean ascent speed, range of motion, and velocity loss for each rep. The video is processed on your device.

**Why powerlifters use it** — A lifter can log a double in Hevy and see how much the second rep slowed down at the same weight. BARRA uses a different rep detector for each lift. It looks for the ascent out of the bottom of a squat, separates the bench press from the unrack and rerack, and tracks deadlifts from the floor. The lifter can replay a rep, adjust its boundaries frame by frame, and review uncertain reps before including them in the results. That makes it easier to compare sets and check them against a velocity or velocity-loss target.

**Hevy integration** — Optional OAuth with the `read-workout` permission. In a mixed workout, select a compatible barbell lift and a specific set to load its weight suggestion and compare the logged count with confirmed and uncertain video reps. Hevy workouts are read-only. The set picker also shows warm-up, drop, or failure tags when Hevy provides them. BARRA keeps imported set data in memory and excludes it from history, CSV exports, and backups. [English privacy notice][privacy]

**Live app and source** — [BARRA in English][app] · [GitHub repository][repo] · [1.16.0 changes in PR #18][pr18]

## Judge walkthrough

### Try the three lifts without an account

Each link opens **Hevy sets** with the same synthetic workout and the corresponding lift selected. Choose the set in the table, then tap **Load demo video**. Each clip has two ascents and a pre-calibrated 45 cm plate. Look for **Counts match** and **2 logged · 2 confirmed · 0 uncertain**. Read the two values in the **Mean m/s** column to see how rep speed changes within the set.

| English demo | Set to select | Mean ascent speed, reps 1 → 2 | Change the set to test the mismatch |
| --- | --- | --- | --- |
| [Squat][squat] | Barbell squat · Set 1 · 150 kg × 2 | 0.50 → 0.37 m/s | Set 2 · 150 kg × 3 |
| [Bench press][bench] | Paused bench press (barbell) · Set 2 · 100 kg × 2 | 0.50 → 0.33 m/s | Set 3 · 225 lb × 3 |
| [Deadlift][deadlift] | Sumo deadlift · Set 1 · 180 kg × 2 | 0.50 → 0.37 m/s | Set 2 · 190 kg × 1 |

1. **Compare the logged count.** Select the alternative set without reloading the video. The confirmed count stays at two and BARRA flags the difference. In bench press, the load suggestion also changes to 102.06 kg. The two 100 kg doubles appear as separate entries, so you can choose the exact set.
2. **Review a rep.** Return to the bench double, tap the first results row, and tap **+1** under **Start**. The comparison changes to one confirmed and one uncertain rep. Tap **Confirm** to accept the edit or **Restore reps** to bring back the original detection.
3. **Switch lifts in the same workout.** Use the **Lift** menu to switch from bench press to squat or deadlift. Choose a new set and load its clip. BARRA clears the previous set link and switches to the new analysis mode.

### Try a workout from your Hevy account

Judge-account access needs to be confirmed before submission. Once enabled for testing, open the [English live app][app] and choose **Hevy sets → Connect Hevy**. Approve read access, return to BARRA, tap **Load workouts**, then pick a workout, lift, and set.

Tap **Choose video** and select a normal-speed, side-view clip of that set. Keep the full plate visible, mark its top and bottom in the calibration frame, confirm its diameter, and analyze. Compare the logged and confirmed counts, then open a rep from the results. Tap **Disconnect** and check that the imported set and its suggested load clear. You can still analyze a local video without Hevy.

## Evidence and limitations

| Select a set | Review the plate path | Compare rep speeds |
| --- | --- | --- |
| ![Selecting a synthetic 100 kg bench set](01-serie.png) | ![Plate tracking and review](02-video.png) | ![Results for two bench ascents](03-velocidad.png) |

These three bench screenshots show the synthetic demo in Chrome with a 390 × 844 emulated viewport. They contain no athlete data. The live English walkthrough above covers all three lifts.

| Reference check | Expected result |
| --- | --- |
| Synthetic bench video, frames 102–120 and 177–204 | Two 30 cm ascents in 0.600 s and 0.900 s, with 33.33% final velocity loss |
| Bench trajectory pauses at 27 cm and continues | One 30 cm ascent in 0.900 s at 0.333 m/s |
| Bench trajectory pauses at 27 cm and drops | Needs review, excluded from volume |
| Bench control trajectory and rerack | One 30 cm ascent in 0.600 s at 0.500 m/s |
| Compressed synthetic deadlift video | Two 55 cm ascents in 1.10 s and 1.50 s |

Bench frames are zero-indexed at 30 fps. The values are 2D estimates of vertical bar motion. The segmentation tests use known trajectories and the sample videos use synthetic pixels. Accuracy against an encoder on real lifts remains unvalidated. [Tracking validation](../../barra-vbt/README.md#validación)

The HTTPS OAuth pilot passed with one real Hevy account. The bench workflow also passed on a physical Galaxy S26. The pilot covered cancellation, consent, return to BARRA, workout pagination, set selection, and disconnection. It also checked revocation from Hevy. Match, mismatch, and frame edits were checked with the synthetic clip.

## Reproduce the checks

For the local demo, run `python -m http.server 8000 --bind 127.0.0.1 --directory barra-vbt` from the repository root and open `http://127.0.0.1:8000/?demo=bench&lang=en`. The same demo is available offline once the installed app shows **Ready offline**. For a manual bench calibration check, open the [nine-second bench clip](../../barra-vbt/bench-demo.mp4) with **Choose video**, mark the plate’s top and bottom, and confirm 45 cm. To check the section without rack movement, crop to 1.4–7.5 seconds and mark the plate again.

The automated checks require Node.js 22+, Python 3, Playwright for Python, OpenSSL, and Chrome with H.264 support. Run from the repository root.

```sh
npm ci --prefix hevy-server --ignore-scripts
npm test --prefix hevy-server
python -m pip install playwright
python tools/qa/test-mobile.py
```

The browser test simulates the OAuth provider and workout responses over local HTTPS. It covers return to the app, paging, touch calibration, editing, backups, CSV export, disconnection, and offline recovery of two sessions on the same day. It also runs all three synthetic examples offline. Set `CHROME_BIN` to use a specific Chrome binary or `BARRA_SHOTS` to regenerate the bench screenshots.

To rebuild the bench clip, run `node tools/generate-bench-demo.cjs` with FFmpeg, librsvg, and libx264. Add the `deadlift` argument to build the deadlift clip. If an MP4 changes, update the PWA version and cache fingerprint.

## Before submission

- [x] Register and configure the OAuth pilot with `read-workout` as its sole scope. Hevy also shows the username and avatar during consent. The server discards both. [Server setup](../../hevy-server/README.md)
- [x] Publish the privacy notice and test the HTTPS pilot with one real account. [Privacy notice][privacy]
- [ ] Repeat with a second real Hevy account in a separate browser and verify account isolation. Test live session expiry during the pilot. Keep private workout data and videos out of the repository.
- [ ] Test squat and deadlift with real videos on a physical phone.
- [ ] Confirm the judges can authorize BARRA with their own Hevy accounts. The test integration supports up to ten accounts. Check whether integration review is needed for wider access. [Developer Portal][portal] · [Rules][rules]
- [ ] Confirm the live version and corresponding source revision, then prepare the live link and three screenshots for the form. The deadline is **January 16, 2027 at 11:59 p.m. PST / January 17 at 04:59 in Argentina**. [Official form][form] · [Hevy Labs][labs] · [Rules][rules]

[app]: https://barra-vbt-production.up.railway.app/?lang=en
[squat]: https://barra-vbt-production.up.railway.app/?demo=squat&lang=en
[bench]: https://barra-vbt-production.up.railway.app/?demo=bench&lang=en
[deadlift]: https://barra-vbt-production.up.railway.app/?demo=deadlift&lang=en
[privacy]: https://barra-vbt-production.up.railway.app/privacy.html#en
[repo]: https://github.com/acantatore/powerlifting
[pr18]: https://github.com/acantatore/powerlifting/pull/18
[portal]: https://developers.hevy.com/
[form]: https://form.typeform.com/to/CEbSAyiA
[labs]: https://www.hevyapp.com/labs/
[rules]: https://www.hevyapp.com/labs/rules/
