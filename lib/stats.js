import { createHash } from 'node:crypto';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

export const KEY_USERS_HLL = 'gu:stats:users_hll';
export const KEY_LOGINS = 'gu:stats:logins';
export const KEY_DOWNLOADS = 'gu:stats:downloads';

const hasRedis = Boolean(
  (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) &&
    (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN),
);

const defaultRedis = hasRedis ? Redis.fromEnv() : null;
const ephemeralCache = new Map();

const relayLimiter = defaultRedis
  ? new Ratelimit({
      redis: defaultRedis,
      limiter: Ratelimit.slidingWindow(60, '1 m'),
      prefix: 'gu:rl:relay',
      ephemeralCache,
      timeout: 1500,
    })
  : null;

const otpLimiter = defaultRedis
  ? new Ratelimit({
      redis: defaultRedis,
      limiter: Ratelimit.slidingWindow(12, '10 m'),
      prefix: 'gu:rl:otp',
      ephemeralCache,
      timeout: 1500,
    })
  : null;

const withBudget = (p, fallback, ms = 800) =>
  Promise.race([
    p.catch(() => fallback),
    new Promise(resolve => setTimeout(() => resolve(fallback), ms)),
  ]);

const clientIp = req =>
  req.headers.get('x-real-ip')?.trim() ||
  req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
  'anon';

export async function checkRateLimit(req, isOtp) {
  const limiter = isOtp ? otpLimiter : relayLimiter;
  if (!limiter) return { allowed: true };
  try {
    const res = await limiter.limit(clientIp(req));
    return { allowed: res.success, reset: res.reset };
  } catch {
    return { allowed: true };
  }
}

export async function recordStudent(admno, countLogin, client = defaultRedis) {
  if (!client || !admno) return;
  const hash = createHash('sha256').update(admno).digest('hex');
  const pipe = client.pipeline();
  pipe.pfadd(KEY_USERS_HLL, hash);
  if (countLogin) pipe.incr(KEY_LOGINS);
  await withBudget(pipe.exec(), null);
}

export async function recordDownload(client = defaultRedis) {
  if (!client) return;
  await withBudget(client.incr(KEY_DOWNLOADS), 0);
}

export async function getStats(client = defaultRedis) {
  if (!client) return { users: 0, logins: 0, downloads: 0 };
  const pipe = client.pipeline();
  pipe.pfcount(KEY_USERS_HLL);
  pipe.get(KEY_LOGINS);
  pipe.get(KEY_DOWNLOADS);
  const res = await withBudget(pipe.exec(), [0, 0, 0]);
  return {
    users: Number(res?.[0] || 0),
    logins: Number(res?.[1] || 0),
    downloads: Number(res?.[2] || 0),
  };
}
