// Vercel Function: POST /api/produkty – names of imported products that are not in the catalogue (see server/sync.js).
import {handle} from '../server/sync.js';
import {redisStore} from '../server/redis-store.js';

export async function POST(request) { return handle(request, redisStore(), process.env.SKLAD_KOD); }
