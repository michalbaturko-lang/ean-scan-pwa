// Vercel Function: GET /api/polohy – shared positions, the same for every phone (see server/sync.js).
import {handle} from '../server/sync.js';
import {redisStore} from '../server/redis-store.js';

export async function GET(request) { return handle(request, redisStore(), process.env.SKLAD_KOD); }
