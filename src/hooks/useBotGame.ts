import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/api';
import { startBotGame } from '../services/botGame';
import type { CapacityRefusal } from '../types/capacity';
import { capacityRefusal } from '../utils/capacity';
import { errorMessage, isNetworkOrServerFailure } from '../utils/errorMessage';
import { cat } from '../i18n/t';

/** Why a bot game didn't start, worded as LobbyRoom's botFailure words it: no answer or a 5xx means the bots are away. */
export function botGameFailure(e: unknown): string {
    return e instanceof ApiError && isNetworkOrServerFailure(e.status) ? cat().table.botsUnavailable : errorMessage(e, cat().errors.generic);
}

/**
 * One click to a game against three bots (spec §6): Doma's "Igraj odmah", the landing page's Botovi and the
 * needs-an-account page. `before` runs first (the landing page makes a visitor a guest). A refusal is worded for the
 * page; ALREADY_IN_GAME also tells the page to look for the running game at once. `play` resolves true once the game
 * page opens, false after a refusal (Ruling 48: the landing page shows a guest it made only then).
 * `guide`: Škola bele's hand 2, sent with the guide mark (capacity spec §4.4) and opened in guide mode
 * (/game/<id>?guide=1, open beta §7.3).
 * `refusal`: the capacity gate said no (GUESTS_PAUSED or NEW_GAMES_PAUSED, capacity spec §8); `error` is null then,
 * since the page words a refusal itself. Read before botGameFailure, which takes any 5xx for "the bots are away".
 */
export function useBotGame({ onAlreadyInGame, guide = false }: { onAlreadyInGame?: () => void; guide?: boolean } = {}): {
    play: (before?: () => Promise<unknown>) => Promise<boolean>;
    starting: boolean;
    error: string | null;
    refusal: CapacityRefusal | null;
} {
    const navigate = useNavigate();
    const [starting, setStarting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [refusal, setRefusal] = useState<CapacityRefusal | null>(null);

    const play = async (before?: () => Promise<unknown>) => {
        setStarting(true);
        setError(null);
        setRefusal(null);
        try {
            await before?.();
            const { gameId } = await startBotGame({ guide });
            navigate(guide ? `/game/${gameId}?guide=1` : `/game/${gameId}`);
            return true;
        } catch (e) {
            if (e instanceof ApiError && e.code === 'ALREADY_IN_GAME') onAlreadyInGame?.();
            const refused = capacityRefusal(e);
            setRefusal(refused);
            setError(refused ? null : botGameFailure(e));
            setStarting(false);
            return false;
        }
    };

    return { play, starting, error, refusal };
}
