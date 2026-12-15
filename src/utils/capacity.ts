import { ApiError } from '../services/api';
import type { CapacityRefusal } from '../types/capacity';

/** The backend's two refusal codes (CapacityRefusedException), as the SPA names them. */
const REFUSALS = new Map<string, CapacityRefusal>([
    ['GUESTS_PAUSED', 'guestsPaused'],
    ['NEW_GAMES_PAUSED', 'newGamesPaused'],
]);

/**
 * Which brake refused a new game (capacity spec §8), from an ApiError's code (a 503 from a REST start) or a plain
 * code (a refused rematch's frame); null for anything else. A caller checks this before any 5xx test
 * (isNetworkOrServerFailure): both refusals are 503s, which would otherwise read as "the bots are away".
 */
export function capacityRefusal(e: unknown): CapacityRefusal | null {
    const code = e instanceof ApiError ? e.code : typeof e === 'string' ? e : undefined;
    return code === undefined ? null : REFUSALS.get(code) ?? null;
}
