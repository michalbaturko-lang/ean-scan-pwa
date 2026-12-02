// Store for server/sync.js on Upstash Redis (Vercel Marketplace). Scans live in one hash; a field is written only if it
// is new (HSETNX), so a scan is never overwritten. Credentials come from the environment variables Vercel adds with the
// integration (KV_REST_API_URL/TOKEN or UPSTASH_REDIS_REST_URL/TOKEN).
import {Redis} from '@upstash/redis';

const SCANS = 'ean-scan:scans', PRODUCTS = 'ean-scan:products', PREFIX = 'ean-scan:';
// Imported product names ("produkt/<ean>") live in their own hash; a newer import replaces the name.
export function redisStore(redis = Redis.fromEnv()) {
  return {
    get: key => key.startsWith('scan/') ? redis.hget(SCANS, key) : key.startsWith('produkt/') ? redis.hget(PRODUCTS, key) : redis.get(PREFIX + key),
    add: async (key, value) => (await redis.hsetnx(SCANS, key, value)) === 1,
    put: (key, value) => key.startsWith('produkt/') ? redis.hset(PRODUCTS, {[key]: value}) : redis.set(PREFIX + key, value),   // summary cache or product name
    getAll: async prefix => prefix === 'produkt/' ? (await redis.hgetall(PRODUCTS)) || {} : {},
    // Batches: one pipeline of HSETNX (each scan still written only if new), one HMGET per chunk of keys.
    addMany: async entries => {
      if (!entries.length) return [];
      const p = redis.pipeline();
      for (const [key, value] of entries) p.hsetnx(SCANS, key, value);
      return (await p.exec()).map(r => r === 1);
    },
    getMany: async keys => { if (!keys.length) return []; const got = (await redis.hmget(SCANS, ...keys)) || {}; return keys.map(k => got[k] ?? null); },
    list: async prefix => (await redis.hkeys(SCANS)).filter(k => k.startsWith(prefix)),
  };
}
