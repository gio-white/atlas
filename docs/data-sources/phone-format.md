# The phone's delivery format

What an iPhone sends to `POST /phone/deliveries`, whoever writes it: the
[Shortcut](iphone-shortcut.md) today, Atlas's own app later
([decision 0035](../decisions/0035-your-own-iphone-app-is-the-end-point.md)). How it is stored:
[phone](../domain/phone.md). A complete sample the tests read: `tests/fixtures/phone/delivery.json`.

## The request

- `POST` to the address shown in Settings → Devices.
- Header `Authorization: Bearer <key>`. The key goes nowhere else, never in the address.
- The body is the JSON itself, at most 20 MB. The content type doesn't matter.

## The document

```json
{
  "format": 1,
  "sender": "Shortcut",
  "sleep": [
    {"stage": "Core", "start": "2026-12-22T23:30:00+01:00", "end": "2026-12-23T01:00:00+01:00", "device": "Apple Watch"}
  ],
  "days": [{"kind": "steps", "day": "2026-12-22", "value": 8123}],
  "workouts": [
    {"activity": "Running", "start": "2026-12-22T18:00:00+01:00", "end": "2026-12-22T18:45:00+01:00", "energy_kcal": 410, "distance_km": 7.2}
  ],
  "screen": [
    {"day": "2026-12-22", "device": "iPhone", "apps": [{"name": "YouTube", "minutes": 65}]},
    {"day": "2026-12-23", "device": "iPhone", "lines": "YouTube (1h 5m)\nSafari (54m)"}
  ]
}
```

`format` is required and is `1`. Everything else is optional: send only the sections you have.

| Section | Field | Meaning |
| ------- | ----- | ------- |
| | `sender` | Who wrote it, shown in Settings |
| `sleep` | `stage` | `Awake`, `REM`, `Core`, `Deep`, `Asleep` (no stages known), or `In Bed` |
| | `start`, `end` | When that piece began and ended |
| | `device` | What recorded it. Keeps a watch and a phone apart |
| `days` | `kind` | `steps`, `active_minutes`, `resting_heart_rate`, `heart_rate_variability`, `breathing_rate`, `blood_oxygen`, `skin_temperature`, or `weight` |
| | `day`, `value` | One figure for the whole day; the value may be text ("8123") |
| | `unit` | Optional: Atlas converts the units Health uses, such as `lb` or `degF`. Blood oxygen may be `97` or `0.97`. Skin temperature is the wrist's own (35.1 °C); Atlas works out the difference from your normal |
| `workouts` | `activity`, `start`, `end` | `energy_kcal` and `distance_km` are optional |
| `screen` | `day`, `device` | One day on one device; the device is `iPhone` when left out |
| | `apps` | Each app's `name` and `minutes` that day |
| | `lines` | Instead of `apps`: the text of Apple's Shortcuts action, one app a line |

Line breaks inside a text may be written as they are, which strict JSON forbids: Shortcuts can't
easily escape them. Times are ISO 8601. One without an offset is taken in `ATLAS_TZ`.

## What Atlas promises

- **The same thing twice changes nothing.** Overlapping deliveries are expected.
- **A bad record doesn't spoil the rest.** It is left out and named in the answer's `problems`,
  which Settings → Devices also shows.
- **A screen day is a total.** The newest delivery for a day and device replaces the one before.
- **A partial night never shortens a stored one.**

The answer is `{"received_at", "sender", "counts", "problems"}`, where `counts` says how many
nights, figures, workouts, and screen days are new or changed. `401` means the key is wrong, `400`
that the document can't be read at all, `413` that it is too large.

## Changing it

Adding an optional section or field keeps `format` at `1`: an older Atlas names a section it
doesn't know under `problems` and keeps the rest. Changing what a field means takes a new number.
