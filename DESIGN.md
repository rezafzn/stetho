# DESIGN.md — Stetho Design System

> **Status:** Active — applied across `3d_leak_sim/web/index.html`, `css/app.css`, `js/app.js`, `js/detection_tab.js`, and `js/custom_select.js`.

This document defines the visual language for **Stetho** (3D Can Leak Simulation & Acoustic Detection UI). It blends:
- The **layered charcoal precision card aesthetic** (crisp `1px` hairlines, compact status pills, discrete cell/timeline data visualizations, calm semantic color accents, high-contrast action hierarchy).
- Stetho's **Chrome-style tab shading** (`#050505` recessed strip, `#1a1a1a` raised active tab, subtle `inset` top rim highlight, and concave `radial-gradient` bottom fillets merging into a continuous shelf bar).

---

## 1. Design Principles

1. **Surface Depth Over Drop Shadows** — Separate regions with calibrated dark charcoal steps (`#000000` → `#050505` → `#0a0a0c` → `#121316` → `#1a1a1a`), hairline borders, and subtle top inner highlights (`inset 0 1px 0 rgba(...)`) instead of heavy shadows or glows.
2. **Restrained, Semantic Color** — Neutrals carry 90% of the chrome. Saturated hues are reserved for status, categorical data, and active focus indicators.
3. **Sans-Serif Everything + Tabular Numbers** — Every UI label, telemetry readout, badge, timestamp, and canvas axis tick uses `Inter` (sans-serif). All numeric values enforce `font-variant-numeric: tabular-nums` to prevent layout jitter during live streaming.
4. **High-Density Clarity** — Compact spacing, crisp micro-icons (`13–14px`), and tight alignment let operators read status, waveforms, heatmaps, and logs at a glance.
5. **Tactile Shading Continuity** — Raised controls (`#1a1a1a`), Chrome-style active tabs, and floating popovers share the same top-rim light source (`rgba(255, 255, 255, 0.08–0.10)`).

---

## 2. Color Tokens (CSS Custom Properties)

### 2.1 Surfaces & Backgrounds

| Token | Value | Role / Usage |
|---|---|---|
| `--bg-canvas` | `#000000` | Pure black 3D viewport & acoustic heatmap plot ground |
| `--bg-strip` | `#050505` | Recessed Chrome-style tab strip & outer chrome frame |
| `--bg-recessed` | `#0a0a0c` | Inset log wells, code/raw output wells, empty grid cells |
| `--bg-panel` | `#0d0e10` | Sidebars, control panels, telemetry footer rail |
| `--bg-card` | `#121316` | Primary elevated cards (KPI cards, status cards, plot frames) |
| `--bg-surface` | `#1a1a1a` | **Signature shaded surface:** active Chrome tab, tab shelf bar, active segmented pill |
| `--bg-surface-hover` | `#222327` | Hover state for raised buttons & controls |
| `--bg-popover` | `#1b1c1f` | Floating tooltips, inspection popovers, dropdown menus |
| `--bg-hover-ghost` | `rgba(255, 255, 255, 0.07)` | Inactive Chrome tab hover pill & ghost button hover |

### 2.2 Borders & Highlights (Top-Rim Shading)

| Token | Value | Role / Usage |
|---|---|---|
| `--border-hairline` | `rgba(255, 255, 255, 0.07)` | Default card/panel divider & subtle inner rules |
| `--border-subtle` | `rgba(255, 255, 255, 0.11)` | Standard input, button, pill, and structural borders |
| `--border-strong` | `rgba(255, 255, 255, 0.20)` | Focused/hovered controls, popovers, emphasized dividers |
| `--border-tab-sep` | `rgba(255, 255, 255, 0.16)` | Vertical separator between inactive Chrome tabs |
| `--rim-soft` | `inset 0 1px 0 rgba(255, 255, 255, 0.05)` | Subtle top-edge highlight on primary cards (`--bg-card`) |
| `--rim-tab` | `inset 0 1px 0 rgba(255, 255, 255, 0.09)` | Top-edge highlight on active Chrome tabs & raised pills |

### 2.3 Text Hierarchy

| Token | Value | Contrast vs `#121316` | Role / Usage |
|---|---|---|---|
| `--text-primary` | `#f2f3f5` | ~16.5:1 | Headings, KPI values, active tabs, primary values |
| `--text-secondary` | `#a4a9b3` | ~7.4:1 | Labels, button text, inactive tabs, log body |
| `--text-muted` | `#747984` | ~3.9:1 | Micro-labels, axis ticks, timestamps, unit hints |
| `--text-on-inverse` | `#0b0c0e` | — | Text on high-contrast primary CTA (`--cta-bg`) |

> **Review note:** `--text-muted` at `#747984` is readable for secondary hints; bump to `#8a8f9a` (~5.3:1) if you want strict WCAG AA on every small metadata label.

### 2.4 Semantic & Categorical Accents

| Token | Solid | Soft Fill (Badge/Pill) | Soft Border | Role / Stetho Mapping |
|---|---|---|---|---|
| `--ok` | `#4cc38a` | `rgba(76, 195, 138, 0.14)` | `rgba(76, 195, 138, 0.30)` | Pass, healthy array, active tab icon, `live` pill |
| `--bad` | `#f05a5f` | `rgba(240, 90, 95, 0.14)` | `rgba(240, 90, 95, 0.32)` | Leak detected, alert, fault, failed event |
| `--warn` | `#e5a93c` | `rgba(229, 169, 60, 0.14)` | `rgba(229, 169, 60, 0.32)` | Kicker actuation, budget warning, compaction/threshold hint |
| `--info` | `#5b9dff` | `rgba(91, 157, 255, 0.14)` | `rgba(91, 157, 255, 0.30)` | Active playhead, beamforming selection, config event |
| `--cat-teal` | `#2cc990` | `rgba(44, 201, 144, 0.14)` | `rgba(44, 201, 144, 0.28)` | Acoustic / signal processing channel category |
| `--cat-violet` | `#9c7ce8` | `rgba(156, 124, 232, 0.14)` | `rgba(156, 124, 232, 0.28)` | System / reference / secondary category |
| `--cat-magenta` | `#c062d6` | `rgba(192, 98, 214, 0.14)` | `rgba(192, 98, 214, 0.28)` | Diagnostic / inspection event category |
| `--cta-bg` | `#f2f3f5` | — | — | Primary high-contrast action button (e.g., `Approve` / primary `Play`) |

### 2.5 Special Patterns

| Pattern | CSS Value | Usage |
|---|---|---|
| `--pattern-hatch` | `repeating-linear-gradient(-45deg, rgba(255,255,255,0.09) 0 4px, transparent 4px 8px)` | Standby / waiting / idle intervals (e.g., conveyor idle or unallocated window) |

---

## 3. Typography Tokens

All elements — UI chrome, KPIs, telemetry strips, tables, and HTML `<canvas>` axes — use the same sans-serif family.

```css
--font-sans: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
--font-mono: var(--font-sans); /* Intentionally aliased to sans-serif per project preference */
```

### Type Scale

| Token | Size | Weight | Line Height | Tracking | Usage |
|---|---|---|---|---|---|
| `--text-kpi` | `26px` | `500` | `1.12` | `-0.02em` | Large KPI counters (`Can Count`, `Pass`, `Leak Count`) |
| `--text-stat` | `20px` | `500` | `1.15` | `-0.015em` | Card stats (`420 ms`, `Max dB` badge) |
| `--text-title` | `16px` | `600` | `1.25` | `-0.01em` | Top-level view headings |
| `--text-card-title` | `13px` | `600` | `1.3` | `0` | Card headers (`System Log`, `Array Health`) |
| `--text-body` | `13px` | `400` | `1.4` | `0` | Default body, descriptions, form labels |
| `--text-control` | `12px` | `500` | `1` | `0` | Buttons, tabs, dropdowns, compact controls |
| `--text-label` | `11px` | `500` | `1.2` | `0.02em` | Field labels, legend items, telemetry keys |
| `--text-micro` | `10px` | `500` | `1.1` | `0.03em` | Badges, status chips, canvas axis ticks |

### Numeric Rule

Apply globally to all numeric elements:
```css
font-variant-numeric: tabular-nums;
```

---

## 4. Spacing, Radii & Elevation

### 4.1 Spacing Scale (`4px` base grid, `2px` micro step)

| Token | Value | Typical Use |
|---|---|---|
| `--space-1` | `4px` | Icon-to-text gap (tight), badge padding |
| `--space-2` | `6px` | Chip/button row gaps, control row spacing |
| `--space-3` | `8px` | Inner card padding (compact), stack gaps |
| `--space-4` | `12px` | Panel padding, card padding (standard), grid gutters |
| `--space-5` | `16px` | Section padding, card-to-card spacing |
| `--space-6` | `20px` | Major layout gutters |

### 4.2 Border Radius

| Token | Value | Typical Use |
|---|---|---|
| `--radius-xs` | `3px` | Log badges, discrete waffle cells (`2px–3px`) |
| `--radius-sm` | `6px` | Inputs, selects, compact buttons, inner hover pills |
| `--radius-md` | `8px` | Primary buttons, Chrome subtabs (top corners), segmented shells |
| `--radius-lg` | `10px` | Chrome main tabs (top corners), popovers, tooltips |
| `--radius-xl` | `12px` | Primary cards (`--bg-card`), chart/plot containers |
| `--radius-pill` | `999px` | Status pills (`live`, `Completed`, `PASS`, `LEAK`) |

### 4.3 Elevation & Shadows

| Token | Value | Usage |
|---|---|---|
| `--shadow-none` | `none` | Flat recessed wells (`--bg-recessed`) |
| `--shadow-card` | `var(--rim-soft)` | Standard cards (`--bg-card` + hairline border) |
| `--shadow-active-tab` | `var(--rim-tab)` | Active Chrome tab (`--bg-surface`) |
| `--shadow-popover` | `0 12px 32px rgba(0, 0, 0, 0.55), 0 0 0 1px var(--border-strong), var(--rim-tab)` | Floating inspection tooltips & dropdown menus |

---

## 5. Core Component Patterns

### 5.1 Chrome-Style Tabs (Primary & Sidebar)
- **Topbar (`Simulation` / `Detection`):**
  - Strip: `--bg-strip` (`#050505`), bottom shelf `3px solid var(--bg-surface)` (`#1a1a1a`) with `box-shadow: 0 1px 0 var(--border-subtle)`.
  - Dimensions: `height: 34px`, `min-width: 136px`, `border-radius: 9px 9px 0 0`, `10px` concave `radial-gradient` bottom fillets.
- **Sidebar (`Object` / `Sensor` in Detection):**
  - Strip: **`transparent`** (blends seamlessly into `--bg-panel: #0d0e10` — no recessed black box), edge-to-edge bleed (`margin: 0 -12px; padding: 2px 12px 0;`), bottom shelf `3px solid var(--bg-surface)` (`#1a1a1a`) with `box-shadow: 0 1px 0 var(--border-hairline)`.
  - Dimensions: `height: 30px`, `flex: 1`, `border-radius: 8px 8px 0 0`, `8px` concave `radial-gradient` bottom fillets.
- **Shared states:**
  - Inactive tab: transparent, `--text-secondary`, fading `1px` vertical divider (`--border-tab-sep`) between adjacent inactive tabs, rounded ghost hover pill (`--bg-hover-ghost`).
  - Active tab: `--bg-surface` (`#1a1a1a`), `--text-primary`, `--rim-tab` top inner highlight, active inline SVG icon tinted `--ok` (`#4cc38a`).
  - Accessibility: `role="tablist"`, `role="tab"`, `aria-selected`, `:focus-visible` outline (`2px solid var(--ok); outline-offset: -2px`).

### 5.2 Elevated Precision Cards & Controls Rhythm
- **Cards (`.detect-status-card`, `.kpi-card`, `.settings-accordion`):** `--bg-card` (`#121316`), `border: 1px solid var(--border-hairline)`, `border-radius: var(--radius-lg)` (`10px`), `box-shadow: var(--rim-soft)`.
- **Controls sidebar (`.controls`):** generous breathing room (`padding: 14px 16px 24px`), section headers (`h2`) separated by `margin: 18px 0 12px; padding-top: 14px; border-top: 1px solid var(--border-hairline);` (`:first-child` omits top border/margin).
- **Peak badge (`.maxdb-badge`):** `--bg-card`, `--radius-md`, `--rim-soft`. Alert state uses `--bad-soft`, `--bad-border`, and `--bad` text (no flat dark-red overrides).
- **Log entries (`.detect-log-list li`):** `5px 0` padding with subtle bottom hairline (`rgba(255, 255, 255, 0.035)`). Status badges (`.log-badge`) use semantic soft fills/borders (`--ok`, `--bad`, `--warn`, `--info`).

### 5.3 Status Pills & Chips
- `border-radius: var(--radius-pill)`, `padding: 3px 9px`, `font-size: var(--text-label)`, `font-weight: 500`.
- Uses matching tinted background + border + solid text from Section 2.4 (e.g., `PASS` uses `--ok`, `LEAK` uses `--bad`, `BUDGET_OPEN` uses `--warn`).

### 5.4 Buttons, Checkboxes & Viewport HUD
- **Secondary / Default:** `--bg-surface` (`#1a1a1a`), `border: 1px solid var(--border-subtle)`, `border-radius: var(--radius-sm)`, subtle `--rim-soft`. Hover shifts to `--bg-surface-hover` and `--border-strong`.
- **Ghost / Toolbar:** transparent background, `--text-secondary`, hover fills `--bg-hover-ghost`.
- **Primary High-Contrast CTA (`#btn-run`, `#t2-run`):** `--cta-bg` (`#f2f3f5`), `--text-on-inverse` (`#0b0c0e`), `border-radius: var(--radius-sm)`, `font-weight: 600`. Use sparingly (at most one primary action per group).
- **Checkboxes:** `14px × 14px`, `accent-color: var(--info)`, `cursor: pointer`, `gap: 8px` with label.
- **Viewport HUD toggle chips (`.toggles label`):** translucent `rgba(13, 14, 16, 0.78)` with `border: 1px solid var(--border-hairline)`, `border-radius: var(--radius-sm)`, `padding: 4px 8px`, `backdrop-filter: blur(6px)`.
- **Segmented Toggle (planned, e.g. `0.5x | 1x | 2x`):** recessed pill container (`--bg-recessed`) with `--bg-surface` active segment and `--rim-tab`.

### 5.5 Floating Popover / Inspection Tooltip
- Background `--bg-popover` (`#1b1c1f`), `border-radius: var(--radius-lg)`, `box-shadow: var(--shadow-popover)`.
- Header with semantic icon + title + optional inline action (`Retry` / `Pin`), concise 1–2 line description, bottom row of tabular metadata (`2.8s · 84.2 dB · err 3.1 mm`).

### 5.6 Data Visualization Primitives (Adapted for Stetho)
- **Discrete Cell Grid (Waffle Meter — planned):** rounded square cells (`border-radius: 3px`, `2px–3px` gap) colored by semantic category with a subtle dashed threshold line and muted empty cells. Directly reusable for **64-channel mic array health**, **conveyor lot pass/leak history**, or **processing buffer load**.
- **Timeline / Budget Strips (planned):** rounded bar segments (`border-radius: 5px`) using semantic fills + `--pattern-hatch` for waiting/idle intervals + crisp `--info` vertical playhead line. Directly reusable for **kicker timing budget (`T_need` vs `T_available`)**.
- **Stacked Proportional Bar (planned):** slim `6px` rounded bar with legend dots below showing tabular values (e.g., pass / leak / pending breakdown).

### 5.7 Semantic Gradient Sliders
- **Structure (never use negative margins):** Every slider wraps its label and readout inside `<span class="slider-head"><span class="slider-label">…</span><span class="slider-val mono">…</span></span>` above the `<input type="range">`, with `gap: 9px; margin-bottom: 16px;` (`7px` / `12px` under `760px` height).
- **Track & Thumb (flat, zero shadows):**
  - Track: `height: 6px`, `border-radius: 999px`, `border: none`, **zero `box-shadow`**.
  - Masking: full-scale left-to-right gradient (`--slider-grad`) layered under a dynamic `--pct` dark overlay (`linear-gradient(to right, transparent var(--pct), rgba(10, 10, 12, 0.84) var(--pct))`) so the visible color always matches the true scale position. Synced via `syncSliderVisual(el)` on drag, initial config load, and live WebSocket state updates.
  - Thumb: `14px × 14px` circle, `background: var(--text-primary)`, `border: 2px solid var(--bg-panel)`, **zero `box-shadow`**, subtle `transform: scale(1.14)` on hover/active.
  - Focus: `outline: 2px solid var(--ok); outline-offset: 4px;` on `:focus-visible` only.
- **Color Semantics (Left → Right):**

| Slider ID | Control | Gradient | Meaning |
|---|---|---|---|
| `#sl-prob` | Leak probability | `#4cc38a` → `#e5a93c` → `#f05a5f` | `0%` green (no leak / good) → `100%` red (all leak / bad) |
| `#sl-snr` | SNR | `#f05a5f` → `#e5a93c` → `#4cc38a` | `0 dB` noisy (bad) → `40 dB` clean (good) |
| `#sl-speed` | Belt speed | `#4cc38a` → `#5b9dff` → `#e5a93c` | Calm speed → fast / tighter timing budget |
| `#sl-pitch` | Can pitch | `#e5a93c` → `#5b9dff` → `#4cc38a` | Tight spacing → generous margin |
| `#sl-spl` | Leak SPL | `#5b9dff` → `#e5a93c` → `#f05a5f` | Faint leak → severe high-SPL leak |
| `#sl-th`, `#t2-sl-th` | Threshold | `#5b9dff` → `#e5a93c` → `#f05a5f` | Sensitive → nominal → strict |
| `#sl-pz` | Pinhole height | `#2cc990` → `#5b9dff` | Neutral vertical position |
| `#sl-pa` | Pinhole angle | `#9c7ce8` → `#5b9dff` → `#9c7ce8` | Symmetric around `0°` facing array |
| `#t2-sl-dr` | Dynamic range | `#5b9dff` → `#2cc990` | Narrow → wide display span |

### 5.8 Custom Floating Dropdowns (`custom_select.js`)
- **Rule:** Never render native OS `<select>` popup menus. Every `<select>` in the front-end is progressively enhanced by `initCustomSelects(document)` in `3d_leak_sim/web/js/custom_select.js`, which keeps the underlying `<select>` value, `change` events, and setter-intercepted WebSocket updates intact.
- **Trigger (`.cselect-trigger`):** `--bg-surface` (`#1a1a1a`), `1px solid var(--border-subtle)`, `--radius-sm` (`6px`), `--rim-soft`, custom rotating chevron SVG (`12px`, rotates `180°` when open). No focus outline on mouse click (`:focus-visible` uses `2px solid var(--ok)`). Compact variant (`.cselect-compact`) used inside `.detect-log-tools`.
- **Menu (`.cselect-menu`):** Appended to `document.body` (`position: fixed; z-index: 9999;`) so it is never clipped by scrolling sidebars or accordions. Uses `--bg-popover` (`#1b1c1f`), `--radius-lg` (`10px`), `padding: 4px`, elevated popover shadow (`0 12px 32px rgba(0, 0, 0, 0.58), 0 0 0 1px var(--border-strong), var(--rim-tab)`). Auto-flips above trigger when constrained vertically; closes on outside click, resize, or external scroll.
- **Options (`.cselect-option`):** `--radius-sm`, `7px 10px` padding, rounded ghost hover pill (`--bg-hover-ghost`), `--ok` checkmark SVG on the selected option. Full keyboard support (`ArrowUp`, `ArrowDown`, `Home`, `End`, `Enter`, `Space`, `Escape`).
- **Upgraded selects:** `#sel-algo` (Simulation → Algorithm), `#t2-sel-band` (Detection → Frequency band), `#t2-sel-algo` (Detection → Algorithm), `#t2-log-filter` (Detection → System Log filter).

### 5.9 Collapsible Settings Accordion Card
- **Container (`.settings-accordion`):** `--bg-card` (`#121316`), `border: 1px solid var(--border-hairline)`, `border-radius: var(--radius-lg)`, `box-shadow: var(--rim-soft)`, `overflow: hidden`.
- **Header (`.settings-toggle`):** Left inline sliders icon + label, right chevron SVG rotating `180°` when `.open`, `aria-expanded` and `aria-controls` synced on click. Subtle hairline divider under header only while open.
- **Body (`.detect-settings`):** Animates smoothly via `grid-template-rows: 0fr` → `1fr` + `opacity` (no JS height measurements).

### 5.10 Custom Floating Tooltips (Compact Micro-Tooltips)
- **Rule:** Never rely on native browser OS `title="..."` tooltip popups. Convert `[title]` attributes to `data-tooltip` and remove `title` so OS yellow/white/unthemed tooltips never appear.
- **Container (`.ui-tooltip`):** Single shared element appended to `document.body` (`position: fixed; z-index: 10000; pointer-events: none;`), `max-width: 260px`, `padding: 6px 10px`, `--bg-popover` (`#1b1c1f`), `--radius-sm` (`6px`), `--shadow-popover`.
- **Typography:** `font-family: var(--font-sans)`, `font-size: 11.5px`, `font-weight: 400`, `line-height: 1.35`, `color: var(--text-primary)`.
- **Positioning & Motion:** Centered horizontally over the trigger (clamped `8px` from viewport edges), auto-flips between `data-side="top"` and `data-side="bottom"` with a `7px` gap. Appears after `260ms` on hover (immediately on keyboard `focus`), fades + slides `3px` (`opacity 110ms ease, transform 130ms cubic-bezier(0.2, 0.8, 0.2, 1)`).
- **Dismissal & Accessibility:** Assigns `role="tooltip"` and wires `aria-describedby` to the active trigger. Dismisses immediately on `pointerleave`, `pointerdown`, `blur`, `scroll`, `resize`, or `Escape`.

---

## 6. Motion & Interaction

- **Micro-interactions (hover, tab switch, focus):** `110ms–160ms ease`.
- **Structural reveals (chevrons, accordion expand, dropdown popover):** `130ms–220ms cubic-bezier(0.2, 0.8, 0.2, 1)`.
- **No decorative animations:** Never pulse, bounce, or glow live telemetry indicators unless indicating an active hardware fault.
- **Focus visible:** `outline: 2px solid var(--ok); outline-offset: -2px;` (`4px` offset for range tracks) on keyboard focus only — never on mouse click.

---

## 7. Implementation Status & Open Follow-Ups

### Implemented
- [x] Core surface, border, rim-highlight, text, and semantic color tokens in `app.css`.
- [x] All-sans-serif typography (`Inter` + `tabular-nums`), including `<canvas>` axis and colorbar labels.
- [x] Chrome-style topbar tabs (`Simulation` / `Detection`) and seamless transparent-strip sidebar subtabs (`Object` / `Sensor`).
- [x] High-contrast `--cta-bg` primary buttons (**Play** / **Run**).
- [x] Flat, zero-shadow semantic gradient sliders with proper `.slider-head` spacing (no label overlap).
- [x] Custom floating dropdown enhancer (`custom_select.js`) applied to all 4 `<select>` elements.
- [x] Collapsible **Settings** accordion card on the Detection page.
- [x] Spacing audit across controls sidebar, viewport HUD chips, detection cards, telemetry rail, and log badges.

### Open Follow-Ups
- [ ] **Muted text contrast:** Keep `--text-muted: #747984` or brighten to `#8a8f9a` (~5.3:1) for stricter WCAG AA on small metadata labels.
- [ ] **Waffle / Timeline additions:** Add discrete cell grid for **64-mic array health** and hatched timing bar for **`T_need` vs `T_available`**.
- [ ] **`AGENT.md` sync:** Update `AGENT.md` (which still mentions `JetBrains Mono`) to match the sans-serif-only standard.
