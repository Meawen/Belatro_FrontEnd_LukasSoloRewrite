/**
 * Why the server wouldn't start a new game (capacity spec §4, §8), from its two refusal codes: GUESTS_PAUSED
 * (guests wait while accounts go first) and NEW_GAMES_PAUSED (nobody starts one for now; games already running carry
 * on). Both come as a 503 from a REST start, or in a refused rematch's frame. utils/capacity reads them.
 */
export type CapacityRefusal = 'guestsPaused' | 'newGamesPaused';

/** The admin's switch for new games (capacity spec §4.1): every start, only accounts', or none. Running games finish. */
export type NewGames = 'OPEN' | 'ACCOUNTS_ONLY' | 'PAUSED';

/** The load from the server's own lateness (capacity spec §4.2): under both levels, over the lower one, or the higher. */
export type LoadLevel = 'NORMAL' | 'LOWER' | 'HIGHER';

/** PUT /admin/capacity/limits (B7's CapacityLimitsDTO): all five go together; the CPU levels are ms of lateness. */
export interface CapacityLimits {
    botGameCeiling: number;
    guestShare: number;
    tableCap: number;
    cpuLowerMs: number;
    cpuHigherMs: number;
}

/**
 * GET /admin/capacity and both PUTs' answer (B7's CapacityStatusDTO, capacity spec §6): the switch, what's running
 * against each limit, the load with its smoothed lateness, and today's (Europe/Zagreb) cuts and automatic pauses.
 */
export interface CapacityStatus extends CapacityLimits {
    newGames: NewGames;
    botGames: number;
    guestGames: number;
    tables: number;
    load: LoadLevel;
    latenessMs: number;
    guestGamesCutToday: number;
    autoPausesToday: number;
}
