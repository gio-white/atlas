# 0033 — Who may talk to Atlas: address and origin checks, no login

Status: accepted (2026-12-24; Giorgio asked for a full security review and the fixes).

## Context

Atlas has no login and listens only on `127.0.0.1` ([0001](0001-local-first-single-user.md)). That
keeps other computers out, but not the web pages you visit: they run in a browser on this computer.
Two ways in were open, both confirmed on a running server:

- A site could point its own name at `127.0.0.1` (DNS rebinding) and read everything, `/export`
  included, as if Atlas were its own server.
- A site could send some writes without the browser asking first, such as a voice capture or
  anything without a body (approve, discard, retry).

## Decision

- **Every request must name an address of Atlas's own**: `localhost`, an IP address, a Tailscale
  name (`*.ts.net`), or one listed in `ATLAS_ALLOWED_HOSTS`. Anything else is a 403.
- **A write that comes from a web page must come from Atlas's page.** Programs send no `Origin` and
  are let through, so `curl` and shortcuts keep working.
- **The page runs only the scripts it was built with** (Content-Security-Policy), so text from
  outside can never act as code. The interactive API pages load scripts from a public CDN and are
  off unless `ATLAS_API_DOCS=on`.
- **No login.** On this computer it would protect against nobody new. Over Tailscale, only your own
  devices reach Atlas.

The rules are in [API conventions](../architecture/api-conventions.md#who-may-call).

## Consequences

- Any device on your tailnet, and any program running as you, can still read and change everything.
  Sharing the machine with someone on Tailscale, or publishing it with Tailscale Funnel, needs a
  login first.
- A new address in front of Atlas (a home DNS name, another proxy) has to be added to
  `ATLAS_ALLOWED_HOSTS`.
- Google's tokens are stored as they are in the database, readable only by your user account. Turn
  on disk encryption to protect them if the computer is lost.
