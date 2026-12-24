# Data sources

Some data in Atlas is not typed in by you; it comes from devices. Today that is **Sleep** and
**Screen Time**.

## Display-only principle

Sleep and Screen Time are **display-only** in the web app. Their pages show data; they do not
offer a way to type, edit, or delete nights or app sessions. The data comes from your iPhone:
a [Shortcut](iphone-shortcut.md) sends it today, Atlas's own app later
([decision 0035](../decisions/0035-your-own-iphone-app-is-the-end-point.md)). Until it is set up the
demo seed (`uv run atlas seed`) fills both with synthetic data. The reasoning is recorded in [decision 0004](../decisions/0004-device-data-is-display-only.md).

What is *configuration* rather than data — which category an app belongs to, whether a
category counts as good or bad, daily caps, device names — stays editable. It lives in Settings, apart from the display:
**Screen time setup** (`web/src/components/settings/ScreenTimeSettings.tsx`) and **Devices**
(`PhoneSettings.tsx` for the iPhone, `DataSourcesSettings.tsx` for device names). The Screen time page only links there.

The web app has no client function that writes a night or a session. Each page shows
**Last updated** from the newest record's `created_at`, and an empty state ("… will appear here
once a data source is connected") when nothing has arrived yet.

## Ingestion contract

An iPhone sends everything through one address, `POST /phone/deliveries`, in
[one format](phone-format.md), and repeats are stored once ([phone](../domain/phone.md)). Anything
else can use the two older endpoints, one record at a time:

| Endpoint | Accepts | Details |
| -------- | ------- | ------- |
| `POST /sleep/sessions` | One night: `started_at`, `ended_at` (UTC), optional non-overlapping `stages` | [sleep source](sleep.md) |
| `POST /screen/sessions` | One app session: an interval (`started_at`, `ended_at`) or a duration (`minutes`, `occurred_on`) | [screen time source](screen-time.md) |

Rules shared by both:

- Timestamps are UTC; Atlas derives the local `occurred_on` date in `ATLAS_TZ`.
- `source` records where a row came from (`cli`, `api`, `import`, `phone`).
- These two do **not** recognise repeats: the same night or session sent twice is stored twice. A
  phone delivery does.

Field-level rules and validation are in the feature docs:
[sleep](../domain/sleep.md) and [screen time](../domain/screen-time.md).
