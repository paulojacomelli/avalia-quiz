import { createHash } from 'node:crypto';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { ensureFirebaseAdmin } from './firestore.js';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(clientKey: string): RateLimitResult | Promise<RateLimitResult>;
}

const DEFAULT_MAX = Number(process.env.MCP_RATE_LIMIT_MAX || 10);
const DEFAULT_WINDOW_MS = Number(process.env.MCP_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000);

/** Janela deslizante pura: recebe os registros anteriores e devolve os novos. */
function slideWindow(previous: number[], now: number, maxRequests: number, windowMs: number) {
  const timestamps = previous.filter((ts) => ts > now - windowMs);

  if (timestamps.length >= maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((timestamps[0] + windowMs - now) / 1000));
    return { timestamps, result: { allowed: false, remaining: 0, retryAfterSeconds } };
  }

  timestamps.push(now);
  return {
    timestamps,
    result: { allowed: true, remaining: maxRequests - timestamps.length, retryAfterSeconds: 0 },
  };
}

/** Em memória: serve apenas para o processo único do transporte stdio. */
export class WriteRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, number[]>();

  constructor(
    private readonly maxRequests = DEFAULT_MAX,
    private readonly windowMs = DEFAULT_WINDOW_MS
  ) {}

  check(clientKey: string, now = Date.now()): RateLimitResult {
    const { timestamps, result } = slideWindow(
      this.buckets.get(clientKey) ?? [],
      now,
      this.maxRequests,
      this.windowMs
    );
    this.buckets.set(clientKey, timestamps);
    return result;
  }
}

/**
 * Persistido no Firestore: vale entre instâncias serverless.
 * A coleção é fechada para clientes pelo bloqueio padrão das regras.
 * O IP é gravado apenas como hash. Se o Firestore falhar, a escrita é recusada.
 */
export class FirestoreRateLimiter implements RateLimiter {
  constructor(
    private readonly maxRequests = DEFAULT_MAX,
    private readonly windowMs = DEFAULT_WINDOW_MS
  ) {}

  async check(clientKey: string): Promise<RateLimitResult> {
    ensureFirebaseAdmin();
    const db = getFirestore();
    const id = createHash('sha256').update(clientKey).digest('hex');
    const ref = db.collection('mcp_rate_limits').doc(id);

    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const now = Date.now();
      const { timestamps, result } = slideWindow(
        snap.data()?.timestamps ?? [],
        now,
        this.maxRequests,
        this.windowMs
      );
      if (result.allowed) {
        tx.set(ref, { timestamps, expiresAt: Timestamp.fromMillis(now + this.windowMs) });
      }
      return result;
    });
  }
}
