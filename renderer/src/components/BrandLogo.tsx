/**
 * تيتشر موني · Teacher Money — Canonical Brand Mark: Balanced Ledger Seal (ختم التوازن)
 * Square Kufic monolith uniting Latin `T` (balance beam + fulcrum spine)
 * with Arabic `ت` (*Taa'* of تيتشر — lower cradle + twin square nuqta dots).
 * Zero gradients · Zero alpha hacks · Optical -5% horizontal stroke compensation.
 * Survives 16px favicon AND 1-bit monochrome 80mm thermal stamp (16.7% peak print ratio).
 */
export const WORDMARK_AR_KASHIDA = 'تيتشــــــر موني';

export function BrandLogo({
  size = 32,
  className = ''
}: {
  size?: number;
  className?: string;
}) {
  if (size <= 22) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        shapeRendering="crispEdges"
        fill="none"
        role="img"
        aria-label="تيتشر موني — Teacher Money"
        className={`tm-print-logo shrink-0 ${className}`}
      >
        <path fill="var(--brand-mark-ink, currentColor)" d="M1 1H15V3H9V11H7V3H1V1Z" />
        <path fill="var(--brand-mark-ink, currentColor)" d="M1 9H3V13H13V9H15V15H1V9Z" />
        <rect x="3" y="5" width="2" height="2" fill="var(--brand-mark-accent, currentColor)" />
        <rect x="11" y="5" width="2" height="2" fill="var(--brand-mark-accent, currentColor)" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      role="img"
      aria-label="تيتشر موني — Teacher Money"
      className={`tm-print-logo shrink-0 ${className}`}
    >
      {/* Sovereign T-Beam (3.8 horizontal vs 4.0 vertical = -5% optical compensation) */}
      <path fill="var(--brand-mark-ink, currentColor)" d="M2 2H30V5.8H18V22H14V5.8H2V2Z" />
      {/* Square Kufic Taa' Lower Cradle (balanced double-entry ledger chamber) */}
      <path fill="var(--brand-mark-ink, currentColor)" d="M2 18H6V26.2H26V18H30V30H2V18Z" />
      {/* Twin Nuqta Dots (Arabic ت cadence & ledger parity) */}
      <rect x="6" y="10" width="4" height="4" fill="var(--brand-mark-accent, currentColor)" />
      <rect x="22" y="10" width="4" height="4" fill="var(--brand-mark-accent, currentColor)" />
    </svg>
  );
}

export function BrandLockup({
  size = 36,
  horizontal = false
}: {
  size?: number;
  horizontal?: boolean;
}) {
  if (horizontal) {
    return (
      <div className="tm-lockup tm-lockup--horizontal" aria-label="تيتشر موني — Teacher Money">
        <BrandLogo size={size} />
        <div className="tm-lockup-stack tm-lockup-stack--lg">
          <span className="tm-lockup-ar tm-lockup-ar--lg">{WORDMARK_AR_KASHIDA}</span>
          <span className="tm-lockup-en tm-lockup-en--lg">TEACHER MONEY</span>
        </div>
      </div>
    );
  }

  return (
    <div className="tm-lockup" aria-label="تيتشر موني — Teacher Money">
      <BrandLogo size={size} />
      <div className="tm-lockup-stack">
        <span className="tm-lockup-ar">{WORDMARK_AR_KASHIDA}</span>
        <span className="tm-lockup-en">TEACHER MONEY</span>
      </div>
    </div>
  );
}
