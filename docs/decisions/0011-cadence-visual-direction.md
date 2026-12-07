# 0011 — The Cadence visual direction

Status: accepted (2026-12-06, Giorgio's "Cadence" Home sketch).

## Context

The SPA had a purple-accent night dashboard with Inter, a labelled 76px rail, and a two-column
Home of plain blocks. A HUD restyle and two Home rounds were tried on local branches but never
merged. On 6 Dec 2026 Giorgio shared an HTML sketch ("Cadence") as the direction for the whole
app, starting with Home, to follow rather than copy pixel for pixel.

## Decision

- One token-based style in `web/src/index.css`, from the sketch's Material-style palette: dark
  canvas and darker outlined cards, an orange accent, blue and cyan section tones; light mode
  uses the palette's light values. No Tailwind CDN or sketch config: the repo's Tailwind v4
  tokens carry it.
- Three self-hosted faces through `@fontsource`: Space Grotesk (headings, figures), Ubuntu
  (body), Space Mono (small figures and chips). No font CDN for them.
- A slim icon rail with the Atlas mark; the five destinations of
  [decision 0007](0007-five-destinations-on-a-rail.md) are unchanged.
- Home opens with a hero (time, date, a line for the day, the focus tools) over a background the
  user picks: built-in scenes, their own photo kept in the browser, or Plain. The sketch's photo,
  avatar, search, and notifications are not carried over.
- Home's cards use real data only; the sketch's mock values are not reproduced.

## Consequences

- The old purple look and the "no gradients, one neutral surface" rule are retired; the hero is
  the one place with a picture and a gradient.
- Other pages pick up the tokens and fonts at once and are restyled page by page later.
- [design system](../product/design-system.md) and [home](../domain/home.md) describe the result.
