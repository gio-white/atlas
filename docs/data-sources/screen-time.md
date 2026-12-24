# Screen Time data source

Ingestion: `POST /screen/sessions`. Display: [screen time](../domain/screen-time.md).
Principle and shared rules: [overview](overview.md).

## Expected fields

| Field | Required | Notes |
| ----- | -------- | ----- |
| `app` | yes | slug of an existing screen app |
| `device` | no | slug of a screen device; missing is shown as Unknown |
| `started_at`, `ended_at` | interval shape | UTC; both set, end after start; minutes are derived |
| `minutes`, `occurred_on` | duration shape | when there is no interval; `minutes > 0` |
| `note` | no | free text |

Interval sessions feed the hour heatmap and time-based insights; duration-only sessions count
toward totals only. Each session also writes a backing entry on the app's metric so habits on
that metric keep working.

## Timezones

Interval sessions are attributed to local hours and days in `ATLAS_TZ`, clipped at midnight.
Send UTC.

## De-duplication

Handled for the phone's deliveries ([phone](../domain/phone.md#rules-and-calculations)), not for
`POST /screen/sessions`.

## Sources

Your iPhone, through `POST /phone/deliveries`: [format](phone-format.md),
[Shortcut guide](iphone-shortcut.md). Phone sessions are daily totals per app, so they have
no hours. Until it is set up, the demo seed provides synthetic sessions.
