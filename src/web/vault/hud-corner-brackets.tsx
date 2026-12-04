import React from "react";

export interface HudCornerBracketsProps {
  size?: number;
  strokeWidth?: number;
  label?: string;
  children?: React.ReactNode;
  className?: string;
}

export function HudCornerBrackets({
  size = 12,
  strokeWidth = 1.5,
  label,
  children,
  className = "",
}: HudCornerBracketsProps) {
  const cornerStyle: React.CSSProperties = {
    position: "absolute",
    width: size,
    height: size,
    pointerEvents: "none",
    color: "var(--mot-accent, currentColor)",
  };

  return (
    <div
      className={className}
      style={{
        position: "relative",
        padding: "14px 16px",
        color: "var(--mot-ink, currentColor)",
      }}
    >
      <svg style={{ ...cornerStyle, top: 0, left: 0 }} viewBox="0 0 12 12" aria-hidden="true">
        <path d="M1 11V1H11" fill="none" stroke="currentColor" strokeWidth={strokeWidth} />
      </svg>
      <svg style={{ ...cornerStyle, top: 0, right: 0 }} viewBox="0 0 12 12" aria-hidden="true">
        <path d="M1 1H11V11" fill="none" stroke="currentColor" strokeWidth={strokeWidth} />
      </svg>
      <svg style={{ ...cornerStyle, bottom: 0, left: 0 }} viewBox="0 0 12 12" aria-hidden="true">
        <path d="M1 1V11H11" fill="none" stroke="currentColor" strokeWidth={strokeWidth} />
      </svg>
      <svg style={{ ...cornerStyle, bottom: 0, right: 0 }} viewBox="0 0 12 12" aria-hidden="true">
        <path d="M11 1V11H1" fill="none" stroke="currentColor" strokeWidth={strokeWidth} />
      </svg>
      {label && (
        <span
          style={{
            position: "absolute",
            top: -7,
            left: 16,
            padding: "0 5px",
            fontSize: 9,
            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            color: "var(--mot-accent, currentColor)",
          }}
        >
          {label}
        </span>
      )}
      {children}
    </div>
  );
}

export default HudCornerBrackets;
