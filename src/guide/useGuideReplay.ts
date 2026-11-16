import { useEffect, useMemo, useState } from 'react';
import { NOTHING_ACCEPTED, acceptFrame, type Accepted, type BoardState, type Frame } from '../components/board/model/accept';
import { endedHand } from '../components/board/model/hands';
import { cardId, type CardId } from '../components/board/model/rules';
import { deckOf, matches, refusalOf, storedHands, trumpOf, type Guide, type GuideFrame, type GuideStep, type RefusalKind } from './script';
import type { Coach, CoachMove } from '../components/board/coach';
import type { GameActions } from '../hooks/useGameViews';
import type { MatchHands } from '../hooks/useMatchHands';
import type { Boja, PublicGameView } from '../types/game';

/** One other seat's move (a public+private pair) every hold.trick, so each finished trick is seen. */
export const PACE_MS = 900;

/** Without a serverNow to measure from, play opens this long after the frame (the server's declaration pause). */
const PAUSE_MS = 5000;

export interface GuideReplay {
    /** The accepted state for <Board state>. */
    state: BoardState;
    /** allowed, marked, onRefused (LearnPage adds panel and leave). */
    coach: Coach;
    /** Called by the Board for an allowed move: the replay moves on. */
    actions: GameActions;
    /** The step whose lesson shows; null before the first. */
    step: GuideStep | null;
    /** The learner is at `step`: its move is awaited, or its beat's hold runs. */
    ready: boolean;
    refusal: RefusalKind | null;
    /** How many moves were refused so far: the same refusal twice is said twice (the panel's live region). */
    refused: number;
    /** storedHands of the frames fed so far. */
    hands: MatchHands;
    /** Past the last step: its hold ended (or was skipped). */
    done: boolean;
    /** At a beat: ms of its hold left as of this render (paused time doesn't count); else null. */
    hold: number | null;
    /** Ends the current beat's hold now; does nothing at a move, or while the table moves between steps. */
    skip(): void;
    /** The table and the hold stop (the menu or "Zašto?" is open) and go on from where they were. */
    setPaused(paused: boolean): void;
    /** The cards of the tricks completed so far, in play order (deckOf): 4 a trick, 32 when the last ends. */
    deck: CardId[];
    /** The hand's trump (trumpOf the latest view); null while bidding. */
    trump: Boja | null;
    /** Bids so far, oldest first (for the bid bubbles). */
    bids: PublicGameView['bids'];
    /** R3, until Task 9 (the old LessonPanel's Nastavi): skip's alias. */
    next: () => void;
}

/** R3, until Task 9: without a holdFor, a beat waits for skip (the old page's Nastavi), as before beats held. */
const WAIT = () => Infinity;
const NO_BIDS: PublicGameView['bids'] = [];

/** Recorded zvanja.playOpensAt → its rebased value, each mapped once (the declaration moment's key stays the same). */
type Opens = ReadonlyMap<number, number>;

/**
 * A recorded frame as the board takes it now, its clocks neutralised (open beta §7.2, Ruling 53): no serverNow (the
 * skew is 0), no turn or challenge-window deadline (nothing counts down; the lesson states the real 10-s rule), and the
 * hand's zvanja.playOpensAt moved to now plus the pause it had when first seen, reused for every later frame that
 * carries it. The recording itself is left as it was.
 */
export function rebased(frame: GuideFrame, now: number, opens: Opens): { frame: Frame; opens: Opens } {
    const view = frame.channel === 'private' ? frame.body.publicPart : frame.body;
    const { serverNow, ...rest } = view;
    let zvanja = view.zvanja;
    let next = opens;
    const recorded = zvanja?.playOpensAt;
    if (zvanja && typeof recorded === 'number') {
        let at = opens.get(recorded);
        if (at === undefined) {
            at = now + (typeof serverNow === 'number' ? recorded - serverNow : PAUSE_MS);
            next = new Map(opens).set(recorded, at);
        }
        zvanja = { ...zvanja, playOpensAt: at };
    }
    const publicView: PublicGameView = { ...rest, turnExpiresAt: null, challengeWindowExpiresAt: null, zvanja };
    return {
        frame: frame.channel === 'private'
            ? { kind: 'private', view: { ...frame.body, publicPart: publicView }, source: 'live' }
            : { kind: 'public', view: publicView },
        opens: next,
    };
}

/**
 * A beat's hold: the ms it ran before `since`, and when it last started running (null: paused). How long it lasts is
 * holdFor(step), asked when needed, so the page's function may change between renders.
 */
interface Hold { spent: number; since: number | null }

interface Run {
    accepted: Accepted;
    /** The next frame to feed. */
    cursor: number;
    /** The step worked toward; steps.length when done. */
    index: number;
    opens: Opens;
    refusal: RefusalKind | null;
    refused: number;
    /** The learner just moved: its result comes at once, not on the table's pace. */
    moved: boolean;
    /** The table and the hold are stopped (setPaused). */
    paused: boolean;
    /**
     * How often the table was unpaused. The feeder sets its timer again on each, even when a pause in the same batch
     * used its timer up and nothing else changed.
     */
    resumed: number;
    /** Only while the learner is at a beat (steps[index] reached, with no move). */
    hold: Hold | null;
}

/**
 * At a beat the learner has just reached, its hold starts (now, or when the table is unpaused); anywhere else there is
 * none. Called after every change of the cursor or the step.
 */
function arrive(guide: Guide, run: Run, now: number): Run {
    const step = guide.steps[run.index] as GuideStep | undefined;
    const beat = step !== undefined && run.cursor > step.frame && step.move === null;
    if (!beat) return run.hold === null ? run : { ...run, hold: null };
    return run.hold !== null ? run : { ...run, hold: { spent: 0, since: run.paused ? null : now } };
}

/** On to the next step (the learner's move went, or a beat's hold ended): the refusal goes with the step it was said at. */
function onward(guide: Guide, run: Run, now: number): Run {
    return arrive(guide, { ...run, index: run.index + 1, refusal: null, hold: null }, now);
}

/** Paused, the hold keeps the ms it has run; unpaused, it runs on from there. */
function pause(run: Run, on: boolean, now: number): Run {
    if (run.paused === on) return run;
    const { hold } = run;
    const resumed = on ? run.resumed : run.resumed + 1;
    if (hold === null) return { ...run, paused: on, resumed };
    return {
        ...run,
        paused: on,
        resumed,
        hold: on
            ? { spent: hold.spent + (hold.since === null ? 0 : now - hold.since), since: null }
            : { spent: hold.spent, since: now },
    };
}

/**
 * Feeds frames from the cursor until one private frame has been accepted (normally a public+private pair). A refusal
 * said while the table moved ends when the next step is reached, so it never carries into its lesson.
 */
function feed(guide: Guide, run: Run, now: number): Run {
    let { accepted, cursor, opens } = run;
    while (cursor < guide.frames.length) {
        const frame = guide.frames[cursor];
        cursor += 1;
        const out = rebased(frame, now, opens);
        opens = out.opens;
        accepted = acceptFrame(accepted, out.frame, now);
        if (frame.channel === 'private') break;
    }
    const reached = run.index < guide.steps.length && cursor > guide.steps[run.index].frame;
    return arrive(guide, { ...run, accepted, cursor, opens, moved: false, refusal: reached ? null : run.refusal }, now);
}

function start(guide: Guide): Run {
    // the deal (frames 0 and 1), accepted at once
    const run: Run = {
        accepted: NOTHING_ACCEPTED, cursor: 0, index: 0, opens: new Map(), refusal: null, refused: 0, moved: false,
        paused: false, resumed: 0, hold: null,
    };
    return feed(guide, run, Date.now());
}

/**
 * Škola bele's hand 1 on rails (open beta §7.2, redesign §5.5): B8's recording replayed through the board's acceptance
 * rule. The other seats' moves come one pair every PACE_MS until the frame a step waits on. At a move the learner makes
 * it (the coach allows only it; the result comes at once), however long that takes. A story beat holds for
 * holdFor(step) and then moves on by itself; skip ends it at once. Paused, neither the hold nor the table moves, and the
 * hold goes on with what it had left. No card is fed before play opens.
 */
export function useGuideReplay(guide: Guide, holdFor: (step: GuideStep) => number = WAIT): GuideReplay {
    const [run, setRun] = useState(() => start(guide));
    const { steps } = guide;
    const { index, cursor, hold } = run;
    const done = index === steps.length;
    const ready = !done && cursor > steps[index].frame;
    // the lesson that shows: the step reached, or while the table moves on, the one before it
    const shown = ready ? index : index - 1;
    const step = shown >= 0 ? steps[shown] : null;
    const state = run.accepted.state!;
    // a hold only exists at a beat, so holdFor is asked for beats only
    const holdLength = hold === null ? null : holdFor(steps[index]);

    // the feeder: the next pair after the pace (at once after the learner's move), never a card before play opens, and
    // nothing while paused. The pace starts again on every unpause (run.resumed), even when a pause, this timer and an
    // unpause share one batch and leave nothing else changed
    useEffect(() => {
        if (done || ready || run.paused || cursor >= guide.frames.length) return;
        const view = run.accepted.state?.publicView;
        const opensAt = view?.gameState === 'PLAYING' ? view.zvanja?.playOpensAt ?? null : null;
        const delay = Math.max(run.moved ? 0 : PACE_MS, opensAt === null ? 0 : opensAt - Date.now());
        const timer = window.setTimeout(() => {
            const now = Date.now();
            // a pause batched before this timer (its cleanup not run yet) still feeds nothing
            setRun((r) => (r.cursor === cursor && !r.paused ? feed(guide, r, now) : r));
        }, delay);
        return () => window.clearTimeout(timer);
    }, [guide, done, ready, cursor, run.moved, run.accepted, run.paused, run.resumed]);

    // the beat's hold: it ends at its start plus what it had left, so a late render doesn't stretch it
    useEffect(() => {
        if (hold === null || hold.since === null || holdLength === null) return;
        const ends = hold.since + holdLength - hold.spent;
        // an endless hold (no holdFor yet) waits for skip
        if (!Number.isFinite(ends)) return;
        const timer = window.setTimeout(() => {
            const now = Date.now();
            setRun((r) => (r.hold === hold ? onward(guide, r, now) : r));
        }, Math.max(0, ends - Date.now()));
        return () => window.clearTimeout(timer);
    }, [guide, hold, holdLength]);

    const move = ready ? steps[index].move : null;
    const allowed = (m: CoachMove) => move !== null && matches(move, m);
    // the learner's move went: on toward the next step, and its result is fed on the next macrotask (as a server's answer)
    const go = (m: CoachMove) => {
        if (!allowed(m)) return false;
        const now = Date.now();
        setRun((r) => (r.index === index ? onward(guide, { ...r, moved: true }, now) : r));
        return true;
    };

    const coach: Coach = {
        allowed,
        marked: move?.kind === 'play' ? [cardId(move.card)] : undefined,
        onRefused: (m) => {
            const refusal = refusalOf(steps, index, ready, m);
            // counted every time: the same refusal again is said again
            if (refusal !== null) setRun((r) => ({ ...r, refusal, refused: r.refused + 1 }));
        },
    };
    const actions: GameActions = {
        play: (card, declareBela = false) => go({ kind: 'play', card, bela: declareBela }),
        bidTrump: (trump) => go({ kind: 'bid', trump }),
        passBid: () => go({ kind: 'pass' }),
        challenge: () => go({ kind: 'challenge' }),
    };
    // the beat the learner sees when tapping: a skip never reaches past it, nor past a move, and a tap from a render
    // between steps never ends the next beat (a feed in the same batch may reach it before this update)
    const skip = () => {
        if (hold === null) return;
        const now = Date.now();
        setRun((r) => (r.hold !== null && r.index === index ? onward(guide, r, now) : r));
    };
    const setPaused = (on: boolean) => {
        const now = Date.now();
        setRun((r) => pause(r, on, now));
    };

    // the private frames fed so far, as recorded: the stored hands, the deck, the trump and the bids read them
    const views = useMemo(
        () => guide.frames.slice(0, cursor).flatMap((frame) => (frame.channel === 'private' ? [frame.body.publicPart] : [])),
        [guide, cursor],
    );
    const latest = views.at(-1);
    const hands = useMemo<MatchHands>(() => {
        const stored = storedHands(views);
        const last = views.at(-1);
        const ended = last?.gameState === 'HAND_COMPLETE' ? endedHand(stored, { a: last.teamAScore, b: last.teamBScore }) : null;
        return { hands: stored, ended, loading: false, error: null, refresh: () => {} };
    }, [views]);
    const deck = useMemo(() => deckOf(views), [views]);

    let left: number | null = null;
    if (hold !== null && holdLength !== null) {
        // as of this render: paused time doesn't count
        left = Math.max(0, holdLength - hold.spent - (hold.since === null ? 0 : Date.now() - hold.since));
    }

    return {
        state, coach, actions, step, ready, refusal: run.refusal, refused: run.refused, hands, done,
        hold: left,
        skip,
        setPaused,
        deck,
        trump: latest ? trumpOf(latest) : null,
        bids: latest?.bids ?? NO_BIDS,
        next: skip,
    };
}
