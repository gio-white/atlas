# Phone

## Purpose

Your iPhone sends sleep, health figures, workouts, and Screen Time to Atlas, and Atlas stores each
thing once. Today a Shortcut sends them; later Atlas's own app
([decision 0035](../decisions/0035-your-own-iphone-app-is-the-end-point.md)).

## Concepts

- **Delivery**: one document from the phone ([format](../data-sources/phone-format.md)).
- **Key**: the secret that lets a phone add data. It can't read anything.
- **Figure**: one number for one day, such as steps.
- **Health file**: the export the Health app makes, holding all your past.
- **Problem**: a record Atlas couldn't read, kept in words so it can be fixed.

## Data model

Nights go to `SleepSession` ([sleep](sleep.md#data-model)) and app minutes to `ScreenSession`
([screen time](screen-time.md#data-model)), both with source `phone`. New tables:

### HealthDay

One figure per `kind` and `day` (unique together).

| Field | Type | Notes |
| ----- | ---- | ----- |
| `id` | int | primary key |
| `kind` | enum | `steps \| resting_heart_rate \| heart_rate_variability \| weight \| active_minutes \| breathing_rate \| blood_oxygen \| skin_temperature` |
| `day` | date | local date |
| `value` | float | in the kind's own unit (`HealthKind::unit`): count, bpm, ms, kg, min, count/min, %, °C. Skin temperature is the wrist's own, not a difference |
| `updated_at` | datetime | UTC |

### HealthWorkout

Unique by `started_at` and `activity`.

| Field | Type | Notes |
| ----- | ---- | ----- |
| `id` | int | primary key |
| `activity` | str | Apple's name in words ("Running") |
| `started_at`, `ended_at` | datetime | UTC |
| `occurred_on` | date | local day it started; indexed |
| `energy_kcal`, `distance_km` | float \| None | |
| `updated_at` | datetime | UTC |

### PhoneKey

| Field | Type | Notes |
| ----- | ---- | ----- |
| `id` | int | primary key |
| `name` | str | |
| `key_hash` | str | unique; SHA-256 of the key. The key itself is never stored |
| `created_at`, `last_used_at` | datetime | UTC; `last_used_at` is empty until first used |

### PhoneDelivery

What each delivery brought, for Settings. The newest 30 are kept.

| Field | Type | Notes |
| ----- | ---- | ----- |
| `id` | int | primary key |
| `received_at` | datetime | UTC |
| `sender` | str | |
| `counts` | JSON | `nights`, `figures`, `workouts`, `screen_days`: new or changed |
| `problems` | JSON | at most 20, then "and N more" |

Exports carry health days and workouts, never keys or deliveries
([migrations](../architecture/migrations.md)).

## Rules and calculations

### Keys

A key is `atlas_` and 32 random bytes. It is shown once. A given key is hashed and looked
up among the stored ones. It travels only in the `Authorization` header, so it stays out of logs, and
opens only `POST /phone/deliveries`.

### Nights

`server/src/phone/nights.rs` turns pieces of sleep into nights:

1. Pieces are grouped by device. More than two hours between pieces starts another sleep.
2. Apple's "Core" is stored as `light`. "Asleep" without a stage counts as time asleep with no
   stages. "In Bed" only sets the edges when nothing better is known.
3. When two devices saw the same sleep, the one that knows more wins: stages beat plain sleep, which
   beats time in bed. Their pieces are never mixed.
4. A night that overlaps a stored phone night is the same night. The two are merged, so a delivery
   holding only part of it never shortens it. An identical one changes nothing.

### Screen Time

- A day's list replaces what the phone sent before for that day and device. A day with no app that
  has any time is refused and the stored day stays.
- Lines like `YouTube (1h 5m)` are read in English and Italian. A name that is a plain domain in
  small letters (`example.com`) is a website and is skipped.
- An app is matched by name, whatever its capitals. An unknown one is added to the category "Not
  sorted yet", which is neutral.
- `complete_through` on the device moves only over finished days that follow each other without a
  gap, so a missing day is never taken for a day without screen time. A gap older than 28 days,
  which the phone has forgotten, is stepped over.

### The Health file

Kept in a temporary file while it arrives and read as a stream (`server/src/phone/history.rs`), so
its size doesn't matter much: 650 MB of XML takes about 2 seconds and 35 MB of memory. The database
stays free for other requests until everything is read. Steps and active minutes (Apple's exercise
time) are added up per source each day and the highest source counts, because a watch and a phone count
the same walk. Weight is the day's last value; the others are the day's mean. The wrist's temperature
covers a night, so it belongs to the day the night ended. A figure the phone already sent is
never overwritten by the file.

The preview stores everything and rolls it back, so it can't differ from the real thing.

### Data from elsewhere

`DELETE /phone/other-data` removes the nights and app sessions whose source is not `phone`, and
archives the devices left empty: a device that never reports again would keep screen-time habits
waiting.

## API

Conventions: [api-conventions](../architecture/api-conventions.md).

| Method | Path | Purpose | Status |
| ------ | ---- | ------- | ------ |
| `POST` | `/phone/deliveries` | Store a delivery; needs the key (401), JSON (400), at most 20 MB (413) | implemented |
| `GET` | `/phone` | Keys (without the secret), the last delivery, and what has arrived | implemented |
| `POST` | `/phone/keys` | Make a key (`name`); the only answer that holds the secret (201) | implemented |
| `DELETE` | `/phone/keys/{key_id}` | Remove a key | implemented |
| `POST` | `/phone/history` | Read a Health file (the zip as the body); stores it only with `save=true` | implemented |
| `DELETE` | `/phone/other-data` | Delete nights and app sessions that didn't come from the phone | implemented |

Code: `server/src/phone/` (`read.rs` a delivery, `nights.rs`, `apps.rs`, `history.rs`, `mod.rs` keys,
status, and the routes) and `server/src/health.rs` (figures and workouts, for imports too).

## Screens

**Settings → Devices** (`PhoneSettings`):

- **iPhone**: the address with Copy, a hint when it only works on this computer, New key (shown
  once), and each key with when it was last used and Remove, which asks first. Copy also works over
  plain http, where browsers hide the clipboard.
- **What has arrived**: the last delivery and its problems, then a total per kind of data.
- **Your past**: choose a Health file, read what it would add, then Add to Atlas.
- **Sample data**: only when there is some. Delete asks first and can't be undone.

Sleep and Screen Time appear on their own pages, and sleep with the figures on [Health](health.md).

## Tests

- `server/src/phone/tests.rs` (whole deliveries, keys, and Health files, through the routes), and the
  rules beside them in `nights.rs`, `apps.rs`, `read.rs`, and `health.rs`
- `web/src/lib/phone.test.ts`, `web/src/components/settings/PhoneSettings.test.tsx`

## Status

The receiving side, Settings, and the Health file are implemented. The
[Shortcut](../data-sources/iphone-shortcut.md) has not been tried on a real iPhone. To come: the
iPhone app.
