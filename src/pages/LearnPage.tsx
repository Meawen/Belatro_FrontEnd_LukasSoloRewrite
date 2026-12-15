import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useIsPresent } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import hand1 from '../guide/hand1.recording.json';
import { BEAT_SEATS, holdMs, speakerOf, stepsOf, type BeatLesson, type GuideStep, type LessonKey, type MoveLesson, type RefusalKind } from '../guide/script';
import { useGuideReplay, type GuideReplay } from '../guide/useGuideReplay';
import { Board } from '../components/board/Board';
import type { Coach, CoachBubble } from '../components/board/coach';
import type { CardId } from '../components/board/model/rules';
import { BOJE, SUIT_LABEL } from '../components/game/gameView';
import { Finish, LOW_NARROW, SHORT_LANDSCAPE, SHORT_NARROW, type FinishProps } from '../components/guide/Finish';
import type { GuideExitProps } from '../components/guide/GuideExit';
import { StartCard, type StartCardProps } from '../components/guide/StartCard';
import { WhySheet } from '../components/guide/WhySheet';
import { useMediaQuery } from '../components/layout/useMediaQuery';
import { cx } from '../components/ui/cx';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../routing/usePageTitle';
import { preloadCardArt } from '../services/cardArt';
import { useT } from '../i18n/t';
import type { Boja } from '../types/game';
import { reportGuideEvent } from '../services/guideEvents';

// B8's recording of a real server game, in this lazy chunk (no request): read once, when the chunk loads
const HAND1 = stepsOf(hand1);

type Phase = 'start' | 'hand' | 'finish';
type T = ReturnType<typeof useT>;

/** The speakers by the recording's player ids (redesign §5.6): my seat is Stipe's while he deals (§5.3). */
const NAMES: Readonly<Record<string, string>> = { mara: 'Mara', ivo: 'Ivo', ana: 'Ana', ti: 'Stipe' };
const nameOf = (seat: string) => NAMES[seat] ?? seat;
/**
 * The plates (Task 10c, S5): the cast by name for the whole hand, not the recording's ids ("mara"); during the opener
 * (§5.3) Stipe's on mine too, as he deals and then hands me the cards (my plate then says Ti, the board's own). Each one
 * object, so the board sees no change while it holds.
 */
const CAST: Readonly<Record<string, string>> = { mara: NAMES.mara, ivo: NAMES.ivo, ana: NAMES.ana };
const STIPE: Readonly<Record<string, string>> = { ...CAST, [HAND1.me]: NAMES.ti };
/**
 * The start card's table (Task 10b, S8): the cast where the board seats them in the recording, Mara on my team, and in
 * my seat Stipe, who deals (§5.3; 11.7a, editor 17).
 */
const TABLE: StartCardProps['cast'] = {
    partner: { name: NAMES.mara, team: 'A' },
    left: { name: NAMES.ana, team: 'B' },
    right: { name: NAMES.ivo, team: 'B' },
    me: { name: NAMES.ti, team: 'A' },
};

/** A beat's lines (t.guide.beat), in BEAT_SEATS' order; none for a move. */
const beatLines = (t: T, lesson: LessonKey): readonly string[] => (t.guide.beat as Partial<Record<LessonKey, string[]>>)[lesson] ?? [];

/**
 * What a seat says for a refusal (§5.4): a card the rules don't allow, an allowed card or suit that isn't the smart
 * pick (at mus that is the bid of another suit), the Kralj without bela, a challenge too early, after the foul or at
 * padanje. None for a pass: the dealer's Dalje is disabled by the real rule.
 */
function refusalLine(t: T, lesson: LessonKey, refusal: RefusalKind): string | null {
    const { say } = t.guide;
    switch (refusal) {
        case 'illegal': return say.illegal[lesson as MoveLesson] ?? null;
        case 'otherCard': return say.other[lesson as MoveLesson] ?? null;
        case 'bid': return say.other.mus ?? null;
        case 'bela': return say.bela;
        case 'challengeEarly':
        case 'challengeFoul':
        case 'challengeNow': return say[refusal];
        case 'pass': return null;
    }
}

/** The board's region (Board's root), which takes focus from code only. */
const boardIn = (root: HTMLElement | null) => root?.querySelector<HTMLElement>('section.board') ?? null;

/** A line the live region says: a bubble ("Mara: …"), the goal, or a refusal; `id` marks it for the e2e harness. */
interface Said { key: string; text: string; id?: 'guide-beat' | 'guide-refusal'; lesson?: LessonKey }

/**
 * The goal line at a move (§5.7), as coach.ts documents its markup: what to do, the smart pick's hint (not for mus),
 * and "Zašto?". `guide-goal` with its lesson while it shows (not while it leaves), as the e2e harness waits for it.
 */
function GoalLine({ lesson, onWhy }: { lesson: MoveLesson; onWhy: () => void }) {
    const t = useT();
    const present = useIsPresent();
    const { goal, sub } = t.guide.goal[lesson];
    return (
        <div data-testid={present ? 'guide-goal' : undefined} data-lesson={lesson} className="board-goal">
            <p className="board-goal__title">{goal}</p>
            <p className="board-goal__more">
                {sub && <span className="board-goal__sub">{sub}</span>}
                <button type="button" className="board-goal__why" onClick={onWhy}>{t.guide.why.label}</button>
            </p>
        </div>
    );
}

/** What the seats say at this moment (§5.5, §5.6), each kind oldest first. */
interface Talk {
    /** Every seat's bid, while the bidding lasts. */
    bids: CoachBubble[];
    /** A beat's lines, each after the ones before it have held, from when the beat is reached until the next step. */
    beat: CoachBubble[];
    /** The refusal: a new bubble each time (its key counts them). */
    refusal: CoachBubble | null;
}

function talkOf(t: T, r: GuideReplay): Talk {
    const { step } = r;
    const bids = r.state.publicView.gameState !== 'BIDDING' ? [] : r.bids.map((bid, i): CoachBubble => ({
        key: `bid:${i}`, seat: bid.playerId, name: nameOf(bid.playerId),
        line: bid.action === 'PASS' || !bid.selectedTrump ? t.guide.bid.pass : t.guide.bid.call(SUIT_LABEL[bid.selectedTrump]),
    }));
    const beat: CoachBubble[] = [];
    if (step && step.move === null) {
        let delay = 0;
        beatLines(t, step.lesson).forEach((line, i) => {
            const seat = BEAT_SEATS[step.lesson as BeatLesson][i];
            beat.push({ key: `beat:${step.index}:${i}`, seat, name: nameOf(seat), line, delay });
            delay += holdMs(line);
        });
    }
    let refusal: CoachBubble | null = null;
    if (r.refusal) {
        const lesson = step?.lesson ?? HAND1.steps[0].lesson;
        const line = refusalLine(t, lesson, r.refusal);
        const seat = speakerOf(lesson, r.refusal);
        if (line) refusal = { key: `refusal:${r.refused}`, seat, name: nameOf(seat), line };
    }
    return { bids, beat, refusal };
}

/** A bubble as the live region says it: "Mara: …". */
const spoken = (bubble: CoachBubble) => `${bubble.name}: ${bubble.line}`;

/**
 * Hand 1 on rails (redesign §5.3–§5.8): the replay on the real board, with the lesson in the board's lesson layer. At a
 * move the allowed set lifts (cards, the four suits, or Challenge), the goal line says what to do, and a refused press
 * slides back while a seat says why; a story beat's bubbles hold and move on by themselves (a tap on the felt skips the
 * hold). The deck fills trick by trick, Exit beside it and in the game menu; the menu and "Zašto?" pause the table.
 * Everything the bubbles and the goal say, the page's live region says (Ruling 69), through `said`.
 */
function GuideHand({ member, exit, said, onDone }: {
    member: boolean;
    exit: GuideExitProps;
    /** The page's live region. */
    said: HTMLElement | null;
    onDone: (deck: CardId[], trump: Boja | null, score: FinishProps['score']) => void;
}) {
    const t = useT();
    // a beat holds for its lines, one after another (§5.5)
    const r = useGuideReplay(HAND1, (step: GuideStep) => beatLines(t, step.lesson).reduce((sum, line) => sum + holdMs(line), 0));
    const { done, step, ready, deck, trump } = r;
    // the hand's score as the recording ends it, my team's first (Task 10b, C3): the latest view's, hand 1 starting at 0–0
    const view = r.state.publicView;
    const mine = view.teamA.some((seat) => seat.id === HAND1.me);
    const us = mine ? view.teamAScore : view.teamBScore;
    const them = mine ? view.teamBScore : view.teamAScore;
    useEffect(() => {
        if (done) onDone(deck, trump, { us, them });
    }, [done, onDone, deck, trump, us, them]);

    // the table pauses while the game menu (the board says so) or "Zašto?" is open
    const holds = useRef({ menu: false, why: false });
    const holdOn = (which: 'menu' | 'why', on: boolean) => {
        holds.current[which] = on;
        r.setPaused(holds.current.menu || holds.current.why);
    };
    const [why, setWhy] = useState<MoveLesson | null>(null);
    const openWhy = (lesson: MoveLesson) => {
        setWhy(lesson);
        holdOn('why', true);
    };
    const closeWhy = () => {
        setWhy(null);
        holdOn('why', false);
    };

    // the learner's move: the step reached, when it has one
    const at = ready && step?.move ? step : null;
    const move = at?.move ?? null;
    const moveLesson = at ? (at.lesson as MoveLesson) : null;
    const talk = talkOf(t, r);
    // newest last: the board shows each seat's newest
    const bubbles = [...talk.bids, ...talk.beat, ...(talk.refusal ? [talk.refusal] : [])];
    const coach: Coach = {
        ...r.coach,
        lifted: move?.kind === 'play' ? at?.legal ?? [] : undefined,
        liftedBids: move?.kind === 'bid' ? BOJE : undefined,
        liftChallenge: move?.kind === 'challenge' || undefined,
        slideBack: move !== null || undefined,
        goal: moveLesson && <GoalLine lesson={moveLesson} onWhy={() => openWhy(moveLesson)} />,
        // the cast's plates all hand; Stipe's on mine from the hand's first render until his line has held (§5.3)
        names: step === null || (step.lesson === HAND1.steps[0].lesson && ready) ? STIPE : CAST,
        bubbles,
        deck: { cards: deck, trump },
        exit: { label: t.guide.exit.label, line: exit.line, short: member ? t.guide.exit.to.home : t.guide.exit.to.start, onExit: exit.onExit },
        onFelt: r.skip,
        onPause: (paused) => holdOn('menu', paused),
        leave: { label: t.guide.exit.label, note: member ? t.guide.exit.menuHome : t.guide.exit.menuStart, onLeave: exit.onExit },
    };

    // what the live region says now (each line a node of its own, so a new one is said): the deal, the bids, a beat's
    // lines at once as it is reached, the goal once the learner is at a move, and the refusal
    const lines: Said[] = [];
    if (step === null) lines.push({ key: 'dealing', text: t.guide.dealing });
    for (const bubble of talk.bids) lines.push({ key: bubble.key, text: spoken(bubble) });
    for (const bubble of talk.beat) lines.push({ key: bubble.key, text: spoken(bubble), id: 'guide-beat', lesson: step?.lesson });
    if (at && moveLesson) {
        const { goal, sub } = t.guide.goal[moveLesson];
        lines.push({ key: `goal:${at.index}`, text: sub ? `${goal} ${sub}` : goal });
    }
    if (talk.refusal) lines.push({ key: talk.refusal.key, text: spoken(talk.refusal), id: 'guide-refusal' });

    // focus: on the board region as the hand starts (Enter or Space there skips a hold); at each move, if it is on the
    // board (or nowhere), on the first lifted card, ringed suit or Challenge (§6)
    const root = useRef<HTMLDivElement>(null);
    useEffect(() => {
        boardIn(root.current)?.focus();
    }, []);
    // and back on the board region whenever it falls to <body> during the hand (final review M1, §6, US-22): my bid panel
    // or the card I played goes with focus on it, and a key on <body> skips nothing. Read as the board's nodes come and
    // go; the lesson's page only, so a real game's board keeps its own focus as it was (G6)
    useEffect(() => {
        const board = boardIn(root.current);
        if (!board || typeof MutationObserver === 'undefined') return;
        const observer = new MutationObserver(() => {
            if (document.activeElement === null || document.activeElement === document.body) board.focus();
        });
        observer.observe(board, { childList: true, subtree: true });
        return () => observer.disconnect();
    }, []);
    const moveIndex = at?.index ?? null;
    useEffect(() => {
        if (moveIndex === null) return;
        const board = boardIn(root.current);
        const active = document.activeElement;
        // the hand result is a sheet over the board (a portal): focus there is on the board too
        const onBoard = !active || active === document.body || board?.contains(active) || active.closest('[data-testid="hand-result"]') !== null;
        if (!onBoard) return;
        const first = board?.querySelector<HTMLElement>('[data-testid="hand-card"][data-lifted]:enabled, .board-bid__suit[data-marked]:enabled')
            ?? document.querySelector<HTMLElement>('[data-testid="hand-result"] button[data-marked]:enabled');
        first?.focus();
    }, [moveIndex]);

    return (
        <div ref={root} className="contents">
            {/* one h1 per page (spec §3.9) */}
            <h1 className="sr-only">{t.titles.learn}</h1>
            <Board state={r.state} me={HAND1.me} actions={r.actions} error={null} isConnected hands={r.hands} onLeave={exit.onExit} coach={coach} />
            <WhySheet lesson={why} open={why !== null} onClose={closeWhy} />
            {said && createPortal(
                lines.map((line) => <p key={line.key} data-testid={line.id} data-lesson={line.lesson}>{line.text}</p>),
                said,
            )}
        </div>
    );
}

/**
 * Škola bele (/learn, open beta §7, redesign §5): signed in or out, outside the shell, on the felt. The start card at
 * its table, hand 1 replayed from B8's recording on the real board, then the finish with the full deck, the score the
 * recording ends on, Stipe back with the coffee, and hand 2 (Task 10b). Until the learner starts hand 2, the page sends
 * the server only its two counts (spec §9: `started` at "Sjedni za stol", `hand1` when the finish shows; no token, every
 * answer ignored). Exit goes Home for a member, to the start page for a guest or a visitor. One polite live region, for
 * the whole page, says the lesson (Ruling 69).
 */
export function LearnPage() {
    const t = useT();
    const navigate = useNavigate();
    const { isAuthenticated, isGuest } = useAuth();
    const member = isAuthenticated && !isGuest;
    const [phase, setPhase] = useState<Phase>('start');
    // hand 1's deck, trump and score, for the finish
    const [kept, setKept] = useState<Pick<FinishProps, 'deck' | 'trump' | 'score'>>({ deck: [], trump: null, score: { us: 0, them: 0 } });
    const [said, setSaid] = useState<HTMLElement | null>(null);
    // a short landscape window (Task 10b, M1): the finish's two columns and the tighter start card take its whole height;
    // a phone too short for the finish's roomier one column keeps 8 px of felt above and under it (fix round 1, I1), and
    // one under 640 tall none (11.7a, editor 10)
    const short = useMediaQuery(SHORT_LANDSCAPE);
    const shortNarrow = useMediaQuery(SHORT_NARROW);
    const lowNarrow = useMediaQuery(LOW_NARROW);
    let felt = 'p-4';
    if (short) felt = 'px-2 py-0';
    else if (phase === 'finish' && lowNarrow) felt = 'px-4 py-0';
    else if (phase === 'finish' && shortNarrow) felt = 'px-4 py-2';
    // spec §9 (S15): this run's counts. A run starts at "Sjedni za stol" and ends at the next one, so each count goes once
    const run = useRef<{ hand1: boolean } | null>(null);
    usePageTitle(t.titles.learn);

    // spec §3.6: the card art decoded once, while the start card shows (from the CDN, no request to the server)
    useEffect(() => {
        void preloadCardArt();
    }, []);

    const exit = { line: member ? t.guide.exit.home : t.guide.exit.start, onExit: () => navigate(member ? '/dashboard' : '/') };

    const deal = () => {
        run.current = { hand1: false };
        void reportGuideEvent('started');
        setPhase('hand');
    };
    const handDone = (deck: CardId[], trump: Boja | null, score: FinishProps['score']) => {
        if (run.current && !run.current.hand1) {
            run.current.hand1 = true;
            void reportGuideEvent('hand1');
        }
        setKept({ deck, trump, score });
        setPhase('finish');
    };

    return (
        <>
            {phase === 'hand' ? (
                <GuideHand member={member} exit={exit} said={said} onDone={handDone} />
            ) : (
                <div className={cx('felt flex min-h-dvh items-center justify-center text-text', felt)}>
                    {phase === 'start'
                        ? <StartCard onStart={deal} exit={exit} cast={TABLE} compact={short} />
                        : <Finish {...kept} speaker={NAMES.ti} signedOut={!isAuthenticated} onAgain={() => setPhase('start')} exit={exit} />}
                </div>
            )}
            <div ref={setSaid} data-testid="guide-said" aria-live="polite" className="sr-only" />
            {/* Stipe's line as the finish shows (C8): one node for as long as it stays, so it is said once */}
            {phase === 'finish' && said && createPortal(<p>{`${NAMES.ti}: ${t.guide.finish.coffee}`}</p>, said)}
        </>
    );
}
