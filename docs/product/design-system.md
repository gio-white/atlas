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
(`font-sans`), and **Space Mono** for small figures and chips (`font-mono`). Lora (`@fontsource/lora`, 400) stays for the
goal page's success description only; its file loads only on a page that uses it. Light mode uses the same palette's light values. Home's hero is the one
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
selected day, the active dock tile's tint and outline, badges with a count. It marks what you
can act on or where you are: primary buttons, links, the active dock item and tab, selection,
focus rings (`:focus-visible` and `ring-accent`), progress, the now line, rating stars. It is the
only accent outside charts.

**Section tones** — `blue` / `blue-strong` (`#005baf` / `#0074db` light, `#a8c8ff` / `#3491ff`
dark) for sleep, and `cyan` / `cyan-strong` (`#006875` / `#00a9bd` light, `#bdf4ff` / `#00c8e0`
dark) for screen time. Used for that section's heading icon and, for sleep, its bars on Home;
always beside the section's name, never for meaning.

**Sphere thinking** — `sphere-think`, the violet of `level-ambition`: Home's sphere while Atlas
works on what you said ([home](../domain/home.md)). The sphere otherwise uses the accent (Music),
`voice` (Voice) and `good` / `warn` / `bad` for a capture's result.

**Quest level tones** — one per quest level, used only on Quests and always beside the level's
icon or name (a `LevelTag` chip, an icon, a bar or ring of that level): `level-ambition`
(violet), `level-goal` (the accent), `level-milestone` (the blue tone), `level-chapter` (the cyan
tone), `level-side-quest` (magenta), `level-task` (muted). Completed still reads `good`.

Challenge tiers each have a metal, always beside the tier's name or on its badge: `tier-bronze`,
`tier-silver`, `tier-gold`, `tier-platinum`, `tier-diamond` (lighter in dark mode). A badge not
earned yet is a dashed outline in `muted` ([challenges](../domain/challenges.md#screens)).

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

The shell's navigation is a dock in liquid glass: a pane at the bottom centre with the five
destinations, a divider, and Settings, on every screen size
(`web/src/components/shell/Dock.tsx`). A dock item is an icon on a rounded square tile whose
label is its accessible name; with a mouse, pointing at it magnifies it and its neighbours
(`--dock-scale`, transforms only) and shows the name in a small glass label above. The active
one sits on a brighter lens (`glass-item`), its icon in the accent. Unless Settings →
Appearance → Dock is Always show, the dock hides to a small glass handle until you reach for it
([navigation](navigation.md#shell) has the exact rules).

**Icon tiles** (the owner's rule, December 2026): an icon you can press, or a highlight behind
one, sits on a square with rounded corners in the proportion of an Apple app icon, not in a
circle. Use the `squircle` utility (`index.css`) on square elements: the radius is 22.5% of
the side, and where the browser supports `corner-shape` it becomes a continuous (squircle)
corner at 32%. A tile that is not square (an icon with a label beside it, such as the focus
tools on Home or Focus in the header) keeps a fixed radius of about 22% of its height
(`rounded-lg` at 36px, 11px at 48px). Circles stay only where the circle carries meaning: a
task's done check, a habit's day letters, a calendar's date number, a timeline node, a badge.

**Concentric corners** (the owner's rule, December 2026): when a surface holds tiles, buttons or
any rounded inner element, the padding between them is the same on every side, and the outer
radius equals the inner radius plus that padding (inner radius = outer radius − padding). The two
curves then run parallel with an even gap all round. Use the `squircle-shell` utility: set
`--tile` (the inner element's side) and `--pad` on the surface, and it sets the padding and the
radius, with matching continuous corners where `corner-shape` is supported. The dock (`--tile`
48px, `--pad` 8px from 768px; 44px and 6px below) and Home's compact clock bar (36px, 6px) use
it. A pill holding pills (the glass segmented controls) already satisfies the rule. Check new
work against it: a container whose corners look tighter or looser than its contents is a defect.

**Dock motion**: the magnification is a spring stepped once per animation frame (time constant
55ms, frame-rate independent), not a CSS transition, which would restart on every pointer move
and stutter. Tile centres are measured once when the pointer enters, so moving it reads no
layout; the loop stops when every tile has settled. The pane slides in on a decelerating curve
(420ms, `cubic-bezier(0.32, 0.72, 0, 1)`) and out faster on an accelerating one (280ms), moving
as one composited layer.

Destinations with sub-pages show a row of text tabs under the destination title, the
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
  on the backdrop, so the edge bends what is behind it like the edge of a lens. Other browsers
  get the blur alone. Panels skip it so text behind them never warps.
- **Tint**: a top-to-bottom gradient of white (light) or white at a few percent (dark); panels
  use a denser tint (white in light, the canvas colour in dark) so their text keeps contrast.
- **No drawn edge** ([decision 0022](../decisions/0022-glass-without-edges.md)): no rim, no
  outline, no hairline. A pane parts from what is behind it by its tint, sheen, and shadow alone,
  and rows, chips, and tiles inside a glass panel keep their soft fill but lose their
  `border-line` outline (form fields keep theirs). A selected item or segment is a fill with a
  soft shadow, not a ring.
- **Sheen**: a soft radial highlight across the upper part (`::after`).
- **Depth**: an inner shadow at the bottom edge and a soft drop shadow.
- **Fallbacks**: without `backdrop-filter`, or with *Reduce transparency* on, the glass is a
  near-solid surface.
- **Solid cards**: **Settings → Appearance → Cards** is Frosted (the default) or Solid. Solid
  drops the backdrop blur from panels (`.glass-panel`) only, keeping their tint, sheen, and
  shadow; the background shows through sharp. Re-blurring what is behind every panel on each
  frame is the heaviest work while scrolling (about 3× the frame time on Home in a software-drawn
  test), so Solid is the smoother choice. Controls (navigation, focus tools) stay frosted. A
  device setting, `atlas-cards` (`web/src/lib/cardSurface.ts`), applied in `index.html` before
  paint as `data-cards` on `<html>`.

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

Motion is soft but short, so the app answers at once (Giorgio, December 2026: long transitions
made toggles feel slow; [decision 0019](../decisions/0019-quick-soft-motion.md), which replaces
the timings of [decision 0014](../decisions/0014-soft-motion.md)). In `web/src/index.css` a
transition with no duration of its own takes **150ms** on a long ease-out,
`cubic-bezier(0.22, 1, 0.36, 1)` (`--default-transition-duration`,
`--default-transition-timing-function`), and the `ease-out` and `ease-soft` utilities are the
same curve. The answer to a tap takes at most **200ms**: a switch's sliding thumb, colour and
fill changes, a chevron turning, a folding branch (`.fold`, rows 220ms and fade 180ms), the
outline on a quest picked in the tree, and a week or month coming in (`.habits-enter`, a 4px rise
over 200ms). Bars, rings, and charts that grow to a new value take **300ms**. A menu grows out of
where it was opened over 160ms and fades away over 160ms (`.menu-pop`). Layout changes ease too
where the browser can (the Habits page's panel width and chart columns,
`transition-[grid-template-columns]`). Scroll-linked motion follows the scroll softly rather than
1:1 (Home's field of view, [home](../domain/home.md)). Kept longer on purpose: the flip clock's
flap (280ms) and the Focus screen's controls fading in and out (500ms), which follow time or the
pointer resting rather than a tap. With *reduce motion* the entrance is off and `motion-safe:`
transitions do not run.

Springs come from **Motion** (`motion/react`, [decision 0026](../decisions/0026-habits-glass-matrix.md));
the presets are in `web/src/lib/motion.ts`: `SPRING_PRESS` (stiffness 420, damping 24, mass
0.8) for a pressed control rebounding, `SPRING_SOFT` for a panel opening or a layout settling,
`SPRING_PILL` for a lens gliding between options, and `FADE` (150ms, linear), what every one
of them becomes under *reduce motion*. The Habits matrix's glass, pills, column, rings, and
light pools are the `hm-` classes at the end of `web/src/index.css`, on two colours: peach
`#F5B084` and amber `#E87A3E` ([habits](../domain/habits.md#screens)).

## Layout stability

Every element has a place that nothing else can take from it (Giorgio's design rule, December
2026, [decision 0016](../decisions/0016-layout-stability.md)). A switch, a scrollbar, a message,
a badge, or text that changes length never moves the elements around it. The tools, in
`web/src/index.css`, `web/src/main.tsx`, and `web/src/components/ui/`:

- **Stable scrollbar gutter.** `html` has `scrollbar-gutter: stable`, so the page keeps room for
  its scrollbar whether or not it scrolls: going from a short page to a long one, or a list
  growing past the window, no longer slides the layout sideways. Every scrolling box
  (`overflow-y-auto`, `overflow-auto`) does the same. A dialog's scroll lock would add a margin
  the width of the scrollbar on top; `body[data-scroll-locked]` drops it. Overlay scrollbars
  (macOS by default, phones) take no room, so nothing changes there.
- **Views swap in place** (`StableSwap`). Views a switch chooses between (Home's Sleep and Screen
  time *Day / Week*) share one grid cell: the box is as big as the largest view, the others stay
  laid out but invisible, inert, and hidden from screen readers, and the chosen one fades in
  (150ms). Use it for any toggle whose views differ in height.
- **Reserved slots.** Something that comes and goes keeps its space: a line shown only sometimes
  is `invisible` rather than removed (Stats → This week's "Compared with the same days last
  week."), a row of actions keeps one button's height, a count badge keeps a
  two-digit slot while it loads or reads 0 (the Quests tabs' Inbox count), and a header that
  can gain a small button has that button's height (`min-h-7`, Habits' **Show all**).
- **Fixed-size cards with scrolling content.** A card whose list varies keeps one height and
  scrolls inside, the last rows fading out (`.scroll-fade`): Home's Habits and This week's
  sessions. Buttons that belong to the list sit in its header, not under it (**Plan a
  session**).
- **Floating messages** (`StatusToast`). A confirmation ("Session cancelled.") floats near the
  top of the window and fades out after five seconds instead of being inserted above the page.
  Its live region is always mounted, so screen readers still announce it.
- **Same weight when selected.** A selected chip or tab changes colour, not font weight, so its
  width never changes (habit form chips are always `font-medium`).
- **Text that varies stays on one line.** A label whose length depends on the data truncates
  (`truncate`, full text in `title`) rather than wrapping to a second line (Completion stats'
  "This week · Instagram under half an hour"). Numbers that change use `tabular-nums`.
- **Fonts before first paint.** `main.tsx` renders once the bundled faces are loaded (at most
  400ms), so text doesn't reflow and nudge the header, tabs, and dates when the fonts swap in.

Content that a filter or a page change replaces (picking a habit, another month) may change the
page's length; what sits above it and beside it does not move. The check is the browser's own
Layout Instability API: a Playwright script clicks each switch, tab, and arrow on every page at
desktop and phone width and lists the elements that moved.

## Library tiles

The Library home's category tiles (`web/src/components/library/CategoryIcon.tsx`) are the same
neutral rounded tile (`raised` fill, `line` border) with the category's glyph in the accent;
categories differ by glyph only. A title without a poster shows a neutral tile with a film icon.

## Status, empty, loading, and error states

Status uses the meaning colours above, with an icon or label. Empty states say what will appear
and how to get it there; loading uses skeletons; errors use `role="alert"`.
