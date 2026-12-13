import { handOrder, type FrozenOrder } from './handOrder';
import { cardId, type CardId } from './rules';
import { completedTrick, displayedTrick, type SeatPosition, type Team, type TrickModel } from './trick';
import type { BoardState } from './accept';
import {
    PHASE_LABEL, SUIT_LABEL, cardLabel, declarationLines, endSentence, isBelaCard, rematchOffered, seatsFromMe, teamOf, trumpOf,
} from '../../game/gameView';
import { isBot } from '../../lobby/lobbyModel';
import type { Boja, GameBid, GameCard, GamePhase, LastChallengeView, ZvanjaView } from '../../../types/game';
import { cat } from '../../../i18n/t';

export type { SeatPosition, Team, TrickModel, TrickPlayModel } from './trick';

/** The felt per trump (spec §5.7): the four aces are the seasons. */
export type Season = 'none' | 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASON: Record<Boja, Season> = { HERC: 'spring', KARA: 'summer', PIK: 'autumn', TREF: 'winter' };

const POSITIONS: readonly SeatPosition[] = ['me', 'right', 'partner', 'left'];

/**
 * A move sent and not yet confirmed (spec §5.3.5): it locks the hand (or the bid panel) until a state
 * newer than the one it was sent from is accepted, my turn passes, or the send is known lost.
 * `version`/`receivedAt` identify that state; a card stays `lifted` for 2 s, then drops back while
 * the lock holds.
 */
export type Pending =
    | { kind: 'card'; cardId: CardId; at: number; lifted: boolean; version: number | null; receivedAt: number }
    | { kind: 'bid'; at: number; version: number | null; receivedAt: number };

/** The board's input state: one move in flight, and the card the bela prompt asks about. */
export interface InputState {
    pending: Pending | null;
    belaCardId: CardId | null;
}

export const NO_INPUT: InputState = { pending: null, belaCardId: null };

/** What the board keeps between states besides the state itself. */
export interface BoardLocal {
    /** The hand's frozen suit-group order: the previous model's `order`. */
    order: FrozenOrder | null;
    /** Completed tricks counted this hand, the piles without tricksWonA/B; null when unknown (a snapshot). */
    counted: { a: number; b: number } | null;
    input: InputState;
}

export const EMPTY_LOCAL: BoardLocal = { order: null, counted: null, input: NO_INPUT };

export interface SeatModel {
    id: string;
    position: SeatPosition;
    team: Team | null;
    isMe: boolean;
    /** A server-side bot (PlayerPublicInfo.bot, lobbyModel `isBot`): a robot mark beside its name. */
    bot: boolean;
    cardsLeft: number;
    /** The seat to act (`data-current`). */
    current: boolean;
    dealer: boolean;
    /** Its bid chip while bidding ('PASS' or the suit called); null once trump is called. */
    bid: 'PASS' | Boja | null;
    /** Bela declared this hand (the B badge on its plate; owner, 2026-11-03). Its zvanja chip comes from `zvanja` (summaryChips). */
    bela: boolean;
    /** Its challenge is gone for the rest of the game (challengeUsedByPlayer). */
    challengeUsed: boolean;
}

export interface HandCardModel {
    /** `data-card`, e.g. "HERC-AS". */
    id: CardId;
    card: GameCard;
    /** The accessible name, e.g. "As Herc" (cardLabel). */
    label: string;
    /** Spec §5.3.5: PLAYING, my turn, no move in flight. Illegal cards stay enabled (fouls, R-19). */
    enabled: boolean;
    /** Sent and waiting for the server: lifted with a gold ring for up to 2 s. */
    pending: boolean;
    /** The trump K or Q with the other in hand: a click opens the bela prompt (R-32). */
    bela: boolean;
    /** The coach marks it (open beta §7.2, §7.3): a ring and ", highlighted" in its name; the board sets it. */
    marked: boolean;
    /** In the coach's `lifted` set (Škola bele redesign §5.4): marked, and raised −12 px; the board sets it. */
    lifted: boolean;
    /** Outside a coach's `lifted` set: its art dims; still enabled and named as ever. The board sets it. */
    dimmed: boolean;
}

export interface EndModel {
    /**
     * The end sheet's heading: "You won!" or "Next time." for a played-out game I sit in (spec §1.4 Win, Loss); else
     * "We needed your seat." for a game cut to make room, "Match cancelled" for CANCELLED unless forfeited, or
     * "Game over".
     */
    title: string;
    /** "Team A wins", or "Team A wins by belot" (COMPLETED only). */
    winnerLine: string | null;
    /** endSentence: why it ended other than played out (`end-reason`). */
    reason: string | null;
    /** A declined ranked match: the page goes to /play with the notice. */
    declined: boolean;
    /** Play again is offered (R-45). */
    rematchOffered: boolean;
    /** A guest's game ended to make room for an account's (endReason MADE_ROOM, capacity spec §5, §8): the cut sheet. */
    madeRoom: boolean;
}

/** Everything the board shows, from one accepted state (spec §5.3.3). */
export interface BoardModel {
    gameId: string;
    me: string;
    /** The state's stateVersion (null from an older backend) and when it was accepted: what a pending move waits past. */
    version: number | null;
    receivedAt: number;
    /** I hold a seat; otherwise the page shows "This game isn't yours or has ended". */
    seated: boolean;
    myTeam: Team | null;
    phase: GamePhase;
    /** The phase in words (R-31), `game-phase`. */
    phaseLabel: string;
    bidding: boolean;
    playing: boolean;
    handComplete: boolean;
    finished: boolean;
    /** seatingOrder rotated to me: me (bottom), right, partner (top), left. Fixed per player id. */
    seats: SeatModel[];
    /** The server's seatingOrder ids (turn order, rotated after every trick and deal). */
    turnOrder: string[];
    /** My hand in handOrder, without any card shown in the trick or in lastTrick. */
    hand: HandCardModel[];
    /** handOrder's frozen order: keep it as `local.order` for the next state. */
    order: FrozenOrder | null;
    /** The trick on the table; null while bidding and after a belot. */
    trick: TrickModel | null;
    /** The hand's last completed trick (§6.1), or null (always after a belot). */
    lastTrick: TrickModel | null;
    bids: GameBid[];
    trump: { suit: Boja; label: string; callerId: string | null } | null;
    season: Season;
    scores: { a: number; b: number };
    /** Tricks won this hand per team (`pile-a`/`pile-b`), counting a completed trick still on the table; null hides the piles. */
    piles: { a: number; b: number } | null;
    dealerId: string | null;
    /** Whose turn it is and when the server's timer fires; null when nobody's. */
    turn: { playerId: string; expiresAt: number | null } | null;
    /** The server's clock is Date.now() + skew (the acceptance rule's estimate; 0 without serverNow). */
    skew: number;
    /** `your-turn`: canBid or canPlay; never in HAND_COMPLETE. */
    yourTurn: boolean;
    canBid: boolean;
    canPlay: boolean;
    /**
     * My Challenge (gameplay rules §6): from the hand's first card while playing (R-2), and in the window unless a
     * right challenge decided the hand (R-3); 'used' where it would show once my challenge is gone for the game.
     */
    challenge: 'hidden' | 'available' | 'used';
    /** Three passes on record and my bid: the dealer must call (R-23). */
    dealerMustCall: boolean;
    /** The bid buttons: canBid and no bid in flight. */
    bidsEnabled: boolean;
    /** Pass: bidsEnabled and not dealerMustCall. */
    passEnabled: boolean;
    /** My challenge is gone for the rest of the game. */
    challengeUsed: boolean;
    /** The card the bela prompt asks about ("Play" / "Play + Bela"), while I can play it. */
    belaPrompt: HandCardModel | null;
    /** The post-hand challenge window, only in HAND_COMPLETE (stale otherwise); null until the server sets it. */
    window: { expiresAt: number } | null;
    /** This hand's declarations (gameplay rules spec §5); null before the trump call and from an older backend. */
    zvanja: ZvanjaView | null;
    /** The game's last challenge; null until the first and from an older backend. */
    lastChallenge: LastChallengeView | null;
    /** The view carries lastChallenge (gameplay rules §5): a challenge is told by its number, never inferred from scores. */
    tellsChallenges: boolean;
    /** While PLAYING, when play opens after the declarations (server clock; waitingForDeclarations); otherwise null. */
    playOpensAt: number | null;
    /** The visually hidden "This hand" summary: `bid` lines, `declaration` lines, `your-team`. */
    summary: { bids: string[]; declarations: string[]; yourTeam: string | null };
    end: EndModel | null;
}

/** Seconds left on a server deadline, as the countdown shows them ("{n} s"); never below 0. */
export function secondsLeft(expiresAt: number, skew: number, now: number): number {
    return Math.max(0, Math.ceil((expiresAt - (now + skew)) / 1000));
}

/** The board for one accepted state (spec §5.3.3). Pure: `local` carries what spans states. */
export function boardModel(state: BoardState, me: string, local: BoardLocal): BoardModel {
    const view = state.publicView;
    const priv = state.privateView;
    const phase = view.gameState;
    const turnOrder = (view.seatingOrder ?? []).map((seat) => seat.id);
    const rotated = seatsFromMe(view.seatingOrder ?? [], me);
    const positions: Record<string, SeatPosition> = Object.fromEntries(rotated.map((seat, i) => [seat.id, POSITIONS[i]]));
    const seated = turnOrder.includes(me);
    const myTeam = teamOf(view, me);
    const trumpSuit = trumpOf(view);
    const bidding = phase === 'BIDDING';
    const playing = phase === 'PLAYING';
    const handComplete = phase === 'HAND_COMPLETE';
    const finished = phase === 'COMPLETED' || phase === 'CANCELLED';
    const yourTurnFlag = priv?.yourTurn === true;
    const canBid = bidding && yourTurnFlag;
    const canPlay = playing && yourTurnFlag;
    const bids = view.bids ?? [];
    const dealerMustCall = canBid && bids.filter((bid) => bid.action === 'PASS').length >= 3;
    const dealerId = view.dealerId ?? (bidding ? turnOrder[3] ?? null : null);
    const pending = local.input.pending;

    // a belot ends the game at the trump call: its view still carries the last hand's trick (backend review B3)
    const belotEnd = view.endReason === 'BELOT';
    const trick = belotEnd ? null : displayedTrick(view, positions);
    const lastTrick = belotEnd ? null : completedTrick(view, positions);
    const onTable = new Set([...(trick?.plays ?? []), ...(lastTrick?.plays ?? [])].map((play) => play.id));
    const held = (priv?.hand ?? []).filter((card) => !onTable.has(cardId(card)));
    const sorted = priv ? handOrder(held, trumpSuit, local.order) : null;
    const hand: HandCardModel[] = (sorted?.cards ?? []).map((card) => {
        const id = cardId(card);
        return {
            id,
            card,
            label: cardLabel(card),
            enabled: canPlay && pending === null,
            pending: pending?.kind === 'card' && pending.cardId === id && pending.lifted,
            bela: isBelaCard(card, held, trumpSuit),
            marked: false,
            lifted: false,
            dimmed: false,
        };
    });

    const seats: SeatModel[] = rotated.map((seat, i) => {
        const bid = bidding ? bids.find((b) => b.playerId === seat.id) : undefined;
        return {
            id: seat.id,
            position: POSITIONS[i],
            team: teamOf(view, seat.id),
            isMe: seat.id === me,
            bot: isBot(seat),
            cardsLeft: seat.cardsLeft,
            current: seat.id === view.currentPlayerId,
            dealer: seat.id === dealerId,
            bid: bid ? (bid.action === 'CALL_TRUMP' && bid.selectedTrump ? bid.selectedTrump : 'PASS') : null,
            bela: view.belaDeclaredByPlayer?.[seat.id] === true,
            challengeUsed: view.challengeUsedByPlayer?.[seat.id] === true || (seat.id === me && priv?.challengeUsed === true),
        };
    });

    const piles = typeof view.tricksWonA === 'number' && typeof view.tricksWonB === 'number'
        ? { a: view.tricksWonA, b: view.tricksWonB }
        : local.counted;
    const lastChallenge = view.lastChallenge ?? null;
    // a card down this hand: in the trick, or a completed trick (R-2); a window a right challenge decided (R-3)
    const cardDown = (trick?.plays.length ?? 0) > 0 || lastTrick !== null || (piles !== null && piles.a + piles.b > 0);
    const decided = lastChallenge?.thisHand === true && lastChallenge.foulFound;
    const challengeShown = priv !== null && ((playing && cardDown) || (handComplete && !decided));

    const caller = [...bids].reverse().find((bid) => bid.action === 'CALL_TRUMP');
    const belaCard = canPlay && local.input.belaCardId ? hand.find((card) => card.id === local.input.belaCardId) ?? null : null;
    const bidsEnabled = canBid && pending?.kind !== 'bid';

    return {
        gameId: view.gameId,
        me,
        version: typeof view.stateVersion === 'number' ? view.stateVersion : null,
        receivedAt: state.receivedAt,
        seated,
        myTeam,
        phase,
        phaseLabel: PHASE_LABEL[phase] ?? phase,
        bidding,
        playing,
        handComplete,
        finished,
        seats,
        turnOrder,
        hand,
        order: sorted?.frozen ?? local.order,
        trick,
        lastTrick,
        bids,
        trump: trumpSuit ? { suit: trumpSuit, label: SUIT_LABEL[trumpSuit], callerId: caller?.playerId ?? null } : null,
        season: trumpSuit ? SEASON[trumpSuit] : 'none',
        scores: { a: view.teamAScore, b: view.teamBScore },
        piles,
        dealerId,
        turn: view.currentPlayerId ? { playerId: view.currentPlayerId, expiresAt: view.turnExpiresAt ?? null } : null,
        skew: state.skew,
        yourTurn: canBid || canPlay,
        canBid,
        canPlay,
        challenge: !challengeShown ? 'hidden' : priv?.challengeUsed ? 'used' : 'available',
        dealerMustCall,
        bidsEnabled,
        passEnabled: bidsEnabled && !dealerMustCall,
        challengeUsed: priv?.challengeUsed === true,
        belaPrompt: belaCard,
        window: handComplete && view.challengeWindowExpiresAt != null ? { expiresAt: view.challengeWindowExpiresAt } : null,
        zvanja: view.zvanja ?? null,
        lastChallenge,
        tellsChallenges: view.lastChallenge !== undefined,
        playOpensAt: playing ? view.zvanja?.playOpensAt ?? null : null,
        summary: {
            bids: bids.map((bid) => `${bid.playerId}: ${bid.action === 'CALL_TRUMP' && bid.selectedTrump ? SUIT_LABEL[bid.selectedTrump] : cat().board.pass}`),
            declarations: declarationLines(view),
            yourTeam: myTeam ? cat().board.menu.yourTeam(myTeam) : null,
        },
        end: finished
            ? {
                title: view.endReason === 'MADE_ROOM' ? cat().capacity.cutTitle
                    : phase === 'CANCELLED' && view.endReason !== 'FORFEIT' ? cat().game.end.cancelled
                    // spec §1.4 Win / Loss: a played-out game, seen from my seat
                    : phase === 'COMPLETED' && view.winnerTeamId && myTeam ? (view.winnerTeamId === myTeam ? cat().game.end.won : cat().game.end.lost)
                        : cat().game.end.over,
                winnerLine: phase === 'COMPLETED' && view.winnerTeamId ? (belotEnd ? cat().game.end.winsByBelot(view.winnerTeamId) : cat().game.end.wins(view.winnerTeamId)) : null,
                reason: endSentence(view),
                declined: view.endReason === 'DECLINED',
                rematchOffered: rematchOffered(view),
                madeRoom: view.endReason === 'MADE_ROOM',
            }
            : null,
    };
}
