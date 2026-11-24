// Vercel Function: POST /api/scany – phones send copies of their zone scans (see server/sync.js).
import {handle} from '../server/sync.js';
import {redisStore} from '../server/redis-store.js';

export async function POST(request) { return handle(request, redisStore(), process.env.SKLAD_KOD); }
