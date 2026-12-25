# DESIGN.md — Stetho Design System

> **Status:** Active — core tokens applied to `3d_leak_sim/web/css/app.css`.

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
- **Strip:** `--bg-strip` (`#050505`), bottom shelf `3px solid var(--bg-surface)` (`#1a1a1a`) with `box-shadow: 0 1px 0 var(--border-subtle)`.
- **Inactive tab:** transparent, `--text-secondary`, fading `1px` vertical divider (`--border-tab-sep`) between adjacent inactive tabs, rounded ghost hover pill (`--bg-hover-ghost`).
- **Active tab:** `--bg-surface` (`#1a1a1a`), `--text-primary`, `--rim-tab` top inner highlight, active icon tinted `--ok`, concave `radial-gradient` bottom fillets (`10px` topbar / `8px` sidebar) flowing seamlessly into the `3px` shelf bar.
- **Dimensions:** Topbar `height: 34px`, `min-width: 136px`, `radius: 9px 9px 0 0`. Sidebar `height: 30px`, `flex: 1`, `radius: 8px 8px 0 0`.

### 5.2 Elevated Precision Cards
- Background `--bg-card` (`#121316`), `border: 1px solid var(--border-hairline)`, `border-radius: var(--radius-xl)`, `box-shadow: var(--rim-soft)`.
- Header row: left icon + card title (`--text-card-title`), right metadata or action (`--text-label`, `--text-muted`).
- Internal dividers: `1px solid var(--border-hairline)`.

### 5.3 Status Pills & Chips
- `border-radius: var(--radius-pill)`, `padding: 3px 9px`, `font-size: var(--text-label)`, `font-weight: 500`.
- Uses matching tinted background + border + solid text from Section 2.4 (e.g., `PASS` uses `--ok`, `LEAK` uses `--bad`, `BUDGET_OPEN` uses `--warn`).

### 5.4 Buttons & Segmented Controls
- **Secondary / Default:** `--bg-surface` (`#1a1a1a`), `border: 1px solid var(--border-subtle)`, `border-radius: var(--radius-sm)`, subtle `--rim-soft`. Hover shifts to `--bg-surface-hover` and `--border-strong`.
- **Ghost / Toolbar:** transparent background, `--text-secondary`, hover fills `--bg-hover-ghost`.
- **Primary High-Contrast CTA:** `--cta-bg` (`#f2f3f5`), `--text-on-inverse` (`#0b0c0e`), `border-radius: var(--radius-md)`, `font-weight: 600`. Use sparingly (at most one primary action per group).
- **Segmented Toggle (e.g. `0.5x | 1x | 2x`):** recessed pill container (`--bg-recessed`) with `--bg-surface` active segment and `--rim-tab`.

### 5.5 Floating Popover / Inspection Tooltip
- Background `--bg-popover` (`#1b1c1f`), `border-radius: var(--radius-lg)`, `box-shadow: var(--shadow-popover)`.
- Header with semantic icon + title + optional inline action (`Retry` / `Pin`), concise 1–2 line description, bottom row of tabular metadata (`2.8s · 84.2 dB · err 3.1 mm`).

### 5.6 Data Visualization Primitives (Adapted for Stetho)
- **Discrete Cell Grid (Waffle Meter):** rounded square cells (`border-radius: 3px`, `2px–3px` gap) colored by semantic category with a subtle dashed threshold line and muted empty cells. Directly reusable for **64-channel mic array health**, **conveyor lot pass/leak history**, or **processing buffer load**.
- **Timeline / Budget Strips:** rounded bar segments (`border-radius: 5px`) using semantic fills + `--pattern-hatch` for waiting/idle intervals + crisp `--info` vertical playhead line. Directly reusable for **kicker timing budget (`T_need` vs `T_available`)**.
- **Stacked Proportional Bar:** slim `6px` rounded bar with legend dots below showing tabular values (e.g., pass / leak / pending breakdown).

---

## 6. Motion & Interaction

- **Duration:** `120ms–160ms` for hover/tab/focus transitions; `ease` timing curve.
- **No decorative animations:** Never pulse, bounce, or glow live telemetry indicators unless indicating an active hardware fault.
- **Focus visible:** `outline: 2px solid var(--ok); outline-offset: -2px;` on interactive controls and tabs.

---

## 7. Review Checklist (Before Applying Tokens)

Please confirm or adjust the following before migrating `app.css` and `detection_tab.js`:

- [ ] **Surface brightness:** Are `#0d0e10` (panels), `#121316` (cards), and `#1a1a1a` (active Chrome tabs/raised controls) the right contrast step against `#000000` (3D viewport)?
- [ ] **Muted text contrast:** Keep `--text-muted: #747984` (closer to reference look) or brighten to `#8a8f9a` for stricter readability?
- [ ] **Border radius:** Adopt `--radius-xl: 12px` for cards (like the reference) or keep tighter `6px–8px` workstation corners?
- [ ] **High-contrast CTA:** Want the crisp white primary CTA button (`#f2f3f5` bg / `#0b0c0e` text) for **Play / Run** or keep all buttons dark?
- [ ] **Accent mapping:** Confirm emerald (`--ok`), coral (`--bad`), amber (`--warn`), cobalt (`--info`), plus optional category hues (`--cat-teal`, `--cat-violet`, `--cat-magenta`).
- [ ] **Waffle / Timeline additions:** Should we plan discrete cell grids for **64-mic array health** and a hatched timing bar for **`T_need` vs `T_available`** in a follow-up step?
- [ ] **`AGENT.md` sync:** Note that `AGENT.md` currently still mentions `JetBrains Mono`; update it when you approve the sans-serif-only standard.
