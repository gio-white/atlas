# 0035 — Your own iPhone app is the end point; a Shortcut sends the data until then

Status: accepted (2026-12-24, Giorgio's picks from the options page). The receiving side and the
Shortcut route are built. **The app is to be built later.**

## Context

Sleep, the rest of Apple Health, and iPhone Screen Time should reach Atlas without typing. Nothing
outside the phone can read them: Apple offers no web service for either. Something on the phone has
to send them. The ways compared were a bought app, a Shortcut, and an app of our own.

## Decision

**The end point, to be followed when the app is built:**

| Question | Choice |
| -------- | ------ |
| How does Health leave the phone? | Atlas's own iPhone app |
| How much of Health? | Sleep, then a core set: steps, resting heart rate, heart rate variability, weight, workouts |
| How does it reach the laptop? | Straight over Tailscale |
| How does Screen Time get in? | The same app, which needs a paid Apple developer account |
| The past? | All of it, once |

**For now, a Shortcut sends the data.** It uses the
[same format](../data-sources/phone-format.md) the app will use, to the same address, with the same
kind of key. Moving to the app changes only who sends.

**A delivery is a document, not a conversation.** It says everything in one JSON object, needs no
answer to make sense, and can arrive twice, late, or out of order without harm. So the way it
travels can change without touching how Atlas reads it.

## Consequences

- The paid account is needed for Screen Time alone. Apple's interface for reading it day by day
  (`DeviceActivityData`, iOS 26.4) requires an entitlement free accounts don't get.
- Any route can read Health only while the phone is unlocked, so nights arrive in the morning,
  after the first unlock, and each delivery repeats the last few days.
- The past comes from the Health app's own export file, read in Settings → Devices. An iPhone
  keeps day-by-day Screen Time for about four weeks, so older Screen Time can't be recovered.
- Health data stays display-only ([0004](0004-device-data-is-display-only.md)).

## Still open: reaching Atlas without Tailscale

Giorgio wants, later, a way that needs neither Tailscale nor Atlas hosted online. Not decided.
Three starting points, all of which carry the same document:

- **A queue in the app** that waits until the phone and laptop share a Wi-Fi network, then sends.
  Nothing leaves the house; data waits while you are away.
- **A shared iCloud Drive folder**: the phone saves each delivery as a file, the laptop reads it.
  A Shortcut can already save files there; the laptop needs iCloud.
- **A sealed mailbox online**: the phone encrypts each delivery for the laptop and leaves it on a
  small service that can't read it. Works from anywhere; it is one more thing to run.
