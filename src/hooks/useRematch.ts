import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGameWebSocket } from './useGameWebSocket';
import type { RematchFrame } from '../types/game';
import type { CapacityRefusal } from '../types/capacity';
import { capacityRefusal } from '../utils/capacity';

/** How long the game-over screen waits for a rematch to start; the server keeps votes 2 minutes. */
const REMATCH_WINDOW_MS = 2 * 60 * 1000;

/** The game-over screen's rematch (R-45), for the board's end sheet (Board's `rematch` prop). */
export interface RematchState {
    /** How many of the four want a rematch, from the latest VOTE frame. */
    votes: number;
    /** My vote went out: Play again is off until the outcome (a START, a CANCEL, a REFUSED, or the two minutes) (R29). */
    voted: boolean;
    /** Who declined: there will be no rematch. */
    cancelledBy: string | null;
    /** Two minutes passed without a START. */
    expired: boolean;
    /**
     * Why the server wouldn't start the new game (a REFUSED frame, capacity spec §8); it cleared the votes, so mine may
     * go out again. The next Play again clears it.
     */
    refused: CapacityRefusal | null;
    /** Vote for a rematch (Play again), once: a second vote started a second rematch with bots at the table (R29). */
    playAgain: () => void;
    /** Decline the rematch for everyone, then go to `to`: the game page's way out (open beta §6). */
    leave: (to: string) => void;
}

/**
 * Rematch over /topic/games/{id}/rematch (RematchSocketController). `offered` is true once the game is
 * COMPLETED, or a ranked forfeit ended it (gameView.rematchOffered). When all four have voted, the
 * server starts a new casual game and every seat gets START with its id.
 */
export function useRematch(gameId: string, offered: boolean): RematchState {
    const navigate = useNavigate();
    const [votes, setVotes] = useState(0);
    // a ref as well as state: two taps before a render must still send one vote
    const sent = useRef(false);
    const [voted, setVoted] = useState(false);
    const [cancelledBy, setCancelledBy] = useState<string | null>(null);
    const [expired, setExpired] = useState(false);
    const [refused, setRefused] = useState<CapacityRefusal | null>(null);

    const { subscribeToRematch, unsubscribeFromRematch, voteRematch, declineRematch } = useGameWebSocket({
        onRematchUpdate: (frame: RematchFrame) => {
            if (frame.type === 'VOTE') setVotes(frame.accepted.length);
            else if (frame.type === 'START') navigate(`/game/${frame.newGameId}`, { replace: true });
            else if (frame.type === 'CANCEL') setCancelledBy(frame.by);
            else if (frame.type === 'REFUSED') {
                // the gate said no and the server dropped every vote (RematchService): Play again is on again. A code
                // this SPA doesn't know yet (a later gate) still says why, with the paused line
                setRefused(capacityRefusal(frame.code) ?? 'newGamesPaused');
                setVotes(0);
                sent.current = false;
                setVoted(false);
            }
        },
    });

    useEffect(() => {
        if (!offered) return;
        subscribeToRematch(gameId);
        return () => unsubscribeFromRematch(gameId);
    }, [gameId, offered, subscribeToRematch, unsubscribeFromRematch]);

    // Counted from the moment the game-over screen appears; the server's window is never shorter
    useEffect(() => {
        if (!offered) return;
        const timer = window.setTimeout(() => setExpired(true), REMATCH_WINDOW_MS);
        return () => window.clearTimeout(timer);
    }, [offered]);

    // a vote the socket could not send (it is down) may be tried again
    const playAgain = useCallback(() => {
        if (sent.current || !voteRematch(gameId)) return;
        sent.current = true;
        setVoted(true);
        setRefused(null);
    }, [gameId, voteRematch]);

    const leave = useCallback((to: string) => {
        declineRematch(gameId);
        navigate(to);
    }, [gameId, declineRematch, navigate]);

    return { votes, voted, cancelledBy, expired, refused, playAgain, leave };
}
