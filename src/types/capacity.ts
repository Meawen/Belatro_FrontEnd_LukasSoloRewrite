/**
 * Why the server wouldn't start a new game (capacity spec §4, §8), from its two refusal codes: GUESTS_PAUSED
 * (guests wait while accounts go first) and NEW_GAMES_PAUSED (nobody starts one for now; games already running carry
 * on). Both come as a 503 from a REST start, or in a refused rematch's frame. utils/capacity reads them.
 */
export type CapacityRefusal = 'guestsPaused' | 'newGamesPaused';
