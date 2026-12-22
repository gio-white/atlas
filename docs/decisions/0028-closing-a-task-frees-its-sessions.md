# 0028 — Closing a task frees its sessions still ahead

Status: accepted (2026-12-22, with the Plan rework; Giorgio can change it).

## Context

A task could be finished or archived with sessions still planned. They stayed on the Plan, counted
as busy time, and once their time passed asked "did it happen?" about work already done.

## Decision

Completing or archiving a task cancels its planned sessions that have not started, in the same
commit. A session under way or past keeps waiting for its answer, because it may have happened.
Cancelled was chosen over deleted (the record stays) and over a derived "no longer needed" state
(every reader of sessions, such as Sessions kept and habits, would have to know it).

## Consequences

- Cancelled sessions are not counted in Sessions kept, so finishing early costs nothing.
- Reopening the task does not bring them back: it is on the Plan's shelf again, and each session can
  be put back with **Back to planned**.
- Archiving or pausing a goal does not touch its tasks' sessions.
