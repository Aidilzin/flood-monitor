export interface StatusBeaconPillProps {
  label?: string;
  tone?: "ok" | "warn" | "fault" | "idle";
  className?: string;
}

const TONE_COLOR: Record<NonNullable<StatusBeaconPillProps["tone"]>, string> = {
  ok: "#34d399",
  warn: "#fbbf24",
  fault: "#f87171",
  idle: "#94a3b8",
};

export function StatusBeaconPill({
  label = "ONLINE",
  tone = "ok",
  className = "",
}: StatusBeaconPillProps) {
  const color = tone === "ok" ? "var(--mot-accent, #34d399)" : TONE_COLOR[tone];

  return (
    <span
      role="status"
      className={className}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        padding: "4px 10px",
        borderRadius: 999,
        border: "1px solid color-mix(in srgb, var(--mot-ink, currentColor) 22%, transparent)",
        color: "var(--mot-ink, currentColor)",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
        fontSize: 10.5,
        letterSpacing: "0.08em",
        textTransform: "uppercase",
      }}
    >
      <style>{`
        @keyframes motBeaconRing {
          0% { transform: scale(0.9); opacity: 0.75; }
          100% { transform: scale(2.1); opacity: 0; }
        }
        .mot-beacon-ring {
          animation: motBeaconRing 1.8s ease-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .mot-beacon-ring { animation: none; opacity: 0.35; }
        }
      `}</style>
      <span style={{ position: "relative", width: 8, height: 8, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
        <span
          className="mot-beacon-ring"
          style={{
            position: "absolute",
            inset: 0,
            borderRadius: 999,
            background: color,
          }}
        />
        <span style={{ width: 6, height: 6, borderRadius: 999, background: color, position: "relative" }} />
      </span>
      <span>{label}</span>
    </span>
  );
}

export default StatusBeaconPill;
