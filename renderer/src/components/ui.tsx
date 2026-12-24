import React, { useEffect } from 'react';
import {
  X, AlertCircle, CheckCircle2, Info, Clock, ArrowDownLeft, Ban, RotateCcw, CircleDot
} from 'lucide-react';
import type { SemanticTone } from '../lib/format';

const TONE_STYLES: Record<SemanticTone, React.CSSProperties> = {
  success: {
    color: 'var(--state-success)',
    backgroundColor: 'var(--state-success-bg)',
    borderColor: 'var(--state-success-border)'
  },
  warning: {
    color: 'var(--state-warning)',
    backgroundColor: 'var(--state-warning-bg)',
    borderColor: 'var(--state-warning-border)'
  },
  info: {
    color: 'var(--state-info)',
    backgroundColor: 'var(--state-info-bg)',
    borderColor: 'var(--state-info-border)'
  },
  danger: {
    color: 'var(--state-danger)',
    backgroundColor: 'var(--state-danger-bg)',
    borderColor: 'var(--state-danger-border)'
  },
  neutral: {
    color: 'var(--state-neutral)',
    backgroundColor: 'var(--state-neutral-bg)',
    borderColor: 'var(--state-neutral-border)'
  }
};

function ToneGlyph({ tone }: { tone: SemanticTone }) {
  switch (tone) {
    case 'success':
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'warning':
      return <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'info':
      return <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'danger':
      return <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

/**
 * Editorial 4px-radius status tag (never rounded-full dot confetti).
 * Uses distinct geometric glyphs alongside color so status never relies on hue alone (CVD-safe).
 */
export function StatusBadge({ label, tone = 'neutral' }: { label: string; tone?: SemanticTone }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap border px-2 py-0.5 text-[12px] font-semibold leading-tight"
      style={{ ...TONE_STYLES[tone], borderRadius: 'var(--radius-control)' }}
    >
      <ToneGlyph tone={tone} />
      <span>{label}</span>
    </span>
  );
}

/** Quiet monochrome metadata tag (Active, Office, Local, ADMIN) — avoids rainbow badge soup */
export function MetaLabel({ label }: { label: string }) {
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap text-[12px] font-medium"
      style={{ color: 'var(--text-secondary)' }}
    >
      <CircleDot className="h-3 w-3 opacity-60" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-2xl',
  tone = 'default',
  children
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  tone?: 'default' | 'danger';
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--scrim-bg)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden border ${maxWidth}`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: tone === 'danger' ? 'var(--state-danger-border)' : 'var(--border-control)',
          borderTopWidth: '3px',
          borderTopColor: tone === 'danger' ? 'var(--danger-fill)' : 'var(--text-primary)',
          borderRadius: 'var(--radius-panel)',
          boxShadow: 'var(--shadow-popover)'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="min-w-0">
            <h3
              className="truncate text-[16px] font-bold"
              style={{ color: tone === 'danger' ? 'var(--state-danger)' : 'var(--text-primary)' }}
            >
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center border transition-colors hover:bg-[var(--bg-surface-hover)]"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
              borderRadius: 'var(--radius-control)'
            }}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function SlideOver({
  open,
  onClose,
  title,
  subtitle,
  width = 'max-w-2xl',
  children
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  width?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ backgroundColor: 'var(--scrim-bg)' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`flex h-full w-full flex-col border-s ${width}`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-control)',
          boxShadow: 'var(--shadow-popover)'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{
            borderColor: 'var(--border-hairline)',
            borderTop: '3px solid var(--text-primary)'
          }}
        >
          <div className="min-w-0">
            <h3 className="truncate text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center border transition-colors hover:bg-[var(--bg-surface-hover)]"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
              borderRadius: 'var(--radius-control)'
            }}
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center border border-dashed px-6 py-10 text-center"
      style={{
        borderColor: 'var(--border-control)',
        borderRadius: 'var(--radius-panel)',
        backgroundColor: 'var(--bg-surface-subtle)'
      }}
    >
      <div className="text-[14px] font-bold" style={{ color: 'var(--text-primary)' }}>
        {title}
      </div>
      <p className="mt-1 max-w-md text-[12px]" style={{ color: 'var(--text-muted)' }}>
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export interface ToastItem {
  id: number;
  tone: 'success' | 'error' | 'info';
  message: string;
}

export function ToastViewport({
  items,
  onDismiss
}: {
  items: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="fixed bottom-4 left-4 z-[60] flex max-w-md flex-col gap-2">
      {items.map((t) => {
        const style =
          t.tone === 'success'
            ? TONE_STYLES.success
            : t.tone === 'error'
              ? TONE_STYLES.danger
              : TONE_STYLES.info;
        return (
          <div
            key={t.id}
            role="status"
            className="flex items-start gap-2.5 border px-4 py-3 text-[13px] font-medium"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: style.borderColor,
              borderInlineStartWidth: '3px',
              borderInlineStartColor: style.color,
              borderRadius: 'var(--radius-control)',
              color: 'var(--text-primary)',
              boxShadow: 'var(--shadow-popover)'
            }}
          >
            <span className="mt-0.5 shrink-0" style={{ color: style.color }}>
              {t.tone === 'success' ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : t.tone === 'error' ? (
                <AlertCircle className="h-4 w-4" />
              ) : (
                <Info className="h-4 w-4" />
              )}
            </span>
            <span className="flex-1 text-[12px] leading-relaxed">{t.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="opacity-70 hover:opacity-100"
              aria-label="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
