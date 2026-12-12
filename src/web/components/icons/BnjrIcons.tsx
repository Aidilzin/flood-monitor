import type { SVGProps } from "react";

export interface BnjrIconProps extends SVGProps<SVGSVGElement> {
  size?: number;
}

const base = (size: number, props: SVGProps<SVGSVGElement>): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  ...props,
});

/** Map Pin / Location: primary pin + azure center signal. */
export function MapPinIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M12 21s-6.5-5.35-6.5-11a6.5 6.5 0 1 1 13 0c0 5.65-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.25" stroke="var(--fui-signal-active)" />
    </svg>
  );
}

/** Category Warning: warning triangle with amber exclamation badge. */
export function CategoryWarningIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
      <path d="M12 9v4.5" stroke="var(--st-alert)" />
      <circle cx="12" cy="17" r="0.6" fill="var(--st-alert)" stroke="var(--st-alert)" />
    </svg>
  );
}

/** Timer / Duration: stopwatch dial with amber countdown arc. */
export function TimerDurationIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M10 2h4" />
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 2.5" stroke="var(--st-warning)" />
      <path d="M12 5a8 8 0 0 1 6.93 4" stroke="var(--st-warning)" />
    </svg>
  );
}

/** Wind Speed: dual-tone airflow streams. */
export function WindSpeedIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M3 8h11a2.5 2.5 0 1 0-2.5-2.5" />
      <path d="M3 12h15.5a2.5 2.5 0 1 1-2.5 2.5" stroke="var(--fui-signal-active)" />
      <path d="M3 16h7.5a2 2 0 1 1-2 2" />
    </svg>
  );
}

/** Wave Height: cresting sea waves with azure swell line. */
export function WaveHeightIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M2 9.5c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 4.5 0 3 1.5 4.5 0" stroke="var(--fui-signal-active)" />
      <path d="M2 15c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 4.5 0 3 1.5 4.5 0" />
      <path d="M2 19.5c1.5-1 3-1 4.5 0s3 1 4.5 0 3-1 4.5 0 3 1 4.5 0" stroke="var(--fui-signal-active)" opacity="0.6" />
    </svg>
  );
}

/** Hazard Level: protective shield with danger accent. */
export function HazardLevelIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M12 2.5 4.5 5.5v5.8c0 5 3.2 8.7 7.5 10.2 4.3-1.5 7.5-5.2 7.5-10.2V5.5L12 2.5Z" />
      <path d="M12 8.2v4.3" stroke="var(--st-danger)" />
      <circle cx="12" cy="15.8" r="0.6" fill="var(--st-danger)" stroke="var(--st-danger)" />
    </svg>
  );
}

/** Nautical Anchor: coastal / Malaysian waters section icon. */
export function NauticalAnchorIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="12" cy="5.5" r="2.25" stroke="var(--fui-signal-active)" />
      <path d="M12 7.75V21" />
      <path d="M7.5 10.5h9" />
      <path d="M5 14.5a7 7 0 0 0 14 0" stroke="var(--fui-signal-active)" />
      <path d="M4 15.5 5 14l1.5 1" stroke="var(--fui-signal-active)" />
      <path d="M20 15.5 19 14l-1.5 1" stroke="var(--fui-signal-active)" />
    </svg>
  );
}

/** Maritime Vessel: shipping waters section icon. */
export function MaritimeVesselIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M9 4h6v4H9z" />
      <path d="M6 12V8.5A1.5 1.5 0 0 1 7.5 7h9A1.5 1.5 0 0 1 18 8.5V12" />
      <path d="M3.5 12h17l-1.7 5.2a2 2 0 0 1-1.9 1.3H7.1a2 2 0 0 1-1.9-1.3L3.5 12Z" />
      <path d="M2.5 21c1.8-1 3.2-1 5 0s3.2 1 5 0 3.2-1 5 0 2.5.8 4 0" stroke="var(--fui-signal-active)" />
    </svg>
  );
}

/** River Gauge: graduated vertical staff gauge with azure water line. */
export function RiverGaugeIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M7 7.5h3.5M7 11h2.5M7 14.5h3.5" />
      <path d="M4 16.5c2-1.2 4 1.2 6 0s4 1.2 6 0 2.5-.6 4 0" stroke="var(--fui-signal-active)" />
    </svg>
  );
}

/** Rain Radar: concentric sweep arcs with azure signal center. */
export function RainRadarIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="12" cy="12" r="9" opacity="0.45" />
      <path d="M12 3a9 9 0 0 1 9 9" stroke="var(--fui-signal-active)" />
      <path d="M12 7a5 5 0 0 1 5 5" stroke="var(--fui-signal-active)" />
      <path d="M12 12 18.4 5.6" stroke="var(--fui-signal-active)" />
      <circle cx="12" cy="12" r="1.5" fill="var(--fui-signal-active)" stroke="var(--fui-signal-active)" />
    </svg>
  );
}

/** Weather Forecast: cloud with azure rain streaks. */
export function WeatherForecastIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M6.5 15h10.25a3.75 3.75 0 0 0 .55-7.46A5.5 5.5 0 0 0 6.7 6.3 3.75 3.75 0 0 0 6.5 15Z" />
      <path d="M8.5 18 7.5 21M12.5 18l-1 3M16.5 18l-1 3" stroke="var(--fui-signal-active)" />
    </svg>
  );
}

/** Map Layers: stacked map planes with azure top layer. */
export function MapLayersIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" stroke="var(--fui-signal-active)" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" opacity="0.65" />
    </svg>
  );
}

/** Alerts / Notifications: bell with active status dot. */
export function AlertsBellIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M18 11a6 6 0 0 0-12 0c0 5-2 6.5-2 6.5h16s-2-1.5-2-6.5" />
      <path d="M10.3 20a2 2 0 0 0 3.4 0" />
      <circle cx="18.5" cy="5.5" r="2" fill="var(--st-danger)" stroke="var(--st-danger)" />
    </svg>
  );
}

/** Community Report: megaphone with azure broadcast arc. */
export function CommunityReportIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="m4 11 11-5v12L4 13v-2Z" />
      <path d="M7.5 14.5 9 19.5h2l-1-4.2" />
      <path d="M18 9.5a3.5 3.5 0 0 1 0 5" stroke="var(--fui-signal-active)" />
    </svg>
  );
}

/** Wind Vectors: directional vector arrow with flow ticks. */
export function WindVectorsIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="m4 20 15-15" stroke="var(--fui-signal-active)" />
      <path d="M12 5h7v7" stroke="var(--fui-signal-active)" />
      <path d="M4 11h5M13 20h6" opacity="0.7" />
    </svg>
  );
}

/** Satellite (IMERG / EONET / POWER): orbital array + azure scan arc. */
export function SatelliteIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="m13 7 4 4-4 4-4-4 4-4Z" />
      <path d="m16 4 4 4M4 16l4 4M11 9 7 5 4 8l4 4M15 13l4 4-3 3-4-4" />
      <path d="M5 11a6 6 0 0 0 8 8" stroke="var(--fui-signal-active)" />
    </svg>
  );
}

/** Flood Extent (MODIS): terrain contours with azure inundated zone. */
export function FloodExtentIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5Z" />
      <path d="M9 4v13.5M15 6.5V20" opacity="0.5" />
      <path d="M5.5 13.5c1.5-1 3 1 4.5 0s3 1 4.5 0 2.5-.5 4 0" stroke="var(--fui-signal-active)" />
    </svg>
  );
}

/** Normal Gauge: clean circle with emerald check. */
export function NormalGaugeIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.2 2.4 2.4 4.8-5.1" stroke="var(--st-normal)" />
    </svg>
  );
}

/** Silent / Late Gauge: dashed ring with warning exclamation. */
export function SilentGaugeIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="12" cy="12" r="9" strokeDasharray="3.2 2.8" />
      <path d="M12 8v4.5" stroke="var(--st-warning)" />
      <circle cx="12" cy="16" r="0.6" fill="var(--st-warning)" stroke="var(--st-warning)" />
    </svg>
  );
}

/** Report Flood: circle badge with plus action. */
export function ReportFloodIcon({ size = 16, ...props }: BnjrIconProps) {
  return (
    <svg {...base(size, props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}
