import { useEffect, useState } from 'react';
import type { AppLocale } from '../types/api';

/**
 * Architectural Brand-Assembly Splash Screen — تيتشــــر موني · Teacher Money
 * Precision geometric construction of the canonical Balanced Ledger Seal (ختم التوازن)
 * signed by فريق تيتشر الإبداعي.
 * Zero gradients · Zero neon glow · Zero backdrop-blur · Zero bounce.
 * Honors prefers-reduced-motion and supports instant click/key skip.
 */
export function SplashScreen({
  locale,
  onComplete
}: {
  locale: AppLocale;
  onComplete: () => void;
}) {
  const isAr = locale === 'ar';
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const holdMs = reduced ? 900 : 3500;
    const exitTimer = window.setTimeout(() => setExiting(true), holdMs);
    const doneTimer = window.setTimeout(() => onComplete(), holdMs + 480);

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        setExiting(true);
        window.setTimeout(() => onComplete(), 300);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener('keydown', onKey);
    };
  }, [onComplete]);

  function handleSkip() {
    if (exiting) return;
    setExiting(true);
    window.setTimeout(() => onComplete(), 300);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'تيتشر موني — فريق تيتشر الإبداعي' : 'Teacher Money — Teacher Creative Team'}
      onClick={handleSkip}
      className={`tm-splash ${exiting ? 'tm-splash--exit' : ''}`}
    >
      {/* Subtle architectural ledger grid (flat hairline rules, zero gradients/blur) */}
      <div className="tm-splash-grid" aria-hidden="true" />

      {/* Quiet corner registration marks */}
      <span className="tm-splash-corner tm-splash-corner--tr" aria-hidden="true" />
      <span className="tm-splash-corner tm-splash-corner--tl" aria-hidden="true" />
      <span className="tm-splash-corner tm-splash-corner--br" aria-hidden="true" />
      <span className="tm-splash-corner tm-splash-corner--bl" aria-hidden="true" />

      {/* Center Stage: Canonical Seal Construction + Balanced Kashida Wordmark + Creative Signature */}
      <div className="tm-splash-stage">
        <div className="tm-splash-seal-wrap">
          <svg
            width="112"
            height="112"
            viewBox="0 0 36 36"
            fill="none"
            className="tm-splash-svg"
            aria-hidden="true"
          >
            {/* 1. Engraver's drafting crosshair & caliper frame */}
            <rect
              x="1"
              y="1"
              width="34"
              height="34"
              stroke="#D8B467"
              strokeWidth="0.35"
              strokeOpacity="0.45"
              className="tm-draw-frame"
            />
            <line x1="18" y1="0" x2="18" y2="36" stroke="#D8B467" strokeWidth="0.22" strokeOpacity="0.26" className="tm-draw-axis" />
            <line x1="0" y1="18" x2="36" y2="18" stroke="#D8B467" strokeWidth="0.22" strokeOpacity="0.26" className="tm-draw-axis" />

            {/* Corner caliper ticks */}
            <g stroke="#D8B467" strokeWidth="0.5" className="tm-draw-ticks">
              <path d="M1 4.5V1H4.5" />
              <path d="M31.5 1H35V4.5" />
              <path d="M35 31.5V35H31.5" />
              <path d="M4.5 35H1V31.5" />
            </g>

            {/* Canonical Seal translated +2, +2 inside 36×36 drafting plate */}
            <g transform="translate(2, 2)">
              {/* 2. Sovereign T-Beam: stroke traces, then solid alabaster fill locks in */}
              <path
                d="M2 2H30V5.8H18V22H14V5.8H2V2Z"
                stroke="#F5F1E8"
                strokeWidth="0.45"
                fill="#F5F1E8"
                className="tm-seal-beam"
              />

              {/* 3. Square Kufic Taa' Lower Cradle: rises cleanly from ledger baseline */}
              <path
                d="M2 18H6V26.2H26V18H30V30H2V18Z"
                stroke="#F5F1E8"
                strokeWidth="0.45"
                fill="#F5F1E8"
                className="tm-seal-cradle"
              />

              {/* 4. Twin Square Nuqta Dots (burnished bronze) */}
              <rect
                x="6"
                y="10"
                width="4"
                height="4"
                fill="#D8B467"
                className="tm-seal-dot tm-seal-dot--1"
              />
              <rect
                x="22"
                y="10"
                width="4"
                height="4"
                fill="#D8B467"
                className="tm-seal-dot tm-seal-dot--2"
              />
            </g>
          </svg>
        </div>

        {/* Hairline bronze divider expanding symmetrically */}
        <div className="tm-splash-rule" aria-hidden="true" />

        {/* Balanced Kashida Wordmark Lockup */}
        <div className="tm-splash-wordmark" aria-hidden="true">
          <div className="tm-splash-ar">تيتشــــــر موني</div>
          <div className="tm-splash-en">TEACHER MONEY</div>
        </div>

        {/* Creative Team Signature flanked by twin square dots */}
        <div className="tm-splash-signature">
          <span className="tm-splash-sig-dot" aria-hidden="true" />
          <span className="tm-splash-sig-line" aria-hidden="true" />
          <span className="tm-splash-sig-text">فريق تيتشر الإبداعي</span>
          <span className="tm-splash-sig-line" aria-hidden="true" />
          <span className="tm-splash-sig-dot" aria-hidden="true" />
        </div>
      </div>

      {/* Minimal bottom progress bar + quiet skip cue */}
      <div className="tm-splash-footer">
        <div className="tm-splash-track" aria-hidden="true">
          <div className="tm-splash-progress" />
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleSkip();
          }}
          className="tm-splash-skip"
        >
          {isAr ? 'تخطّي' : 'Skip'}
        </button>
      </div>
    </div>
  );
}
