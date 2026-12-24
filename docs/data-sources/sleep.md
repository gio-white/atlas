# Sleep data source

Ingestion: `POST /sleep/sessions`. Display: [sleep](../domain/sleep.md). Principle and shared
rules: [overview](overview.md).

## Expected fields

| Field | Required | Notes |
| ----- | -------- | ----- |
| `started_at` | yes | UTC bedtime |
| `ended_at` | yes | UTC wake time; after `started_at` |
| `stages` | no | list of `{stage, started_at, ended_at}`; `stage` is `awake`, `rem`, `light`, or `deep`; inside the session, non-overlapping, gaps allowed |
| `note` | no | free text |

## Timezones

The night belongs to the **local wake date** in `ATLAS_TZ`: last night's sleep counts for
today. Send UTC; never pre-convert.

## De-duplication

Handled for the phone's deliveries ([phone](../domain/phone.md#rules-and-calculations)), not for
`POST /sleep/sessions`.

## Sources

Your iPhone, through `POST /phone/deliveries`: [format](phone-format.md),
[Shortcut guide](iphone-shortcut.md). The past comes from a Health file.
Until it is set up, the demo seed provides synthetic nights.
