# BARRA VBT

Estimate bar speed from squat, bench press and deadlift videos. BARRA tracks the plate and reports mean and peak vertical velocity, bar path and velocity loss per rep.

[Open BARRA](https://barra-vbt-production.up.railway.app/?lang=en) and select **Analyze demo** to try a two-rep squat without an account or a recording.

## Analyze a set

1. Film from the side with a fixed camera. Keep the full plate in frame. Limit analysis to 90 seconds at normal speed.
2. Select the lift and video. Move to the start of the set, adjust the detected outline if needed and confirm the plate diameter.
3. Select a rep to review tracking or adjust its start and end frames.

Velocity loss uses the fastest rep so far as the baseline. Validation against a linear encoder on real lifts is pending.

Video stays on your device. Offline analysis is available once BARRA shows **Ready offline**.

## Hevy

Compare logged and detected rep counts with read-only access to Hevy workouts. Imported set data stays in the current session. [Privacy policy](https://barra-vbt-production.up.railway.app/privacy.html#en)

Choose **Set 1** in a demo below, then select **Load demo video**. The table shows mean concentric velocity for each simulated rep.

| Demo | Load | Rep 1 | Rep 2 |
| --- | ---: | ---: | ---: |
| [Squat](https://barra-vbt-production.up.railway.app/?demo=squat&lang=en) | 150 kg | 0.50 m/s | 0.37 m/s |
| [Bench press](https://barra-vbt-production.up.railway.app/?demo=bench&lang=en) | 100 kg | 0.50 m/s | 0.33 m/s |
| [Deadlift](https://barra-vbt-production.up.railway.app/?demo=deadlift&lang=en) | 180 kg | 0.50 m/s | 0.37 m/s |

## Run locally

From the repository root, serve the app with Python 3 and open <http://127.0.0.1:8000/>.

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory barra-vbt
```

Run the video tracking tests with Node.js 22+ and FFmpeg.

```sh
node barra-vbt/test.cjs
node barra-vbt/test-bench-demo.cjs
```

## Documentation in Spanish

[User guide](barra-vbt/README.md) | [Hevy OAuth setup](hevy-server/README.md) | [Hevy Labs walkthrough](docs/hevy-labs/README.md)
