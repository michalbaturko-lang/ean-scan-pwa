// Store for server/sync.js on Upstash Redis (Vercel Marketplace). Scans live in one hash; a field is written only if it
// is new (HSETNX), so a scan is never overwritten. Credentials come from the environment variables Vercel adds with the
// integration (KV_REST_API_URL/TOKEN or UPSTASH_REDIS_REST_URL/TOKEN).
import {Redis} from '@upstash/redis';

const SCANS = 'ean-scan:scans', PREFIX = 'ean-scan:';
export function redisStore(redis = Redis.fromEnv()) {
  return {
    get: key => key.startsWith('scan/') ? redis.hget(SCANS, key) : redis.get(PREFIX + key),
    add: async (key, value) => (await redis.hsetnx(SCANS, key, value)) === 1,
    put: (key, value) => redis.set(PREFIX + key, value),   // only the derived summary cache, rebuildable from scans
    list: async prefix => (await redis.hkeys(SCANS)).filter(k => k.startsWith(prefix)),
  };
}
