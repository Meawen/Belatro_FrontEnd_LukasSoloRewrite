import { useEffect, useMemo, useState } from 'react';
import { MotionGlobalConfig } from 'motion/react';
import { Board } from '../components/board/Board';
import { NOTHING_ACCEPTED, acceptFrame, type Accepted } from '../components/board/model/accept';
import { endedHand } from '../components/board/model/hands';
import { Button } from '../components/ui/Button';
import { Segmented } from '../components/ui/Segmented';
import { Select } from '../components/ui/Select';
import { Switch } from '../components/ui/Switch';
import { MotionProvider } from '../motion/MotionProvider';
import { useTableEffects, writeTableEffects, type TableEffects } from '../settings/tableEffects';
import { LAYOUTS, SEATS, devHands, devStream, devTable, frameOf, parseDevOptions, recordedStream, resolveAt, seatId, type DevLayout, type DevOptions } from './devTable';
import { RECORDINGS } from './recordings';
import { cardId, type CardId } from '../components/board/model/rules';
import { seatsFromMe } from '../components/game/gameView';
import type { BoardState } from '../components/board/model/accept';
import type { Coach } from '../components/board/coach';
import { useT } from '../i18n/t';
import type { Catalog } from '../i18n/catalog/types';
import type { Boja } from '../types/game';
import type { FanOut } from '../test/fixtures/views/table';
import type { GameActions } from '../hooks/useGameViews';
import type { MatchHands } from '../hooks/useMatchHands';
import type { RematchState } from '../hooks/useRematch';
import type { EndReason, PublicGameView } from '../types/game';

const STEP_MS = 400;
const BAR = 56;
const SPEEDS = [0.5, 1, 2, 4];

/** Moves go nowhere: the table is a script. Each "goes out", so a played card lifts and waits. */
const ACTIONS: GameActions = { bidTrump: () => true, passBid: () => true, play: () => true, challenge: () => true };
const REMATCH: RematchState = { votes: 1, voted: false, cancelledBy: null, expired: false, refused: null, playAgain: () => {}, leave: () => {} };

/** endReason=: the game shown ends there, CANCELLED with that reason, in both its views (capacity spec §8's cut sheet). */
function endedAs(state: BoardState, endReason: EndReason): BoardState {
    const end = (view: PublicGameView): PublicGameView => ({ ...view, gameState: 'CANCELLED', endReason, currentPlayerId: null, turnExpiresAt: null });
    const priv = state.privateView;
    return { ...state, publicView: end(state.publicView), privateView: priv && { ...priv, publicPart: end(priv.publicPart), yourTurn: false } };
}

/**
 * coach=demo: a stand-in for Škola bele's coach (open beta §7.2, §7.3), for the hit check and a look at the marks. It
 * allows every move, marks every other card of my private hand, and shows one line and one button in the panel.
 * coach=long: the same with a lesson taller than the room above the bid panel, its button last (as a lesson's "do"
 * line comes last), so the hit check scrolls to it.
 */
function demoCoach(state: BoardState, long: boolean): Coach {
    return {
        allowed: () => true,
        marked: (state.privateView?.hand ?? []).filter((_, i) => i % 2 === 0).map(cardId),
        panel: (
            <>
                <p className="t-callout">Coach preview: a lesson sits here, under the HUD.</p>
                {long && (
                    <>
                        <p className="t-callout mt-2">A long lesson keeps going: what the table shows, why it matters, and what a good player looks at before choosing.</p>
                        <p className="t-callout mt-2">It never runs under the bid panel: the panel stops above it and scrolls, so every line can still be read.</p>
                        <p className="t-callout mt-2">The last line says what to do, so it is the one that must stay within reach.</p>
                    </>
                )}
                <Button size="sm" variant="secondary" className="mt-2">Coach preview</Button>
            </>
        ),
    };
}

const SUITS: Boja[] = ['HERC', 'KARA', 'PIK', 'TREF'];
/** Three tricks' worth for the deck: a fixed 12, whatever the table has played. */
const DECK: CardId[] = [
    'TREF-AS', 'TREF-SEDMICA', 'TREF-OSMICA', 'TREF-KRALJ',
    'KARA-AS', 'KARA-DESETKA', 'HERC-SEDMICA', 'KARA-SEDMICA',
    'PIK-AS', 'PIK-KRALJ', 'PIK-OSMICA', 'PIK-DEVETKA',
];

/**
 * coach=lesson: a stand-in for Škola bele's hand 1 lesson layer (redesign §5.4–§5.8), for fit-check and a look, built
 * from the lesson's fields only (no panel). Every other card of my hand lifts and the rest dim (a press on a dimmed one is
 * refused and slides back); the four suits carry the ring in my bid panel; the goal is §5.4 row 4's (the lead lesson's,
 * the longest sub-line), built as coach.ts says the page builds it; my partner and my left-hand seat each say one line of
 * hand 1's (the lead lesson's "Allowed, but" and the follow-suit refusal); the deck holds 12 cards; Exit sits beside it.
 * The copy is the page's language's, from the guide's catalog keys hand 1 uses (Task 10d: fit-check's en runs measure
 * the English goal, often longer).
 */
function lessonCoach(state: BoardState, me: string, t: Catalog): Coach {
    const lifted = (state.privateView?.hand ?? []).filter((_, i) => i % 2 === 0).map(cardId);
    const [, , partner, left] = seatsFromMe(state.publicView.seatingOrder ?? [], me).map((seat) => seat.id);
    const { goal, say, why, exit } = t.guide;
    return {
        allowed: (move) => move.kind !== 'play' || lifted.includes(cardId(move.card)),
        lifted,
        slideBack: true,
        liftedBids: SUITS,
        goal: (
            <div className="board-goal">
                <p className="board-goal__title">{goal.lead.goal}</p>
                <p className="board-goal__more">
                    <span className="board-goal__sub">{goal.lead.sub}</span>
                    <button type="button" className="board-goal__why">{why.label}</button>
                </p>
            </div>
        ),
        bubbles: [
            // both catalogs have these lines (the guide's lesson tables are partial by move, so typed optional)
            { key: 'lesson-partner', seat: partner, name: partner, line: say.other.lead ?? '' },
            { key: 'lesson-left', seat: left, name: left, line: say.illegal.followSuit ?? '' },
        ],
        deck: { cards: DECK, trump: 'HERC' },
        exit: { label: exit.label, line: exit.home, short: exit.to.home, onExit: () => {} },
    };
}

/**
 * The accepted state after a snapshot of fan-out `index` (the jump), and where the stream goes on from. The table's
 * clock puts fan-out `anchor` (default: the jump's) at `now`.
 */
function jumpTo(options: DevOptions, index: number, now: number, anchor = index) {
    const table = devTable(options, now, anchor);
    const stream = devStream(table, seatId(options), options.chaos);
    const accepted = acceptFrame(NOTHING_ACCEPTED, frameOf({ channel: 'snapshot', body: table[index].private[seatId(options)] }), now);
    const cursor = stream.findIndex((step) => step.fanOut > index);
    return { table, stream, accepted, cursor: cursor < 0 ? stream.length : cursor, fanOut: index };
}

function fromStart(options: DevOptions, now: number) {
    // a recording replays as recorded: it has no table (so no stored hands and no jumps)
    const recording = options.fixture ? RECORDINGS[options.fixture] : undefined;
    if (recording) return { table: [] as FanOut[], stream: recordedStream(recording, options.chaos), accepted: NOTHING_ACCEPTED as Accepted, cursor: 0, fanOut: 0 };
    const table = devTable(options, now, 0);
    return { table, stream: devStream(table, seatId(options), options.chaos), accepted: NOTHING_ACCEPTED as Accepted, cursor: 0, fanOut: 0 };
}

function useWindowSize() {
    const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
    useEffect(() => {
        const update = () => setSize({ width: window.innerWidth, height: window.innerHeight });
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, []);
    return size;
}

/**
 * The dev board playground (spec §4.17, D-27): Phase 3's fixture sequences replayed through the real
 * board, frame by frame through the real acceptance rule. Built only in dev or with VITE_DEV_BOARD=1.
 */
export default function DevBoardPage() {
    const [options, setOptions] = useState<DevOptions>(() => {
        const parsed = parseDevOptions(window.location.search);
        MotionGlobalConfig.skipAnimations = parsed.skip;
        if (parsed.effects) writeTableEffects(parsed.effects);
        return parsed;
    });
    const [run, setRun] = useState(() => {
        const now = Date.now();
        const table = devTable(options, now, 0);
        const at = resolveAt(table, options.at);
        if (!options.at || options.fixture) return fromStart(options, now);
        // live: the fan-out before `at` first; `at` itself is stepped in once the board has drawn that (below)
        return options.live ? jumpTo(options, Math.max(0, at - 1), now - options.t, at) : jumpTo(options, at, now);
    });
    const [playing, setPlaying] = useState(options.play);
    const [jump, setJump] = useState(String(run.fanOut));
    const [effects, setEffects] = useTableEffects();
    const windowSize = useWindowSize();
    const t = useT();

    /** The next delivery, received `ago` ms before now (live=1 with t: the board's clock reads `at` as that long past). */
    const step = (ago = 0) => setRun((r) => {
        const next = r.stream[r.cursor];
        if (!next) return r;
        return { ...r, accepted: acceptFrame(r.accepted, frameOf(next.delivery), Date.now() - ago), cursor: r.cursor + 1, fanOut: next.fanOut };
    });

    useEffect(() => {
        // live=1: one step into `at` (its private frame, clean), after the board has drawn the fan-out before it
        if (options.live && options.at && !options.fixture) step(options.t);
        // once, on load
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (!playing) return;
        const timer = window.setInterval(() => step(), STEP_MS / options.speed);
        return () => window.clearInterval(timer);
    }, [playing, options.speed]);

    useEffect(() => {
        if (run.cursor >= run.stream.length) setPlaying(false);
    }, [run.cursor, run.stream.length]);

    const restart = (next: DevOptions) => {
        setOptions(next);
        setRun(fromStart(next, Date.now()));
    };
    const doJump = () => setRun(jumpTo(options, resolveAt(run.table, jump), Date.now()));

    const accepted = run.accepted.state;
    // one object per accepted state: the board steps on a new one
    const state = useMemo(() => (accepted && options.endReason ? endedAs(accepted, options.endReason) : accepted), [accepted, options.endReason]);
    const hands = useMemo<MatchHands>(() => {
        const stored = devHands(run.table, run.fanOut);
        const view = state?.publicView;
        const ended = view && (view.gameState === 'HAND_COMPLETE' || view.gameState === 'COMPLETED')
            ? endedHand(stored, { a: view.teamAScore, b: view.teamBScore })
            : null;
        return { hands: stored, ended, loading: false, error: null, refresh: () => {} };
    }, [run.table, run.fanOut, state]);
    // refusal=: as a REFUSED frame leaves the rematch (useRematch): the votes cleared, Play again on again
    const rematch = useMemo<RematchState>(() => (options.refusal ? { ...REMATCH, votes: 0, refused: options.refusal } : REMATCH), [options.refusal]);

    const preset = options.layout === 'fit' ? null : options.layout.split('x').map(Number);
    const viewport = preset
        ? { width: preset[0], height: preset[1] }
        : options.controls ? { width: windowSize.width, height: Math.max(0, windowSize.height - BAR) } : undefined;
    const label = run.table[run.fanOut]?.label ?? '';
    const recording = options.fixture ? RECORDINGS[options.fixture] : undefined;
    const me = recording?.me ?? seatId(options);

    if (options.fixture && !recording) {
        return <p className="p-4 text-text-2">{`No recording named ${options.fixture} under src/test/fixtures/views/.`}</p>;
    }

    return (
        <div className="min-h-dvh bg-bg text-text">
            {options.controls && (
                <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 bg-surface t-footnote" style={{ minHeight: BAR }}>
                    <strong className="font-pix text-xl">Dev board</strong>
                    {!recording && <Select label="Seat" hideLabel value={options.seat} options={SEATS.map((seat) => ({ value: seat, label: seat }))} onChange={(seat) => restart({ ...options, seat })} />}
                    <Button size="sm" variant="secondary" onClick={() => setPlaying((p) => !p)}>{playing ? 'Pause' : 'Play'}</Button>
                    <Button size="sm" variant="secondary" onClick={() => step()}>Step</Button>
                    <Select label="Speed" hideLabel value={String(options.speed)} options={SPEEDS.map((speed) => ({ value: String(speed), label: `${speed}×` }))} onChange={(speed) => setOptions({ ...options, speed: Number(speed) })} />
                    <Switch label="Chaos" checked={options.chaos} onChange={(chaos) => restart({ ...options, chaos })} />
                    {!recording && (<>
                    <label className="inline-flex items-center gap-1">
                        <span>Jump to</span>
                        <input className="w-28 bg-surface-2 px-2 py-1 text-text" value={jump} onChange={(event) => setJump(event.target.value)} aria-label="Fan-out index or label" />
                    </label>
                    <Button size="sm" variant="secondary" onClick={doJump}>Jump</Button>
                    </>)}
                    <Select label="Layout" hideLabel value={options.layout} options={LAYOUTS.map((layout) => ({ value: layout, label: layout }))} onChange={(layout) => setOptions({ ...options, layout: layout as DevLayout })} />
                    <Segmented<TableEffects> label="Effects" value={effects} options={[{ value: 'full', label: 'Full' }, { value: 'calm', label: 'Calm' }, { value: 'off', label: 'Off' }]} onChange={setEffects} />
                    <Switch label="Reduced motion" checked={options.reduced} onChange={(reduced) => setOptions({ ...options, reduced })} />
                    <span className="text-text-2">{recording ? `${options.fixture} · ${run.cursor}/${run.stream.length}` : `${run.fanOut}/${run.table.length - 1} ${label} · ${run.cursor}/${run.stream.length}`}</span>
                </div>
            )}
            {state ? (
                <div className={preset ? 'overflow-auto' : undefined}>
                    <MotionProvider reducedMotion={options.reduced ? 'always' : 'user'}>
                        <Board
                            key={`${options.seat}:${options.chaos}`}
                            state={state}
                            me={me}
                            actions={ACTIONS}
                            error={null}
                            isConnected
                            hands={hands}
                            rematch={rematch}
                            onLeave={() => {}}
                            guest={options.guest}
                            onSignUp={options.guest ? () => {} : undefined}
                            viewport={viewport}
                            coach={options.coach === 'lesson' ? lessonCoach(state, me, t)
                                : options.coach ? demoCoach(state, options.coach === 'long') : undefined}
                        />
                    </MotionProvider>
                </div>
            ) : (
                <p className="p-4 text-text-2">Press Play or Step: no frame has arrived yet.</p>
            )}
        </div>
    );
}
