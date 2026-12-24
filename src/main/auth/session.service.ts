import { AppError } from '../../shared/errors';
import type { SessionDto, UserDto } from '../../shared/types/auth.types';

interface RateLimitState {
  failedAttempts: number;
  lockedUntilMs: number | null;
}

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_LOCKOUT_MS = 60_000;

export class SessionService {
  private currentSession: SessionDto | null = null;
  private readonly loginAttempts = new Map<string, RateLimitState>();
  readonly maxAttempts: number;
  readonly lockoutMs: number;

  constructor(options?: { maxAttempts?: number; lockoutMs?: number }) {
    this.maxAttempts = options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.lockoutMs = options?.lockoutMs ?? DEFAULT_LOCKOUT_MS;
  }

  setCurrentUser(user: UserDto): SessionDto {
    const session: SessionDto = {
      user,
      authenticatedAt: new Date().toISOString()
    };
    this.currentSession = session;
    return session;
  }

  updateCurrentUser(user: UserDto): void {
    if (this.currentSession && this.currentSession.user.id === user.id) {
      if (!user.isActive) {
        this.currentSession = null;
        return;
      }
      this.currentSession = {
        ...this.currentSession,
        user
      };
    }
  }

  invalidateUser(userId: number): void {
    if (this.currentSession && this.currentSession.user.id === userId) {
      this.currentSession = null;
    }
  }

  getSession(): SessionDto | null {
    return this.currentSession;
  }

  getCurrentUser(): UserDto | null {
    return this.currentSession?.user ?? null;
  }

  requireCurrentUser(): UserDto {
    if (!this.currentSession) {
      throw new AppError('UNAUTHENTICATED', 'Authentication is required');
    }
    return this.currentSession.user;
  }

  clearSession(): void {
    this.currentSession = null;
  }

  assertNotLocked(username: string, nowMs = Date.now()): void {
    const key = username.trim().toLowerCase();
    const state = this.loginAttempts.get(key);
    if (state?.lockedUntilMs && state.lockedUntilMs > nowMs) {
      const retryAfterSeconds = Math.ceil((state.lockedUntilMs - nowMs) / 1000);
      throw new AppError(
        'ACCOUNT_LOCKED',
        'Account temporarily locked due to too many failed login attempts',
        { retryAfterSeconds }
      );
    }
    if (state?.lockedUntilMs && state.lockedUntilMs <= nowMs) {
      this.loginAttempts.delete(key);
    }
  }

  recordFailedLogin(username: string, nowMs = Date.now()): void {
    const key = username.trim().toLowerCase();
    const current = this.loginAttempts.get(key) ?? { failedAttempts: 0, lockedUntilMs: null };
    const failedAttempts = current.failedAttempts + 1;
    const lockedUntilMs = failedAttempts >= this.maxAttempts ? nowMs + this.lockoutMs : null;
    this.loginAttempts.set(key, { failedAttempts, lockedUntilMs });
  }

  clearFailedLogins(username: string): void {
    this.loginAttempts.delete(username.trim().toLowerCase());
  }
}
