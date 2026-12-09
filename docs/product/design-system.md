# Design system

Colour tokens, typography, theme, the shell, and shared UI states. Component primitives live in
`web/src/components/ui/`; theme logic in `web/src/lib/theme.ts`; tokens in `web/src/index.css`;
chart colours in `web/src/lib/chartColors.ts`.

## Visual system

The Cadence look (Giorgio's Home sketch, December 2026): a dark, Material-style night dashboard.
Near-black canvas (`#10131a`) with cards one step darker (`#0b0e14`) and a thin outline, 20px
card corners, one orange accent, and two section tones (blue for sleep, cyan for screen time).
Type is three self-hosted faces (`@fontsource`, no font CDN): **Space Grotesk** for headings and
big figures (`font-display`; `h1`–`h3` use it by default), **Ubuntu** for body text
(`font-sans`), and **Space Mono** for small figures and chips (`font-mono`). Lora stays for the
goal page's success description only. Light mode uses the same palette's light values. Home's hero is the one
place with a picture and a gradient. Theme is stored as `atlas-theme` and applied in
`index.html` before paint; first visit follows `prefers-color-scheme`; it is changed in
Settings → Appearance. Display name is local-only (`atlas-display-name`, default Alex) and
edited in the same place.

## Colour

Every colour is a token in `web/src/index.css`, set once for light (`:root`) and once for dark
(`.dark`, on `<html>`), and exposed to Tailwind through `@theme` as `--color-*`. Components use
the token classes (`bg-accent`, `text-good`, `fill-series-1`), never a Tailwind palette colour
or a hex value.

**Surfaces and text** — `canvas`, `surface` (cards), `raised` (tiles and tracks inside a card),
`sidebar`, `ink`, `muted`, `line`. The card shadow (`--shadow-card`) is neutral in both modes.

**One accent** — `accent` (orange: `#994200` light, `#ffb68f` dark) with `on-accent` for text
on it, and `accent-strong` (`#c05500` / `#ea6c10`) for fills: progress bars and rings, the
selected day, the active rail tile's tint and outline, badges with a count. It marks what you
can act on or where you are: primary buttons, links, the active rail item and tab, selection,
focus rings (`:focus-visible` and `ring-accent`), progress, the now line, rating stars. It is the
only accent outside charts.

**Section tones** — `blue` / `blue-strong` (`#005baf` / `#0074db` light, `#a8c8ff` / `#3491ff`
dark) for sleep, and `cyan` / `cyan-strong` (`#006875` / `#00a9bd` light, `#bdf4ff` / `#00c8e0`
dark) for screen time. Used for that section's heading icon and, for sleep, its bars on Home;
always beside the section's name, never for meaning.

**Quest level tones** — one per quest level, used only on Quests and always beside the level's
icon or name (a `LevelTag` chip, an icon, a bar or ring of that level): `level-ambition`
(violet), `level-goal` (the accent), `level-milestone` (the blue tone), `level-chapter` (the cyan
tone), `level-side-quest` (magenta), `level-task` (muted). Completed still reads `good`.

**Meaning colours** — used only for what they mean, and never alone: each sits next to an icon
or a label that says the same thing.

| Token | Means | Example |
| ----- | ----- | ------- |
| `good` (green) | done or kept | Session done ✓, habit "Done", Outcome achieved |
| `warn` (amber) | needs attention | Unconfirmed sessions, the As of date while another day is chosen, skipped |
| `bad` (red) | overdue, over a cap, or an error | "Overdue · 12 Nov", screen total over its cap, `role="alert"` messages |

**Chart colours** — used only inside charts and their legends, defined once in
`index.css` and listed in order in `web/src/lib/chartColors.ts` (`SERIES`, `seriesColor`).

| Token | Light | Dark | Use |
| ----- | ----- | ---- | --- |
| `series-1` | `#2a78d6` | `#3987e5` | first series; a single-series chart (daily screen time, time asleep, trends, the hours heatmap) |
| `series-2` … `series-8` | `#eb6834` `#1baf7a` `#eda100` `#e87ba4` `#008300` `#6250d6` `#e34948` | `#d95926` `#199e70` `#c98500` `#d55181` `#0ca30c` `#9085e9` `#e66767` | further series, in this order |
| `data-good` / `data-neutral` / `data-bad` | `#1baf7a` / `#a8a29e` / `#e34948` | `#199e70` / `#64748b` / `#e66767` | Good / Neutral / Bad screen time in charts and the This week split |
| `stage-deep` / `stage-light` / `stage-rem` / `stage-awake` | series 7 / 3 / 1 / 4 | same slots | sleep stages |

Rules for charts:

- Series take colours in the fixed order and never cycle. A ninth slice is drawn in
  `data-neutral` (`seriesColor` returns it past the eighth).
- A colour follows the thing, not its rank: screen categories are coloured by their place in the
  alphabetical list of category slugs, so a category keeps its colour when the ranking changes.
- Charts never use the accent or a meaning colour for a series, so a series never reads as a
  judgment. The one status mark in a chart, the screen score ring, uses the meaning colours with
  its "Good / OK / Poor" label.
- Every chart with two or more series has a legend, and text stays in `ink` / `muted`, never in
  a series colour.
- A night with no stages, and a missing value, is drawn in `data-neutral`, not in a stage colour.

The palette is the validated categorical set: it passed the lightness, chroma, colour-blind
separation, and normal-vision checks on the earlier surfaces (`#fffdf8` light, `#121826` dark),
which are close to today's (`#ffffff`, `#0b0e14`). In light
mode aqua, yellow, and pink sit below 3:1 against the card, so they are always shown with a
labelled legend.

## Clock face

Every large time in Atlas is drawn by one component, `ClockDigits`
(`web/src/components/clock/ClockDigits.tsx`): the Home hero, Focus → Clock, the time over Focus →
Image, and the Timer’s countdown. It is sized by `font-size` and has two styles, kept per device in
`localStorage` under `atlas-clock-style` (`web/src/lib/clockStyle.ts`):

- **Flip** (the default): a modern split-flap clock. Each digit sits on its own card (0.82em ×
  1.2em, 0.1em corners) in Space Grotesk 500 with tabular figures; a hairline splits each card;
  the colon is two dots and AM / PM sits small at the top right. When a digit changes, only its
  card flips: the old top half falls (280ms, easing in) and the new bottom half lands (280ms,
  easing out), `FLIP_MS` in all. The leading group is always two digits ("9:41" → "09:41", `steadyTime`), so a clock
  keeps the same cards all day, and AM / PM hangs outside the cards, so the digits stay centred:
  the face never shifts sideways. With *reduce motion* the digit
  simply changes. Cards follow the theme (white cards in light, near-black in dark); the `image`
  tone is dark glass with white digits for use over a picture. The halves are drawn by CSS from
  `data-*` attributes, and screen readers get the plain time.
- **Plain**: the digits as text in Space Grotesk 500.

The style is chosen once for every clock in **Settings → Appearance → Clock style** (the owner’s
decision, December 2026): one tile per style, each a live preview of the time now, the chosen one
outlined in `accent-strong`. A change redraws every clock on screen at once, also in other tabs.

## Shell

The shell's navigation floats in liquid glass: on screens 768px and wider a pill of the five
destinations centred on the left edge, on narrower ones a tab bar near the bottom, and Settings
as its own round glass button bottom left (`web/src/components/shell/DestinationNav.tsx`). A
rail item is an icon whose label is its tooltip and accessible name; the active one sits on a
brighter lens (`glass-item`), its icon in the accent. Destinations with sub-pages show a row of text tabs under the destination title, the
active tab underlined in the accent (`SectionLayout.tsx`). A section over the chosen background
(Quests, `glass`) shows its tabs instead as a centred glass segmented control
(`web/src/components/glass/SegmentedNav.tsx`): one pill, a segment per tab, and a lens
(`glass-thumb`) that slides under the active one (no slide with reduced motion). The header holds the date (the As of
control, amber while another date is chosen), on Home a quiet icon-only **Style** button
(`StyleButton.tsx`), a quiet **Focus** button (`FocusButton.tsx`), and
the accent **Add** button. Over a page's chosen background (Habits) the header keeps no bar,
only a light blur. Focus (`/focus`) sits outside the shell and uses only theme tokens
([focus](../domain/focus.md)). Behaviour and
wording: [navigation](navigation.md#shell).

Menus use `web/src/components/ui/dropdown-menu.tsx` (Radix dropdown menu). A menu whose items
open a dialog is not modal, so the page stays clickable after the dialog closes.

## Liquid glass

One glass treatment, `.glass` in `web/src/index.css`, rendered by `Glass`
(`web/src/components/glass/Glass.tsx`). It is used for the floating navigation, Home's focus
tool tiles, Home's cards, the Habits page's panels, and every Quests screen (`variant="panel"`);
other pages' cards
stay solid until they are restyled. A page restyled this way sits over the background chosen for
Home: `ChosenBackdrop` (`web/src/components/glass/ChosenBackdrop.tsx`) reads that choice (a scene,
your own photo, or Plain) and fixes it behind the whole screen with a soft wash, and the shell's
header there is clear (no bar, only a light blur). Back to front:

- **Backdrop**: blurred (16px for controls, 28px for panels), saturated, and slightly brightened
  (dimmed in dark mode), so colour from the background glows through.
- **Refraction** (controls only, Chromium only): `useGlassRefraction` draws a displacement map
  for the element's own size and shape (`web/src/lib/glassMap.ts`) and runs it as an SVG filter
  on the backdrop, so the rim bends what is behind it like the edge of a lens. Other browsers
  get the blur alone. Panels skip it so text behind them never warps.
- **Tint**: a top-to-bottom gradient of white (light) or white at a few percent (dark); panels
  use a denser tint (white in light, the canvas colour in dark) so their text keeps contrast.
- **Specular rim**: a 1px gradient border (`::before`) bright at the top-left and bottom-right
  corners, almost clear on the sides; plus a 1px inner highlight along the top.
- **Sheen**: a soft radial highlight across the upper part (`::after`).
- **Depth**: an inner shadow at the bottom edge, a hairline outer edge, and a soft drop shadow.
- **Fallbacks**: without `backdrop-filter`, or with *Reduce transparency* on, the glass is a
  near-solid surface.

Inside a panel, solid surfaces of shared parts (`bg-surface`, `bg-raised`) turn translucent.
The `touch` variant (`@media (hover: none)`) shows what hover would reveal, such as the focus
tool names.

**Menus**: a right-click menu (`ContextMenu` in `web/src/components/ui/context-menu.tsx`, Radix;
long press on touch) is a small glass panel with 20px-ish corners (`rounded-2xl`), an uppercase
muted label per group, hairline separators, and a lens (`--glass-fill-active`) on the highlighted
item; a radio item shows an accent tick. First used for the Habits page's habit menu
([habits](../domain/habits.md#screens)). A trigger that opens it on long press is
`select-none` with the iOS callout off, so the press opens the menu, not the text selection.

## Motion

Transitions are soft, never snappy (Giorgio's design rule, December 2026,
[decision 0014](../decisions/0014-soft-motion.md)). In `web/src/index.css` a transition with no
duration of its own takes **300ms** on a long ease-out, `cubic-bezier(0.22, 1, 0.36, 1)`
(`--default-transition-duration`, `--default-transition-timing-function`), and the `ease-out`
utility is the same curve. Bigger changes take longer: colour and fill changes on the Habits
page 500ms, bars and charts that grow 700ms, and a week or month that comes in fades and rises
over 450ms (`.habits-enter`). A menu grows out of where it was opened over 260ms and fades
away over 160ms (`.menu-pop`). Layout changes ease too where the browser can (the Habits page's
panel width and chart columns, `transition-[grid-template-columns]`). Scroll-linked motion follows the scroll softly rather than 1:1 (Home's field of view,
[home](../domain/home.md)); Home's compact clock bar and focus tool names use 500ms on
`ease-soft` (the same curve, as a token). The flip clock's flap keeps its quick 280ms. With *reduce motion* the
entrance is off and `motion-safe:` transitions do not run. Exceptions are made only when
Giorgio asks for one.

## Library tiles

The Library home's category tiles (`web/src/components/library/CategoryIcon.tsx`) are the same
neutral rounded tile (`raised` fill, `line` border) with the category's glyph in the accent;
categories differ by glyph only. A title without a poster shows a neutral tile with a film icon.

## Status, empty, loading, and error states

Status uses the meaning colours above, with an icon or label. Empty states say what will appear
and how to get it there; loading uses skeletons; errors use `role="alert"`.
