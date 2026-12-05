# 0011 — Remote access through Tailscale

Status: accepted (2026-12-05). Amends [0001](0001-local-first-single-user.md).

## Context

The owner wants to use Atlas daily from a phone, not only on the computer that runs it. Atlas
has no authentication, so it must not be reachable from the public internet. Free cloud hosts
were compared; the owner chose to keep running Atlas on their own computer for now.

## Decision

Atlas keeps binding to `127.0.0.1`. Other devices reach it only through Tailscale: `tailscale
serve` on the computer gives it a private HTTPS address on the owner's tailnet and forwards to
`127.0.0.1:8000`. Atlas itself does not change.

## Consequences

- Still single-user and unauthenticated; the tailnet is the access control.
- Atlas is reachable only while the computer is on and running it.
- The SPA must be built (`web/dist`) for remote use; the Vite dev server stays local.
- Moving to a cloud host is an export and import; making Atlas public needs authentication and a
  new decision.

See [Use Atlas from your phone](../development/tailscale.md).
