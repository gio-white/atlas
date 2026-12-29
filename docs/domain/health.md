# Health

## Purpose

Prism's Health page: last night first, then your heart and your movement, then whatever else your
devices measure. It only shows what arrived ([phone](phone.md)); nothing is typed by hand. Kept small
on purpose: sleep has its own [detailed page](sleep.md), and training shows as active minutes, not as
workouts. Giorgio agreed to the sketch and its seven choices on 29 December 2026.

## Concepts

- **Figure**: one number for one day.
- **Counted figure**: adds up through the day (steps, active minutes), so today's isn't finished.
- **Your usual**: the range most of your last 30 days fall in. It compares you with yourself, never
  with other people or a medical limit.

## Data model

Nothing of its own. It reads nights ([sleep](sleep.md#data-model)) and `HealthDay`
([phone](phone.md#healthday)).

## Rules and calculations

`server/src/health/view.rs`:

- **Usual**: from the readings of the 30 days before `as_of` (that day is not one of them), the average
  plus and minus 1.6 standard deviations. At least 7 readings are needed; before that it is null. It
  reaches at least one shown unit to each side (1 bpm, 0.1 °C), and 15 minutes for time asleep.
- **Average**: the mean over the range. Today's steps and active minutes are left out until the day
  is over.
- **Change**: for weight only, the newest reading against the oldest of the 30 days before `as_of`, with the
  days between them; null under a week. Whether a weight is usual says little; where it is going says more.
- **Decimals**: breathing, skin temperature, and weight have one, the others none. Values and ranges are
  rounded alike.
- **Skin temperature** is stored as measured, and shown as the difference from the average of the 30 days before
  `as_of`. With fewer than 7 readings there is no normal to differ from, so its values are null.
- **Nights**: the same ones the Sleep page shows (the longest that ended that day).
- **Kinds**: a kind is listed once it has ever arrived, even with nothing in the range.

The sentence at the top (`summary` in `web/src/lib/health.ts`) puts the server's ranges into words: it
names the reading of the night outside your usual, or says how many there are. Steps, active minutes, and
weight are not part of it.

## API

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `GET` | `/health/view` | `as_of` (default today) and `days` (30, 1 to 366): `days`, `nights`, `average_asleep`, `usual_asleep`, and `figures` (`kind`, `values` one per day, `average`, `usual` with `low` and `high`, `change` with `by` and `days`) | implemented |

## Screens

`/prism/health` (`HealthPage.tsx`, parts in `web/src/components/health/`), with 7 days, Month (default), and
90 days. The choice is shared with [Sleep](sleep.md#screens) and kept on this device:

- **Sleep**: time asleep, bed and wake time, the night by stage (one bar when it came without stages),
  and every night of the range. Its title opens Sleep.
- **Heart**: resting heart rate and heart rate variability, each a line over the band of your usual.
- **Movement**: steps and active minutes, bars with the average dashed.
- **Small tiles**: breathing, blood oxygen, skin temperature, weight (the last one up to the day shown).
  Each says whether it is usual and opens a window with its days. A night's reading outside your usual is
  amber (`--warn`); weight never is, and says its change ("−0.6 kg in 30 days") or, on another day, the date it is
  from. A usual skin temperature reads "As normal". The weight window shows the
  last weight before a day without one, with its date.

Pointing at a day reads it in that plot. Pressing it, or the arrow keys, shows it on the whole page, with
**Back to today**. A card or tile is only there once its data has arrived. With only steps from a phone the page
says what a watch would add; with nothing at all it leads to Settings → Devices.

The page is [saved for when the computer is away](../architecture/offline.md), in all three ranges.

## Tests

- `server/src/health/view.rs` (the rules), `server/tests/scenarios/health.jsonl`, and
  `the_health_page_reads_what_the_phone_sent` in `server/src/phone/tests.rs`
- `web/src/lib/health.test.ts`, `web/src/pages/HealthPage.test.tsx`

## Status

Implemented. No real watch or band has sent data yet. Look at it with
[the made-up year](../architecture/cli.md#a-made-up-year).
