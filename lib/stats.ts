import { createHash } from 'node:crypto';
import { Ratelimit } from '@upstash/ratelimit';
import type { Redis } from '@upstash/redis';
import { redis } from './redis.ts';

export const KEY_USERS_HLL = 'gu:stats:users_hll';
export const KEY_LOGINS = 'gu:stats:logins';
export const KEY_DOWNLOADS = 'gu:stats:downloads';

const ephemeralCache = new Map<string, number>();

const relayLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(60, '1 m'),
      prefix: 'gu:rl:relay',
      ephemeralCache,
      timeout: 1500,
    })
  : null;

const otpLimiter = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(12, '10 m'),
      prefix: 'gu:rl:otp',
      ephemeralCache,
      timeout: 1500,
    })
  : null;

const withBudget = <T>(p: Promise<T>, fallback: T, ms = 800): Promise<T> =>
  Promise.race([
    p.catch(() => fallback),
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);

const clientIp = (req: Request): string =>
  req.headers.get('x-real-ip')?.trim() ||
  req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
  'anon';

export async function checkRateLimit(
  req: Request,
  isOtp: boolean,
): Promise<{ allowed: boolean; reset?: number }> {
  const limiter = isOtp ? otpLimiter : relayLimiter;
  if (!limiter) return { allowed: true };
  try {
    const res = await limiter.limit(clientIp(req));
    return { allowed: res.success, reset: res.reset };
  } catch {
    return { allowed: true };
  }
}

export async function recordStudent(
  admno: string,
  countLogin: boolean,
  client: Redis | null = redis,
): Promise<void> {
  if (!client || !admno) return;
  const hash = createHash('sha256').update(admno).digest('hex');
  const pipe = client.pipeline();
  pipe.pfadd(KEY_USERS_HLL, hash);
  if (countLogin) pipe.incr(KEY_LOGINS);
  await withBudget(pipe.exec(), null);
}

export async function recordDownload(client: Redis | null = redis): Promise<void> {
  if (!client) return;
  await withBudget(client.incr(KEY_DOWNLOADS), 0);
}

export interface StatsSnapshot {
  users: number;
  logins: number;
  downloads: number;
}

export async function getStats(client: Redis | null = redis): Promise<StatsSnapshot> {
  if (!client) return { users: 0, logins: 0, downloads: 0 };
  const pipe = client.pipeline();
  pipe.pfcount(KEY_USERS_HLL);
  pipe.get<number>(KEY_LOGINS);
  pipe.get<number>(KEY_DOWNLOADS);
  const res = await withBudget(pipe.exec<[number, number | null, number | null]>(), [0, 0, 0]);
  return {
    users: Number(res?.[0] || 0),
    logins: Number(res?.[1] || 0),
    downloads: Number(res?.[2] || 0),
  };
}
