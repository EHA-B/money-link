import React, { useState } from 'react';
import { Moon, Sun, Globe2 } from 'lucide-react';
import { BrandLockup } from './BrandLogo';
import { api, isElectronBridge } from '../services/api';
import { formatApiError } from '../lib/errorMessages';
import type { AppLocale, ColorMode, SessionDto } from '../types/api';

/**
 * Austere Institutional Sign-In Sheet for تيتشر موني · Teacher Money.
 * Zero SaaS marketing cards · Zero tech-stack bragging · Zero hardcoded credentials displayed.
 */
export function LoginView({
  colorMode,
  onToggleColorMode,
  locale,
  onToggleLocale,
  onLoggedIn
}: {
  colorMode: ColorMode;
  onToggleColorMode: () => void;
  locale: AppLocale;
  onToggleLocale: () => void;
  onLoggedIn: (session: SessionDto) => void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isAr = locale === 'ar';
  const liveBridge = isElectronBridge();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session = await api.auth.login({ username: username.trim(), password });
      onLoggedIn(session);
    } catch (err) {
      setError(formatApiError(err, locale));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="flex min-h-screen flex-col justify-between px-6 py-5"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      {/* Minimal Header */}
      <div className="flex items-center justify-between">
        <BrandLockup size={32} horizontal />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleColorMode}
            className="tm-btn-secondary flex h-[36px] w-[36px] items-center justify-center px-0"
            style={{ minHeight: '36px' }}
            aria-label="Toggle Theme"
          >
            {colorMode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onToggleLocale}
            className="tm-btn-secondary flex h-[36px] items-center gap-1.5 px-3 text-[12px]"
            style={{ minHeight: '36px' }}
          >
            <Globe2 className="h-3.5 w-3.5" />
            <span>{isAr ? 'EN' : 'AR'}</span>
          </button>
        </div>
      </div>

      {/* Centered Vault Authentication Sheet */}
      <div className="mx-auto w-full max-w-[420px]">
        <div
          className="border p-7"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-control)',
            borderTop: '3px solid var(--text-primary)',
            borderRadius: 'var(--radius-panel)'
          }}
        >
          <div className="border-b pb-4" style={{ borderColor: 'var(--border-hairline)' }}>
            <h1 className="text-[20px] font-bold" style={{ color: 'var(--text-primary)' }}>
              {isAr ? 'تسجيل دخول الموظف' : 'Operator Sign In'}
            </h1>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
              {isAr
                ? 'أدخل بيانات حسابك لفتح جلسة مكتب الحوالات والخزينة.'
                : 'Enter your assigned credentials to open your desk session.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 border px-3.5 py-2.5 text-[12px] font-semibold"
              style={{
                backgroundColor: 'var(--state-danger-bg)',
                borderColor: 'var(--state-danger-border)',
                borderInlineStartWidth: '3px',
                borderInlineStartColor: 'var(--state-danger)',
                borderRadius: 'var(--radius-control)',
                color: 'var(--state-danger)'
              }}
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="tm-login-user"
                className="mb-1.5 block text-[13px] font-semibold"
                style={{ color: 'var(--text-secondary)' }}
              >
                {isAr ? 'اسم المستخدم' : 'Username'}
              </label>
              <input
                id="tm-login-user"
                autoFocus
                className="tm-input tm-code w-full"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoComplete="username"
              />
            </div>

            <div>
              <label
                htmlFor="tm-login-pass"
                className="mb-1.5 block text-[13px] font-semibold"
                style={{ color: 'var(--text-secondary)' }}
              >
                {isAr ? 'كلمة المرور' : 'Password'}
              </label>
              <input
                id="tm-login-pass"
                className="tm-input tm-code w-full"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="tm-btn-primary mt-2 w-full text-[14px]"
            >
              {loading
                ? (isAr ? 'جارٍ التحقق من الصلاحية...' : 'Verifying credentials...')
                : (isAr ? 'فتح الجلسة' : 'Sign In')}
            </button>
          </form>

          <div
            className="mt-5 flex items-center justify-between border-t pt-3.5 text-[12px]"
            style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
          >
            <span>
              {liveBridge
                ? (isAr ? 'حالة الربط: قاعدة البيانات المحلية متصلة' : 'Connection: Local DB connected')
                : (isAr ? 'وضع المعاينة التفاعلية (بدون قاعدة حقيقية)' : 'Interactive preview mode')}
            </span>
            {!liveBridge && (
              <button
                type="button"
                onClick={() => { setUsername('admin'); setPassword('preview'); }}
                className="font-semibold underline"
                style={{ color: 'var(--brand-ink)' }}
              >
                {isAr ? 'تعبئة تجربة' : 'Demo fill'}
              </button>
            )}
          </div>
        </div>

        <p className="mt-4 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {isAr
            ? 'جميع الحركات والتسجيلات موثّقة في سجل التدقيق الداخلي.'
            : 'All financial actions are recorded in the internal audit trail.'}
        </p>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--text-muted)' }}>
        <span>{isAr ? 'تيتشر موني للحوالات والصرافة' : 'Teacher Money Exchange & Remittance'}</span>
        <span className="tm-code">v0.1.0</span>
      </div>
    </div>
  );
}
