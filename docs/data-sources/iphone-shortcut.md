# Sending data with an iPhone Shortcut

The way in until Atlas has its own app
([decision 0035](../decisions/0035-your-own-iphone-app-is-the-end-point.md)).

> **Not tried on a real iPhone yet.** Atlas's side is tested with the documents these steps should
> produce. The names of actions and the text they write can differ with your iOS version and
> language. Start with the short test, then look at Settings → Devices: it says what arrived and
> what couldn't be read.

## Before you start

1. Atlas is running on the laptop, the laptop is awake, and Tailscale is on for both.
2. On the iPhone, open Atlas in Safari through Tailscale, then **Settings → Devices**.
3. Copy the **Address** into a note. Choose **New key** and copy that too; it is shown once and
   starts with `Bearer`.

## 1. The connection (2 minutes)

In Shortcuts, make a new one called **Atlas test**:

1. **Text**: `{"format": 1, "sender": "Shortcut"}`. If iOS turns the quotes into curly ones, turn
   off Settings → General → Keyboard → Smart Punctuation and type them again.
2. **Get Contents of URL**: paste the address. Open its details:
   - Method: **POST**
   - Headers: add `Authorization`, with the copied key (including `Bearer`) as its value
   - Request Body: **File**, and choose the **Text** above
3. **Show Content** (or Quick Look), to see the answer.

Run it. An answer with `"problems":[]` means it works, and Settings → Devices shows "Last delivery
just now".

| You see | It means |
| ------- | -------- |
| Could not connect | The laptop sleeps, Atlas is stopped, or Tailscale is off |
| `401` or "key" | The header is missing `Bearer ` or part of the key |
| "not JSON" | Curly quotes, or the body is not the Text |

## 2. Screen Time (iOS 26 or later)

Make **Atlas screen time**. The activity action is new and its text changes with the language, so
send one day first.

1. **Date**: Current Date. **Adjust Date**: subtract 1 day.
2. **Format Date** on the adjusted date: Custom, `yyyy-MM-dd`.
3. **Get App & Website Activity** for yesterday, for this iPhone.
4. **Combine Text** on its result, separated by **New Lines**.
5. **Replace Text** in the combined text: find `"`, replace with nothing.
6. **Text**, with the results in place of the names in capitals:

   ```
   {"format": 1, "sender": "Shortcut", "screen": [{"day": "FORMATTED DATE", "device": "iPhone", "lines": "UPDATED TEXT"}]}
   ```

7. **Get Contents of URL**, exactly as in the test.

Atlas reads lines such as `YouTube (1h 5m)`. Websites are left out, because their time is already in
the browser's. If Settings → Devices lists lines it couldn't read, send Claude that list: teaching
Atlas a new shape is a small change.

New apps go into the category **Not sorted yet**, which counts as neither good nor bad. Sort them in
Settings → Screen time setup.

## 3. Sleep

Make **Atlas sleep**:

1. **Find Health Samples** where Type is **Sleep**, Start Date is in the last **7 days**, sorted by
   Start Date, no limit.
2. **Repeat with Each** sample. Inside it, one **Text**:

   ```
   {"stage": "VALUE", "start": "START DATE", "end": "END DATE", "device": "SOURCE"}
   ```

   Each name in capitals is **Repeat Item**: tap it and pick that detail. For the two dates, also
   pick the date format **ISO 8601** and turn **Include Time** on.
3. After the repeat, **Combine Text** on Repeat Results, separator **Custom**: `,`
4. **Text**: `{"format": 1, "sender": "Shortcut", "sleep": [COMBINED TEXT]}`
5. **Get Contents of URL**, as before. Allow Health access when asked.

Sending seven days each time is on purpose: a night missed yesterday arrives today, and repeats
change nothing.

## 4. Steps, heart, and the rest

For the [Health page](../domain/health.md). The Health file below already brings their past, so add this once
sleep works. Make **Atlas health**:

1. **Date**: Current Date. **Adjust Date**: subtract 7 days. **Adjust Date** again: Get Start of Day. Without
   the start of the day, the oldest day would arrive half counted.
2. For each row below, **Find Health Samples** of that type where Start Date is after the adjusted date,
   grouped by **Day**. Then **Repeat with Each**, with one **Text** inside:

   ```
   {"kind": "KIND FROM THE TABLE", "day": "START DATE", "value": "VALUE", "unit": "UNIT"}
   ```

   START DATE, VALUE, and UNIT are details of **Repeat Item**; the date in **ISO 8601** with the time, as for
   sleep. After each repeat, **Add to Variable** `days`.

   | Type in Shortcuts | `kind` |
   | ----------------- | ------ |
   | Steps | `steps` |
   | Exercise Minutes | `active_minutes` |
   | Resting Heart Rate | `resting_heart_rate` |
   | Heart Rate Variability | `heart_rate_variability` |
   | Respiratory Rate | `breathing_rate` |
   | Blood Oxygen | `blood_oxygen` |
   | Sleeping Wrist Temperature | `skin_temperature` |
   | Weight | `weight` |

   For Sleeping Wrist Temperature don't group, and use **End Date** as the day: the reading starts before
   midnight and belongs to the morning after.
3. **Combine Text** on `days`, separator **Custom**: `,`
4. **Text**: `{"format": 1, "sender": "Shortcut", "days": [COMBINED TEXT]}`
5. **Get Contents of URL**, as before.

Leave out the types your watch or band doesn't measure. A type with a different name, or a unit Atlas doesn't know, is named in
Settings → Devices, and the rest still arrives.

## 5. Every day by itself

Health can be read only while the iPhone is unlocked, so tie it to something you do with the phone
in hand. In Shortcuts → **Automation** → New:

- **App** → pick one you open every morning → Is Opened → **Run Immediately** → Atlas sleep.
- The same for Atlas health.
- The same for Atlas screen time. It sends yesterday, which is finished by then.

If the laptop is asleep at that moment the run fails. The next sleep run catches up. Screen Time
sends one day only, so for a missed day run it by hand with a larger number in step 1.

## Your past

Shortcuts are too slow for years of data. In the Health app, tap your picture, then **Export All
Health Data**, and choose the zip in Settings → Devices → **Your past**. Atlas says what it found
before adding anything. The file has no Screen Time.
