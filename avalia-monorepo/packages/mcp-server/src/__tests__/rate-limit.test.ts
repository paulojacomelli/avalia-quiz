import { describe, it, expect } from 'vitest';
import { WriteRateLimiter } from '../rate-limit.js';

describe('WriteRateLimiter', () => {
  it('permite até maxRequests dentro da janela e bloqueia a próxima', () => {
    const limiter = new WriteRateLimiter(3, 60_000);
    const t0 = 1_000_000;

    expect(limiter.check('client-1', t0)).toEqual({ allowed: true, remaining: 2, retryAfterSeconds: 0 });
    expect(limiter.check('client-1', t0 + 1000)).toEqual({ allowed: true, remaining: 1, retryAfterSeconds: 0 });
    expect(limiter.check('client-1', t0 + 2000)).toEqual({ allowed: true, remaining: 0, retryAfterSeconds: 0 });

    const blocked = limiter.check('client-1', t0 + 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('libera novamente após a janela expirar', () => {
    const limiter = new WriteRateLimiter(2, 10_000);
    const t0 = 2_000_000;

    expect(limiter.check('client-2', t0).allowed).toBe(true);
    expect(limiter.check('client-2', t0 + 1000).allowed).toBe(true);
    expect(limiter.check('client-2', t0 + 2000).allowed).toBe(false);

    const afterWindow = limiter.check('client-2', t0 + 11_001);
    expect(afterWindow.allowed).toBe(true);
    expect(afterWindow.remaining).toBe(1);
  });
});
