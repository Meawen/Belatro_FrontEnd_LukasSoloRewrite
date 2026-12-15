import { apiClient } from './api';

/** POST /lobbies/bot-game's answer (spec §6): the started game, and its hidden table. */
export interface BotGameStarted {
    gameId: string;
    lobbyId: string;
}

/**
 * A game against three bots, started at once (spec §6), for a member or a guest. The server opens a hidden casual
 * table, seats three bots and starts it. It answers 409 ALREADY_IN_GAME while the caller has a game running, and 503
 * GUESTS_PAUSED or NEW_GAMES_PAUSED when the capacity gate refuses (capacity spec §8; utils/capacity).
 * `guide`: Škola bele's hand 2 (?guide=true), which still starts while guests are refused; only Paused or the higher
 * CPU level stops it (capacity spec §4.4).
 */
export async function startBotGame({ guide = false }: { guide?: boolean } = {}): Promise<BotGameStarted> {
    return apiClient.post<BotGameStarted>(guide ? '/lobbies/bot-game?guide=true' : '/lobbies/bot-game');
}
