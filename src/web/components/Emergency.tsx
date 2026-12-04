import { Phone } from "lucide-react";

/** One tappable line for a life-threatening situation; shown wherever the app says danger or warning. */
export function Emergency({ className = "" }: { className?: string }) {
  return (
    <a href="tel:999" className={`btn !justify-start gap-2 rounded-lg border !border-[var(--fui-border-strong)] text-sm ${className}`}>
      <Phone size={16} aria-hidden className="shrink-0" />
      <span><b>In danger? Call 999</b><span className="block text-xs font-normal opacity-80">Move to higher ground and follow NADMA, JPS and MetMalaysia instructions.</span></span>
    </a>
  );
}
