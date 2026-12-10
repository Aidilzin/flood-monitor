---
name: "Flood Monitor"
mode: "Operate" # full-viewport map tool: scan, filter, drill into a station
colors:
  canvas: "var(--fui-canvas)"            # light #e2e8f0 / dark #090a0c
  surface: "var(--fui-surface)"          # light #ffffff / dark #0b0f17
  elevated: "var(--fui-elevated)"        # 5–6% ink overlay (hover, pressed)
  border: "var(--fui-border)"
  border-strong: "var(--fui-border-strong)"
  ink: "var(--fui-ink)"                  # light #0f172a / dark #e8ecf2
  ink-muted: "var(--fui-ink-muted)"      # light #475569 / dark #9aa5b6
  ink-faint: "var(--fui-ink-faint)"      # decorative only, never body text
  action-primary: "var(--cta-bg)"        # ink-solid CTA; ink on light, near-white on dark
  signal-active: "var(--fui-signal-active)"
  status-normal: "var(--st-normal)"
  status-alert: "var(--st-alert)"
  status-warning: "var(--st-warning)"
  status-danger: "var(--st-danger)"
typography:
  sans: "var(--font-sans)"   # Inter Variable, self-hosted
  mono: "var(--font-mono)"
  base-size: "14px"
  label-size: "12–13px"     # 12px floor
  scale-ratio: 1.2
spacing:
  base: "4px"
  scale: [4, 8, 12, 16, 24, 32]
radii:
  base: "var(--fui-radius)"  # 8px; segmented thumbs 7px inside a 9px track
components:
  island:
    class: ".glass"
    background: "var(--glass-bg)"
    borderColor: "var(--glass-border)"
    shadow: "var(--glass-shadow)"
---

<!-- Bootstrapped by the ui-ux-audit-fix skill (Phase 0) from the incumbent tokens in src/web/styles.css. -->

## Overview
An **Operate**-mode monitoring tool. The map is the product; every control floats over it as a small glass island. Visual principle: the map stays readable, chrome stays quiet, and only flood status is allowed to be loud.

## Colors
Neutral slate ink on a light or dark canvas, with one ink-solid action colour (`--cta-bg`). Colour carries meaning only through the four status hues (`--st-*`), plus `--fui-signal-active` for selection. Light is the default; dark comes from `<html data-theme="dark">`. Every token has a value in both themes.

## Typography
Fixed scale: 14px base, 12–13px labels, 12px floor. Use `tabular-nums` on every live number (levels, counts, timestamps).

## Layout
Map full-bleed. Islands are anchored to the corners (top-left: brand/search/regions; bottom: dock and legend) and must never cover each other's focusable controls. At 320px, the full viewport width minus the edge insets is available.

## Elevation & Depth
One mechanism: glass islands (`.glass`), drawn with a translucent fill, a hairline border and a soft shadow. Nothing inside an island adds another card.

## Shapes
8px outer radius; inner controls are concentric (7px thumb inside a 9px track with 2px padding).

## Components
- **Primary button** (`.btn-primary`): ink-solid, at most one per island.
- **Secondary button** (`.btn`): hairline border.
- **Segmented control** (`.seg`/`.seg-thumb`/`.seg-btn`).
- **Status pill** (`.sev`).

## Do's and Don'ts
- DO consume the semantic CSS variables above. Raw hex is allowed only in MapLibre/WebGL paint specs, which cannot resolve `var()`.
- DO keep touch targets ≥ 44×44px on coarse pointers (`@media (pointer: coarse)`).
- DO give every interactive element a visible `:focus-visible` ring.
- DON'T let one island's popover cover another island's focusable control.
- DON'T use generic CTAs ("OK", "Submit"); name the outcome.

## Decisions
| Decision | Rationale | Date |
| :--- | :--- | :--- |
| Glass islands over a full-bleed map | The map is the primary data surface | 2026-12-10 |
| Raw hex allowed in MapLibre paint specs | WebGL style specs cannot resolve CSS variables | 2026-12-10 |
| One ink-solid fill per view (Report Flood) | Brand tile → `--fui-elevated`, region thumb → `--seg-thumb` (raised surface); `--seg-active` stays for in-panel tabs | 2026-12-10 |
| Neutral system banners | Amber/red are reserved for flood status; sync problems use the neutral Info treatment | 2026-12-10 |
