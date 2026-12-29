# Design system

Colour tokens, typography, theme, the shell, and shared UI states. Component primitives live in
`web/src/components/ui/`; theme logic in `web/src/lib/theme.ts`; your colour in
`web/src/lib/brand.ts`; tokens in `web/src/index.css`.

## Visual system

The Cadence look (Giorgio's Home sketch, December 2026), now in Liquid Glass
([decision 0024](../decisions/0024-liquid-glass-design-system.md)): a dark night dashboard on a
deep obsidian-slate canvas (#0B0D11 at the top to #12151C at the bottom) with slow ambient light
pools, frosted glass cards with a specular rim, 32px card corners (`rounded-card`), capsule
buttons and tabs, glossy amber glass beads for counts (`.bead`), tabular numerals in headings,
one accent in your colour (peach unless you pick another), and two section tones (blue for sleep, cyan for screen time).
Every page in the shell uses the whole width inside the same margins, with 1.25rem between cards on Home and Prism.
It sits over the background chosen for Home, on the same calm cards
([decision 0027](../decisions/0027-one-colour-one-look.md)).

Type is two self-hosted faces (`@fontsource`, no font CDN): **Space Grotesk** for headings and
big figures (`font-display`; `h1`–`h3` use it by default) and **Ubuntu** for everything else
(`font-sans`). There are six text sizes and no others (Tailwind's own scale is switched off):

| Class | Size | Use |
| ----- | ---- | --- |
| `text-2xs` | 11px | chart labels, badges, small capitals |
| `text-xs` | 12px | captions, notes, meta lines |
| `text-sm` | 14px | rows, controls, most text |
| `text-base` | 16px | card titles, body text |
| `text-xl` | 20px | page headings, section titles |
| `text-3xl` | 32px | the one big figure of a card |

On a touch screen every text box, date box and menu of choices is `text-base` size (16px), whatever
its class: Safari on an iPhone zooms the page into anything smaller (`index.css`).

Clocks and the Focus space's displays set their own size. Days read "Mon 21 Dec" (`shortDay` in
`web/src/lib/dates.ts`) and times are 24-hour ("07:05"), whatever the device's locale.

Light mode uses the same palette's light values. Home's hero adds the day's dial and the month over that background. Theme is stored as `atlas-theme` and applied in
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

**Your colour** — `--brand` (`#e87a3e`, Peach) is the only warm colour written down. The accent,
the active pill (`--pill-*`), beads, glows, the lights behind the page, and the orb are all derived
from it, each with a fixed lightness, so contrast holds for any choice. **Settings → Appearance →
Colour** offers Peach, Gold, Rose, Violet, and Teal (`BRANDS` in `web/src/lib/brand.ts`), kept on the
device as `atlas-colour` and applied in `index.html` before paint. To change the default, change
`--brand` in `index.css` and `DEFAULT_BRAND` in `brand.ts`; to offer another, add a line to
`BRANDS`.

**One accent** — `accent` (your colour, dark on light and pale on dark) with `on-accent` for text
on it, and `accent-strong` for fills: progress bars and rings, the
selected day, the active dock tile's tint and outline, badges with a count. It marks what you
can act on or where you are: primary buttons, links, the active dock item and tab, selection,
focus rings (`:focus-visible` and `ring-accent`), progress, the now line, rating stars. It is the
only accent outside charts.

**Section tones** — `blue` / `blue-strong` (`#005baf` / `#0074db` light, `#a8c8ff` / `#3491ff`
dark) for sleep, and `cyan` / `cyan-strong` (`#006875` / `#00a9bd` light, `#bdf4ff` / `#00c8e0`
dark) for screen time. Used for that section's heading icon and, for sleep, its bars on Home;
always beside the section's name, never for meaning.

**Prism** (`web/src/components/prism/figure.css`) — `energy` / `energy-fill` (`#a66f00` / `#e0a92a` light,
`#f2c14e` dark), a warm yellow for the energy level's icon and bars, always beside the word Energy; and
`figure-over`, the gold of what an area does past 100, as a habit past its target. Areas have no colour of their
own: the figure is in your colour, and in a chart the one you look at is, with the others grey.

**Areas in the orb's menu** — one fixed colour each (`TONES` in
`web/src/components/orb/useOrbMenu.tsx`), always beside the area's name: the light from the orb onto the
section you point at, and the orb while you are inside that area. Nowhere else.

**The orb** — drawn on a canvas, so its tones are in `web/src/lib/glassOrb.ts` and
`brandTones` (`brand.ts`): your colour, quieter beside a dusk blue, at rest, your colour with an
Atlas sound, then fixed ones (green while it follows an input or a tab, cyan-blue #38BDF8 while
listening, violet while Atlas works, then green / amber / red), since it is drawn on a canvas and reads the same in both
themes ([home](../domain/home.md)).

**Quest level tones** — one per quest level, used only on Quests and always beside the level's
icon or name (a `LevelTag` chip, an icon, a bar or ring of that level): `level-ambition`
(violet), `level-goal` (the accent), `level-milestone` (the blue tone), `level-chapter` (the cyan
tone), `level-side-quest` (magenta), `level-task` (muted). Completed reads `done`.

Challenge tiers each have a metal, always beside the tier's name or on its badge: `tier-bronze`,
`tier-silver`, `tier-gold`, `tier-platinum`, `tier-diamond` (lighter in dark mode). A badge not
earned yet is a dashed outline in `muted` ([challenges](../domain/challenges.md#screens)).

**Meaning colours** — used only for what they mean, and never alone: each sits next to an icon
or a label that says the same thing.

| Token | Means | Example |
| ----- | ----- | ------- |
| `done` (your colour) | done or kept | a ticked habit, a finished task, Session done ✓ |
| `good` (green) | good or ahead, never done | "Ahead", a change for the better, Good screen time |
| `warn` (amber) | needs attention | Unconfirmed sessions, the As of date while another day is chosen, skipped |
| `bad` (red) | overdue, over a cap, or an error | "Overdue · 12 Nov", screen total over its cap, `role="alert"` messages |

**Chart colours** — used only inside charts and their legends, defined once in `index.css`.

| Token | Light | Dark | Use |
| ----- | ----- | ---- | --- |
| `series-1` | `#2a78d6` | `#3987e5` | time asleep on Prism → Sleep |
| `data-good` / `data-neutral` / `data-bad` | `#1baf7a` / `#a8a29e` / `#e34948` | `#199e70` / `#64748b` / `#e66767` | Good / Neutral / Bad screen time |
| `stage-deep` / `stage-light` / `stage-rem` / `stage-awake` | `#6250d6` / `#1baf7a` / `#2a78d6` / `#eda100` | `#9085e9` / `#199e70` / `#3987e5` / `#c98500` | sleep stages |

Rules for charts:

- Bars, not donuts: shares of a whole are named bars, longest first (`ShareBars`), and a week is
  seven small bars on one scale (`DayBars`), both in `web/src/components/prism/Bars.tsx`.
- Screen time is always coloured by its judgment, Good, Neutral, or Bad, on every page.
- What was done or kept is drawn in `done`, sleep in the blue tone, devices in the cyan tone.
- Every chart with two or more colours has a legend, and text stays in `ink` / `muted`, never in
  a chart colour.
- A night with no stages, and a missing value, is drawn in `data-neutral` or a quiet stub, not in
  a stage colour.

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

The shell's navigation is a floating glass rail at the bottom centre with the orb in its middle and three
destinations on each side, two with their names on a phone (`web/src/components/shell/Dock.tsx`; with the orb off all
six, a hair-thin divider, `.dock-divider`, and Settings). It is a 22px rail, 6px of padding, and
44px tiles (52px wide from 768px) with 16px corners, whose label is the accessible name; with a
mouse, the name slides out above the tile over the page. Icons rest dim (`--glass-ink-dim`); the page
you're on has its icon in your colour on a soft highlight (`RailHighlight`,
`web/src/components/glass/RailHighlight.tsx`, `.dock-current`), and a second one glides to the
tile you point at. The icons are drawn in `DockIcons.tsx` after Lucide's, in
parts that move. Unless Settings → Appearance → Dock is Always show, the dock hides to a small
glass handle until you reach for it ([navigation](navigation.md#shell) has the exact rules).

**One corner rule for buttons** (the owner's rule, 27 December 2026,
[decision 0037](../decisions/0037-designs-start-in-the-playground.md); it replaces the rounded squares of
decision 0021): on every page a button with words is a capsule and a button with only an icon is a
circle, both `rounded-full`. What is not a button keeps the corners of its kind: a row, a menu item, a
session or a tile that fills a grid, and the tiles inside a rail (the dock, the picture
tray), which follow the next rule.

**Concentric corners** (the owner's rule, December 2026): when a surface holds tiles, buttons or
any rounded inner element, the padding between them is the same on every side, and the outer
radius equals the inner radius plus that padding (inner radius = outer radius − padding). The two
curves then run parallel with an even gap all round. The dock
is 22px around 16px tiles with 6px of padding, and the picture tray in Focus 24px around 16px tiles with 8px. A capsule holding capsules (the glass segmented controls, the header's
pills) already satisfies the rule. Cards
are `rounded-card` (32px); a chip or tile inside a card with 16px padding is `rounded-2xl` (16px). Check new
work against it: a container whose corners look tighter or looser than its contents is a defect.

**Dock motion** (Motion, `motion/react`):

- **Highlight**: the dock's `RailHighlight` has one `layoutId`, so it glides from the old item to the
  new on a spring (stiffness 420, damping 34), on the press, before the next page has loaded.
- **Pill morph** (the section tabs, the switches, and the calendar's chosen day): every active tab renders a `MorphPill` with one `layoutId`, so
  the pill glides on `PILL_SPRING` (stiffness 380, damping 28, mass 0.9). While it glides, its
  speed, read once per frame, stretches it along the path (up to 18%) and squeezes it a little
  across; on landing the stretch springs back to round.
- **Icon motions** (on hover, and once when a page opens): Home's roof lifts, the map unfolds,
  the swap arrows shift apart, the small prism inside the larger turns and grows, the leaning book stands
  up, the gear turns 90°.
- **Press detent**: a tile sinks to 0.94 with a deeper inner shade and springs back past 1
  (about 1.03) on release. Elsewhere the `press` utility does the same in CSS (the `scale`
  property, so it never fights a translate).
- **Badge inertia**: the Inbox bead (`.bead`) lags a beat behind the highlight when it moves, and a
  new count pops in with an overshoot while the old one collapses.
- **Sliding**: the pane slides in on a decelerating curve (420ms,
  `cubic-bezier(0.32, 0.72, 0, 1)`) and out faster on an accelerating one (280ms), as one
  composited layer. It never fades: a parent with an opacity below 1, or `will-change: opacity`, cuts
  the glass off from the page behind it and its blur stops.

The header (`Header.tsx`) is the same compact row on every page but Home: the date in a frosted
capsule (the As of control, which unfolds a small glass calendar; amber while another date is chosen), the page title (`TitleTrail`:
the destination's dock icon in amber-peach on a small warm glass bead, `.title-bead`, then the
title in bold Space Grotesk, with the page above as a quiet link and a chevron on a detail page:
"Library › Books"), the section's tabs centred as a glass segmented control
(`web/src/components/glass/SegmentedNav.tsx`, one capsule, a segment per tab, the warm
`MorphPill` under the active one, an etched `.glass-divider` before Quests' Plan, the Inbox count
on a bead), then **Focus** and **Full screen** (round glass icon buttons), **Speak** (a cyan glass pill,
`.voice-pill`) and **Add** (a quiet pill, `.add-pill`, so it never competes with the page's own filled
button); in dark Speak is tinted glass with a back-glow (#38BDF8 at 25% fill, 40% border), in light
the solid voice colour. Where the tabs don't fit beside the buttons
(a tablet), the tabs scroll sideways; the date, the icon, and the buttons keep their room. The header's rows keep one height on every page, and Home reserves the same
room, so changing page never moves the page under it. Pages never repeat their title in their body; they open with their description and
actions. On Home **Style** stands in for the date and Focus and the header has no title. A
fading hairline runs under the header, the same frosted bar on every page. Focus (`/focus`) sits
outside the shell, over the same softened background, with the same glass panels, capsules and play
bead ([focus](../domain/focus.md)). Behaviour and
wording: [navigation](navigation.md#shell).

On a phone the header is one row of 68px (`PhoneHeader.tsx`): the tabs with short names, or the date on Home, and a round
44px Add.

## Phone

A phone (under 48rem, `usePhone`) has its own Home, Habits, Plan and header
([decision 0041](../decisions/0041-a-phone-has-its-own-arrangement.md)). They share `web/src/components/phone/`:

- **Card** (`PhoneCard`): a glass pane with 28px corners, 16px of padding and 12px between cards, closer than the
  desktop's 32 / 20 / 20. A title leads to its page; a figure can stand beside it. No icon.
- **Week strip** (`WeekStrip`): seven days to press, each with a bar for what it holds, filled as far as it is done.
- **Windows**: every dialog slides up from the bottom, as wide as the screen, with a handle and 28px corners at the top
  (`[data-slot="dialog-content"]` in `index.css`). Its buttons go in `DialogActions`, the main one last: they stay in view
  at the foot while the rest scrolls. With less motion it appears in place. `PhoneSheet` is a dialog for these pages.
- What you press often is 44px or more. Seven days in a row are each as wide as they can be (`[--tap:0px]`).

Menus use `web/src/components/ui/dropdown-menu.tsx` (Radix dropdown menu). A menu whose items
open a dialog is not modal, so the page stays clickable after the dialog closes.

## Liquid glass

One glass treatment, `.glass` in `web/src/index.css`, rendered by `Glass`
(`web/src/components/glass/Glass.tsx`). It is used for the floating navigation, Home's focus
tools rail, and every card on every page (`Card`, `variant="panel"`). Every page in the shell sits
over the background chosen for Home: `ChosenBackdrop` (`web/src/components/glass/ChosenBackdrop.tsx`) reads that choice (a scene,
your own photo, or Plain) and fixes it behind the whole screen with a soft wash, and the shell's
header there is clear (no bar, only a light blur). Back to front:

- **Backdrop**: blurred (28px for controls, 40px for panels), saturated 180%, and slightly
  brightened (dimmed in dark mode), so colour from the background glows through.
- **Refraction** (controls only, Chromium only): `useGlassRefraction` draws a displacement map
  for the element's own size and shape (`web/src/lib/glassMap.ts`) and runs it as an SVG filter
  on the backdrop, so the edge bends what is behind it like the edge of a lens. Other browsers
  get the blur alone. Panels skip it so text behind them never warps.
- **Tint**: a top-to-bottom gradient of white (light) or white at a few percent (dark); panels
  use a denser tint (white in light, the canvas colour in dark) so their text keeps contrast.
- **Tint in dark**: the Liquid Glass fill, `rgba(28, 30, 36, 0.55)` give or take, over the
  obsidian canvas (#0B0D11 at the top to #12151C at the bottom, `--canvas` / `--canvas-low`).
- **Specular rim** ([decision 0024](../decisions/0024-liquid-glass-design-system.md), replacing
  0022's "no edge"): 1px of light along the top (`--glass-rim-top`, white at 18% in dark) and a
  fainter one along the bottom (6%), drawn as inset shadows inside the shape, never an outline.
  Rows, chips and tiles inside a glass panel still lose their `border-line` outline.
- **Pointer light** (`useSpecularLight`, one listener for the app): the glass under the pointer
  or finger gets a faint, wide radial light at that point (260px, white at 2.5% in dark, 8% in
  light, `--glass-spec`) and a slightly brighter stretch of its rim (`.glass::before`, a 1px
  masked ring, white at 18% in dark, 40% in light, `--glass-spec-rim`), fading in and out over
  400ms (`--spec`, a registered property). It is a hint of where the pointer is, never a
  spotlight (Giorgio, 2026-12-28). The Habits matrix's card sheen (`.hm-sheen`) uses the same
  strength (`--hm-sheen` is `--glass-spec`).
- **Sheen**: a soft radial highlight across the upper part (`::after`).
- **Depth**: an inner shadow at the bottom edge and a soft drop shadow.
- **Fallbacks**: without `backdrop-filter`, or with *Reduce transparency* on, the glass is a
  near-solid surface.
- **Calm pages**: on every page but Home the picture is drawn once, 72 pixels wide, and stretched,
  which blurs it for free, and the cards there do not blur (`main[data-calm]`). They look the same
  and scrolling costs about a quarter of what it did (Habits: 138ms to 30ms a frame in a
  software-drawn test).
- **Solid cards** (Home): **Settings → Appearance → Cards** is Frosted (the default) or Solid. Solid
  drops the backdrop blur from panels (`.glass-panel`) only, keeping their tint, sheen, and
  shadow; the background shows through sharp. Re-blurring what is behind every panel on each
  frame is the heaviest work while scrolling (about 3× the frame time on Home in a software-drawn
  test), so Solid is the smoother choice. Controls (navigation) stay frosted. A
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
outline on a quest picked on the map (its branches glide to a new place over 420ms). Bars, rings, and charts that grow to a new value take **300ms**. A menu grows out of
where it was opened over 160ms and fades away over 120ms (`.menu-pop`). Layout changes ease too
where the browser can (the Habits page's panel width and chart columns,
`transition-[grid-template-columns]`). Kept longer on purpose: the flip clock's
flap (280ms) and the Focus screen's controls fading in and out (500ms), which follow time or the
pointer resting rather than a tap. With *reduce motion* the entrance is off and `motion-safe:`
transitions do not run.

**Coming and going.** What opens over the page arrives softly and leaves faster than it came, following
Apple's guidance to keep such motion brief and never make people wait for it. Only opacity and
transforms move. The classes are in `web/src/index.css`:

| What | Arrives | Leaves |
| ---- | ------- | ------ |
| A window (`Dialog`, `.window-pop`) and its shade (`.window-shade`) | 240ms, growing from 96% | 160ms, to 98% |
| A window on a phone | 360ms, up from the bottom | 220ms, back down |
| The task drawer (`.drawer-pop`) | 340ms from the right, on the dock's curve | 220ms, back to the right |
| A menu (`.menu-pop`) | 160ms, out of its button | 120ms |
| A floating message (`StatusToast`) | 200ms, down 4px | 200ms |
| The loading placeholder (`.page-loading`) | 240ms after a wait of 120ms, so a quick answer never flashes it | with the page |

A closing window keeps what it showed until it is gone (`useKept`). One that is rendered only while it is
open (`{thing && <ThingDialog />}`) sits in `<Leaving>`, or it would vanish; both are in
`web/src/components/ui/leaving.tsx`. A menu that is fading away leaves the focus in the window its item
opened. Buttons, links and labels ease their colours over 150ms by default, from the base layer. A
`<details>` opens and closes to its height over 220ms where the browser can.

**Liquid Glass motion** ([decision 0024](../decisions/0024-liquid-glass-design-system.md)):
springs from Motion (`motion/react`) for the dock and tabs (see [Shell](#shell)). A page opened from
a link starts at its top; Back and Forward return to where you were. Changing page
shifts a pane of glass (`PageTransition`): the old one fades out over 120ms where it was (at once when
it was scrolled, since the window returns to the top), and 50ms after it starts the new page fades in,
rising 8px, over 260ms. Nothing blurs while it moves, since that would draw the whole page again for
every frame; once in
place the page keeps no transform. The header's title and tabs fade in with it (`.appear`), and
the picture behind the pages stays drawn while you are on Home, so it fades in and out too. Behind every page two ambient light pools drift
over about a minute (`AmbientLight`, `.ambient`): your colour for focus and progress,
cool slate-blue (#6C7A96) for reflection, balanced by the page (Prism leans blue, Settings dims
both). With *reduce motion* (`MotionConfig reducedMotion="user"`), page changes are a plain
cross-fade, the pills jump, icons do not play or sink, and the pools hold still.

Shared spring presets ([decision 0026](../decisions/0026-habits-glass-matrix.md)) are in `web/src/lib/motion.ts`: `SPRING_PRESS` (stiffness 420, damping 24, mass
0.8) for a pressed control rebounding, `SPRING_SOFT` for a panel opening or a layout settling,
`SPRING_PILL` for a lens gliding between options, and `FADE` (150ms, linear), what every one
of them becomes under *reduce motion*. The Habits matrix's glass, pills, column, rings, and
light pools are the `hm-` classes at the end of `web/src/index.css`, in your colour ([habits](../domain/habits.md#screens)).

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
  is `invisible` rather than removed (Prism → This week's "Compared with the same days last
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

## Buttons and switches

- **Buttons** (`ui/button.tsx`) are capsules. A page has at most one filled button (the accent), its
  own main action, such as **New goal** or **New habit**. The rest, the header's **Add** included, are
  quiet fills or text. An icon alone is a circle ([Shell](#shell)).
- **Switch between a few options**: always `Segmented` (`web/src/components/glass/Segmented.tsx`), a
  glass capsule with the warm pill under the chosen option (Day / Week, Week / Month, theme, cards).
- **Filter chips** stay chips: they add up, a switch does not.

### Touch areas

On a touch screen (`hover: none`) every button and link reacts 44px round its middle, whatever size it is
drawn (Giorgio's pick 8 A in the phone review, 2026-12-27: larger areas, same look). One rule in
`web/src/index.css` gives each a clear box behind it, so a new button needs nothing. Three things to know:

- **Packed controls** (calendar days, a habit's month, the hours of the plan) put `[--tap:0px]` on their
  group: with no room between them, a larger area would take the neighbour's press.
- **A row that scrolls sideways** cuts the area off, so it gets room above and below that it takes back
  in margin: `touch:-my-1 touch:py-1`. A name cut short with an ellipsis (`truncate`) does the same.
- **Menus of choices** (`select`) can't have one and stay as tall as they are drawn.

A card's stretched link (`after:absolute after:inset-0`) is left alone: it is already one large area.

## Settings pages

`web/src/components/settings/SettingsList.tsx`: `SettingsPage` is one centred column, 760px wide;
`SettingsGroup` is a titled card of rows; `SettingsRow` has its name (and a hint) on the left and
its control on the right, or the control under it when it is wide (`stacked`).

## Pictures in the Library

Covers sit on glass cards, 16px corners inside the card's 32px with 16px of padding. A picture is never
cropped to fit: a square or wide one in a tall frame is shown whole over a blurred copy of itself. A
title without a picture shows its kind's icon on a pane lit softly in your colour (`.no-cover`); see
`web/src/components/library/Posters.tsx`.

**Toolbar fields** (`web/src/components/library/fields.tsx`): a search box or a list to pick from that
stands on the page, outside a form, is a quiet capsule (`CapsuleInput`, `CapsuleSelect`) like the
buttons beside it. Fields in a form keep the outlined box.

A date or time field with no Save button is a `WhenInput`: typing counts when you leave the field or
press Enter, a day picked from the browser's calendar at once.

## Status, empty, loading, and error states

Status uses the meaning colours above, with an icon or label. Empty states say what will appear
and how to get it there; loading uses skeletons; errors use `role="alert"`.
