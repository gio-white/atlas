# 0022 — Glass without drawn edges

Status: accepted (2026-12-16, Giorgio's pick in the Home design review, option "No edge at all").
Superseded by [decision 0024](0024-liquid-glass-design-system.md) (2026-12-21): glass has a specular rim again.
Changes the rim part of [decision 0012](0012-liquid-glass-navigation-and-home.md).
(0021 is the bottom dock, on its own branch.)

## Context

Every glass pane had a 1px gradient rim, bright at the top-left and bottom-right corners, an
inner highlight along the top, and a dark hairline outside; rows and tiles inside the panes drew
their own `border-line` outlines. Giorgio found the edges too strong: they did not connect with
the rest of the element. Apple's glass catches the light but draws no line. In the review he was
shown three renders of the same Home: a light rim from above, an even hairline, and no edge.

## Decision

- Glass draws no edge: no rim (`.glass::before` removed), no inner highlight line, no outer
  hairline (`--glass-rim` and `--glass-edge` removed). Tint, sheen, the inner bottom shade and
  the drop shadow remain. The dock's labels lose their hairline too.
- Inside a glass panel, rows, chips, and tiles (`li`, `span`, `button`, `a` with `border-line`)
  lose their outline and keep their soft fill. Form fields keep their borders.
- A selected glass item or segment (`.glass-item[aria-current]`, `.glass-thumb`) is a fill with a
  soft shadow, without the inset ring.

## Consequences

- Panes over a busy background part from it by tint and shadow only. On Solid cards the tint
  carries it alone.
- An accent ring that means something (the chosen day, today's date, a focus ring) stays: it is a
  signal, not an edge.
- New glass components follow the same rule: no outline for structure.
