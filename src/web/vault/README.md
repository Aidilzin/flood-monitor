# Vendored from ui-vault (MIT, https://github.com/Aidilzin/ui-vault @ c499b00)

Registry items copied verbatim (no runtime dependencies, no external hosts):

| Registry item | File here |
|---|---|
| `style-fui-tactical` | `fui-tactical.css` (tokens.css) |
| `motif-hud-corner-brackets` | `hud-corner-brackets.tsx` |
| `motif-status-beacon-pill` | `status-beacon-pill.tsx` |
| `telemetry-inline-sparkline` | `inline-sparkline.tsx` |
| `telemetry-diff-delta-pill` | `diff-delta-pill.tsx` |

| `svg-ripple-pulse` (**adapted**, not verbatim) | `ripple-pulse.css` (one HTML ring tuned to the original map pulse: r 12→26 px, 1.8 s linear; used for danger gauges) |

Local patch: `inline-sparkline.tsx` got `!` non-null assertions to satisfy `noUncheckedIndexedAccess`.
The components set inline `<style>`/style attributes, so CSP keeps `style-src 'unsafe-inline'` (MapLibre needs it anyway).
