export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class WriteRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(
    maxRequests = Number(process.env.MCP_RATE_LIMIT_MAX || 10),
    windowMs = Number(process.env.MCP_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000)
  ) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(clientKey: string, now = Date.now()): RateLimitResult {
    const cutoff = now - this.windowMs;
    const timestamps = (this.buckets.get(clientKey) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.buckets.set(clientKey, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    timestamps.push(now);
    this.buckets.set(clientKey, timestamps);
    return {
      allowed: true,
      remaining: this.maxRequests - timestamps.length,
      retryAfterSeconds: 0,
    };
  }
}
