# 0012 — Liquid glass for the navigation and Home

Status: accepted (2026-12-07, Giorgio). Its navigation (the left pill, Settings bottom left, the phone tab bar) is replaced by [decision 0021](0021-bottom-dock-navigation.md); the glass and Home parts stand.

## Context

After [decision 0011](0011-cadence-visual-direction.md) the rail was a full-height bar with the
Atlas mark, which did nothing, and Home's background stopped at the hero. Giorgio asked for an
Apple-style liquid glass look done properly ("not the cheap version"): the page should read as
one full-screen background with the features floating on top.

## Decision

- The rail is no longer a bar: the five destinations float in a liquid glass pill centred on
  the left edge, and Settings is its own glass button bottom left. The Atlas mark is removed. On
  phones the tab bar floats in the same glass with Settings beside it.
- Home's chosen background fills the whole screen behind Home; Home's cards are glass panels
  over it, and the focus tools are icon-only glass tiles that show their name on hover (under
  the tile on touch screens).
- One shared treatment (`.glass`, `Glass`): blur and saturation, a specular gradient rim (dropped
  by [decision 0022](0022-glass-without-edges.md)), a
  sheen, an inner shadow, and, in Chromium, a real refraction of the backdrop at the rim from a
  displacement map drawn for each element's size. Panels never refract, so text behind them is
  not warped. Without backdrop blur, or with Reduce transparency, it falls back to a solid surface.
- Home drops **Due today** and **Up next**: they repeated what Quests shows.

## Consequences

- Other pages keep solid cards over the canvas until they are restyled page by page; when they
  are, they use the same `Glass` panel.
- Refraction depends on a Chromium-only feature (SVG filters in `backdrop-filter`); Safari and
  Firefox show the same glass without the bent rim.
