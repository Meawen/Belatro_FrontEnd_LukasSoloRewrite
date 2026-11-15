import { useEffect, useId, useMemo, useReducer, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { AnimatePresence, m, useIsPresent, type HTMLMotionProps } from 'motion/react';
import { fade, spring, stagger } from '../../motion/tokens';
import { cardPoints } from '../info/rulesData';
import { DeckGrid } from '../guide/DeckGrid';
import { DECK_RANKS, DECK_SUITS, SLOT, SUIT_FILL } from '../guide/deck';
import { cx } from '../ui/cx';
import { useArc } from './cardMotion';
import { coachRooms, type LessonAt } from './coachRooms';
import { EDGE, type CoachAt } from './coachSpot';
import { bubbleSpot } from './seatSpot';
import { trickCentre, type Layout, type Rect, type Targets } from './model/cardTargets';
import type { Coach, CoachBubble, CoachDeck } from './coach';
import type { BoardModel, SeatModel } from './model/boardModel';
import type { CardId } from './model/rules';
import type { Boja, Rank } from '../../types/game';
import { useT } from '../../i18n/t';

/** A bubble is gone 6 s after it shows (spec §5.6), at most 220 wide; a strip row is 40 tall (coachRooms' ROW). */
const LIFE_MS = 6000;
const BUBBLE_W = 220;
const ROW = 40;
/** A mini's flight (spring.ui settles in about its visual duration), then its points beside its slot (spec §5.8). */
const FLY_MS = spring.ui.visualDuration * 1000;
const POINTS_MS = 700;
/** The compact grid's height (4 × 12 + 3 × 2): a deck room lower than this shows the counter and Exit only. */
const GRID_H = 4 * SLOT.compact.h + 3 * SLOT.compact.gap;

export interface CoachLayerProps {
    coach: Coach;
    /** The board's model as the seats show it (the step before, while a challenge banner says who). */
    model: BoardModel;
    targets: Targets;
    layout: Layout;
    /** Where the board is, as for coachSpot (Board.tsx); `result` while the hand-result sheet is docked. */
    where: CoachAt;
    docked: boolean;
    /** The declaration moment is up: its own bubbles are at the seats, so the coach's go to the strip. */
    moment: boolean;
    /** The board lays out for a phone (LearnPage's onPhone): Exit's line is for screen readers only. */
    phone: boolean;
    reduced: boolean;
}

/**
 * Škola bele's lesson layer (redesign §5.6–§5.8, §7.3), at coachRooms' rooms, which move only when the window does,
 * my bid panel comes and goes, play opens, or the hand-result sheet docks:
 * - the goal line in the goal room (`coach-goal`), on the strip upright;
 * - the seat bubbles (`coach-bubble`, `data-seat`, `data-place`), one per seat, the newest; off a phone at their seat's
 *   bubble spot (bubbleSpot), else in the lesson strip, newest on top, as many as its rows hold. A seat the lesson takes
 *   (`covers`), and every seat while the declaration moment shows its own bubbles, speaks there too; where there is no
 *   strip, under the goal line in the goal room (Ruling 1);
 * - the deck in the deck room (`guide-deck`, `data-count`): each card added flies in from the trick's centre as a mini
 *   and shows its points for 700 ms (under reduced motion its slot fades in), with Exit beside it (`coach-exit`).
 * The region takes no taps; only the goal's controls and Exit do. The bubbles are for the eye: the page's live region
 * says each one.
 */
export function CoachLayer({ coach, model, targets, layout, where, docked, moment, phone, reduced }: CoachLayerProps) {
    const root = useRef<HTMLDivElement>(null);
    const sheet = useDockedSheet(docked, root, layout);
    const at: LessonAt = docked ? 'result' : where;
    // up to ~12 ms at the smallest windows: once per layout, moment and sheet
    const rooms = useMemo(() => coachRooms(layout, at, sheet), [layout, at, sheet]);
    const shown = useShownBubbles(coach.bubbles);
    const goal = coach.goal != null;

    const seatOf = (bubble: CoachBubble) => model.seats.find((seat) => seat.id === bubble.seat);
    const inStrip = (seat: SeatModel | undefined) => moment || layout.kind === 'portrait' || !seat || (rooms.covers !== null && seat.position === rooms.covers);
    const atSeats = shown.filter((bubble) => !inStrip(seatOf(bubble)));
    // the strip, or where there is none the goal room, under the goal line: newest on top
    const strip = rooms.strip ?? rooms.goal;
    const rows = rooms.strip ? Math.max(1, Math.round(rooms.strip.h / ROW)) : goal ? 1 : 2;
    const inTheStrip = shown.filter((bubble) => inStrip(seatOf(bubble))).reverse().slice(0, rows);

    return (
        <div ref={root} className="board-region board-coach board-lesson">
            <AnimatePresence>
                {goal && (
                    <Goal key="goal" room={rooms.goal} onStrip={rooms.strip !== null} reduced={reduced}>
                        {coach.goal}
                    </Goal>
                )}
            </AnimatePresence>
            <div aria-hidden="true">
                <AnimatePresence>
                    {atSeats.map((bubble) => {
                        const seat = seatOf(bubble)!;
                        return <SeatBubble key={bubble.key} bubble={bubble} seat={seat} spot={spotOf(seat, model, targets, layout)} reduced={reduced} />;
                    })}
                </AnimatePresence>
                <AnimatePresence>
                    {inTheStrip.length > 0 && (
                        <Strip key="strip" room={strip} fallback={rooms.strip === null} reduced={reduced}>
                            {(leaving) => inTheStrip.map((bubble) => (
                                <Bubble key={bubble.key} bubble={bubble} team={seatOf(bubble)?.team ?? null} place="strip" leaving={leaving} reduced={reduced} />
                            ))}
                        </Strip>
                    )}
                </AnimatePresence>
            </div>
            {(coach.deck || coach.exit) && (
                <div className="board-lesson__deck" style={{ left: rooms.deck.x, top: rooms.deck.y, width: rooms.deck.w, height: rooms.deck.h }}>
                    {coach.deck && <LessonDeck deck={coach.deck} room={rooms.deck} layout={layout} reduced={reduced} />}
                    {coach.exit && <Exit exit={coach.exit} phone={phone} width={rooms.deck.w} />}
                </div>
            )}
        </div>
    );
}

/** Appears and leaves by opacity: spring.quick, or under reduced motion a fade. */
const appear = (reduced: boolean): Pick<HTMLMotionProps<'div'>, 'initial' | 'animate' | 'exit' | 'transition'> => ({
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: reduced ? fade : spring.quick,
});

/** The goal line's room (§5.7): it sits on the strip upright, at the room's top elsewhere (a bubble may come under it). */
function Goal({ room, onStrip, reduced, children }: { room: Rect; onStrip: boolean; reduced: boolean; children: ReactNode }) {
    const present = useIsPresent();
    return (
        <m.div
            data-testid={present ? 'coach-goal' : undefined}
            data-strip={onStrip || undefined}
            className="board-lesson__goal"
            style={{ left: room.x, top: room.y, width: room.w, height: room.h }}
            {...appear(reduced)}
        >
            {children}
        </m.div>
    );
}

/**
 * The lesson strip (§5.6, §7.3), or under the goal line in the goal room (`fallback`): it fades out with its last bubble.
 * Its bubbles come and go on their own; while it leaves, so do they (`leaving`).
 */
function Strip({ room, fallback, reduced, children }: { room: Rect; fallback: boolean; reduced: boolean; children: (leaving: boolean) => ReactNode }) {
    const present = useIsPresent();
    return (
        <m.div
            className="board-lesson__strip"
            data-fallback={fallback || undefined}
            style={{ left: room.x, top: room.y, width: room.w, height: room.h }}
            exit={{ opacity: 0, transition: reduced ? fade : spring.quick }}
        >
            <AnimatePresence initial={false}>{children(!present)}</AnimatePresence>
        </m.div>
    );
}

/** A seat's bubble spot (bubbleSpot), at most 220 wide and inside the board's edge. */
function spotOf(seat: SeatModel, model: BoardModel, targets: Targets, layout: Layout): CSSProperties {
    const spot = bubbleSpot(seat, model, targets, layout);
    const leftward = spot.transform?.includes('translateX(-100%)') ?? false;
    const room = leftward ? spot.left - EDGE : layout.board.w - EDGE - spot.left;
    return { left: spot.left, top: spot.top, transform: spot.transform, maxWidth: Math.min(BUBBLE_W, spot.maxWidth ?? Infinity, room) };
}

/** Which corner of the bubble its seat is at: it grows from there, and its tail points there. */
function sideOf(seat: SeatModel): 'top-left' | 'top-right' | 'bottom-left' {
    if (seat.isMe) return 'bottom-left';
    return seat.position === 'right' ? 'top-right' : 'top-left';
}

function SeatBubble({ bubble, seat, spot, reduced }: { bubble: CoachBubble; seat: SeatModel; spot: CSSProperties; reduced: boolean }) {
    return (
        <span className="board-lesson__spot" style={spot}>
            <Bubble bubble={bubble} team={seat.team} place="seat" side={sideOf(seat)} reduced={reduced} />
        </span>
    );
}

/**
 * A bubble (§5.6): the speaker's name in its team's colour over its line, on ink. At a seat it grows from the seat's side
 * (spring.quick, scale 0.96 → 1 with opacity) and leaves the way it came, a pixel tail toward the seat; in the strip the
 * name leads the line. Under reduced motion it only fades.
 */
function Bubble({ bubble, team, place, side, leaving = false, reduced }: {
    bubble: CoachBubble;
    team: SeatModel['team'];
    place: 'seat' | 'strip';
    side?: ReturnType<typeof sideOf>;
    /** Its strip is leaving: so is it. */
    leaving?: boolean;
    reduced: boolean;
}) {
    const present = useIsPresent() && !leaving;
    const motion = reduced
        ? appear(true)
        : { initial: { opacity: 0, scale: 0.96 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.96 }, transition: spring.quick };
    return (
        <m.div
            data-testid={present ? 'coach-bubble' : undefined}
            data-seat={bubble.seat}
            data-place={place}
            className="board-lesson__bubble"
            style={{ transformOrigin: side ? side.replace('-', ' ') : 'top center' }}
            {...motion}
        >
            {side && <span className="board-lesson__tail" data-side={side} />}
            <span className="board-lesson__body">
                <span className={cx('board-lesson__name t-caption', team === 'B' ? 'text-team-b-text' : 'text-team-a')}>{bubble.name}</span>
                <span className="board-lesson__line t-footnote">{bubble.line}</span>
            </span>
        </m.div>
    );
}

/**
 * The bubbles on show: per seat the newest that has shown (its `delay` after it first arrived), until 6 s after it
 * showed or until its key leaves `bubbles`; in `bubbles`' order. Wakes the layer when one shows or goes.
 */
function useShownBubbles(bubbles: CoachBubble[] | undefined): CoachBubble[] {
    const list = bubbles ?? [];
    const [arrived, setArrived] = useState<Record<string, number>>({});
    const [wakes, wake] = useReducer((n: number) => n + 1, 0);
    const now = Date.now();
    let seen = arrived;
    const keys = list.map((bubble) => bubble.key);
    if (keys.some((key) => !(key in arrived)) || Object.keys(arrived).some((key) => !keys.includes(key))) {
        // first sight of each new key; a key that left is forgotten
        seen = Object.fromEntries(keys.map((key) => [key, arrived[key] ?? now]));
        setArrived(seen);
    }
    const start = (bubble: CoachBubble) => (seen[bubble.key] ?? now) + (bubble.delay ?? 0);
    const newest = new Map<string, CoachBubble>();
    for (const bubble of list) if (start(bubble) <= now) newest.set(bubble.seat, bubble);
    const shown = list.filter((bubble) => newest.get(bubble.seat) === bubble && now < start(bubble) + LIFE_MS);
    const next = list.flatMap((bubble) => [start(bubble), start(bubble) + LIFE_MS]).filter((t) => t > now);
    const wakeAt = next.length ? Math.min(...next) : null;
    useEffect(() => {
        if (wakeAt === null) return;
        const timer = window.setTimeout(wake, Math.max(0, wakeAt - Date.now()));
        return () => window.clearTimeout(timer);
    }, [wakeAt, wakes]);
    return shown;
}

/**
 * The docked hand-result sheet's box in board coordinates (§7.3 `result`): read once it has a size (a ResizeObserver,
 * or at once without one), from its place in its layer (offsets: its entrance's transform doesn't count), then kept
 * while it stays docked at this layout. Undefined until read, and once it leaves.
 */
function useDockedSheet(docked: boolean, root: RefObject<HTMLDivElement | null>, layout: Layout): Rect | undefined {
    const [read, setRead] = useState<{ layout: Layout; box: Rect } | null>(null);
    useEffect(() => {
        if (!docked) return;
        const sheet = document.querySelector<HTMLElement>('.ui-sheet.board-dock');
        const area = root.current;
        if (!sheet || !area) return;
        const measure = () => {
            if (sheet.offsetHeight <= 0 || sheet.offsetWidth <= 0) return false;
            const board = area.getBoundingClientRect();
            const layer = sheet.offsetParent?.getBoundingClientRect() ?? { left: 0, top: 0 };
            setRead({ layout, box: { x: layer.left + sheet.offsetLeft - board.left, y: layer.top + sheet.offsetTop - board.top, w: sheet.offsetWidth, h: sheet.offsetHeight } });
            return true;
        };
        let observer: ResizeObserver | null = null;
        if (typeof ResizeObserver === 'undefined') measure();
        else {
            const once = new ResizeObserver(() => {
                if (measure()) once.disconnect();
            });
            once.observe(sheet);
            observer = once;
        }
        return () => {
            observer?.disconnect();
            setRead(null);
        };
    }, [docked, layout, root]);
    return docked && read?.layout === layout ? read.box : undefined;
}

/** A card added to the deck on its way in: the batch it came with (`at`, ms) and its place in it (the stagger). */
interface Flight {
    id: CardId;
    i: number;
    at: number;
}

const endOf = (flight: Flight) => flight.at + flight.i * stagger.sweep * 1000 + FLY_MS + POINTS_MS;

/**
 * The cards on their way into the deck: each card added after the first render, while `flies` (with motion and a grid
 * to fly to), until its mini has landed and shown its points. A card that leaves the deck (a replay) drops its flight.
 */
function useFlights(cards: CardId[], flies: boolean): Flight[] {
    const [known, setKnown] = useState(cards);
    const [flights, setFlights] = useState<Flight[]>([]);
    let current = flights;
    if (known.join() !== cards.join()) {
        const added = cards.filter((id) => !known.includes(id));
        const now = Date.now();
        current = [...flights.filter((flight) => cards.includes(flight.id)), ...(flies ? added.map((id, i) => ({ id, i, at: now })) : [])];
        setKnown(cards);
        setFlights(current);
    }
    const next = current.length ? Math.min(...current.map(endOf)) : null;
    useEffect(() => {
        if (next === null) return;
        // a timer may fire a frame early: anything within one frame of its end is done
        const timer = window.setTimeout(() => setFlights((was) => was.filter((flight) => endOf(flight) > Date.now() + 16)), Math.max(0, next - Date.now()));
        return () => window.clearTimeout(timer);
    }, [next]);
    return current;
}

/** The compact deck and its counter (§5.8), display-only; its minis fly in from the trick's centre. */
function LessonDeck({ deck, room, layout, reduced }: { deck: CoachDeck; room: Rect; layout: Layout; reduced: boolean }) {
    const t = useT();
    // a room too low for the grid (the smallest windows: Ruling R14) keeps the counter and Exit only
    const grid = room.h >= GRID_H;
    const flights = useFlights(deck.cards, grid && !reduced);
    const flying = new Set(flights.map((flight) => flight.id));
    const centre = trickCentre(layout);
    return (
        <div data-testid="guide-deck" data-count={deck.cards.length} className="board-lesson__deck-panel">
            {grid && <DeckGrid cards={flying.size ? deck.cards.filter((id) => !flying.has(id)) : deck.cards} trump={deck.trump} size="compact" />}
            <span className="board-lesson__count">{t.guide.deck.label(deck.cards.length)}</span>
            {flights.map((flight) => <Mini key={flight.id} flight={flight} trump={deck.trump} from={{ x: centre.x - room.x, y: centre.y - room.y }} />)}
        </div>
    );
}

/** The points once a mini lands: in and out with a `fade` each, 700 ms in all, gone as the mini is. */
const POINTS = (delay: number) => {
    const ends = fade.duration / (POINTS_MS / 1000);
    return { ...fade, duration: POINTS_MS / 1000, times: [0, ends, 1 - ends, 1], delay: delay + FLY_MS / 1000 };
};

/**
 * A card's miniature (§5.8): from the trick's centre (`from`, in the deck room's coordinates) to its slot on path.card's
 * arc (spring.ui, staggered by stagger.sweep), then its points in this hand's trump beside it.
 */
function Mini({ flight, trump, from }: { flight: Flight; trump: Boja | null; from: { x: number; y: number } }) {
    const arc = useArc();
    const [boja, rank] = flight.id.split('-') as [Boja, Rank];
    const { w, h, gap } = SLOT.compact;
    const left = DECK_RANKS.indexOf(rank) * (w + gap);
    const top = DECK_SUITS.indexOf(boja) * (h + gap);
    const delay = flight.i * stagger.sweep;
    return (
        <m.span
            data-fly={flight.id}
            className={cx('board-lesson__mini', SUIT_FILL[boja])}
            style={{ left, top }}
            initial={{ x: from.x - (left + w / 2), y: from.y - (top + h / 2) }}
            animate={{ x: 0, y: 0 }}
            transition={{ ...spring.ui, delay, path: arc }}
        >
            <m.span className="board-lesson__points" initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }} transition={POINTS(delay)}>
                {cardPoints(rank, boja === trump)}
            </m.span>
        </m.span>
    );
}

/** Exit in the deck room (§5.1, Ruling 69): quiet, beside the deck; off a phone its line under it, else for screen readers. */
function Exit({ exit, phone, width }: { exit: NonNullable<Coach['exit']>; phone: boolean; width: number }) {
    const id = useId();
    return (
        <div data-testid="coach-exit" className="board-lesson__exit">
            <button type="button" className="board-lesson__exit-button t-footnote font-semibold press" aria-describedby={id} onClick={exit.onExit}>
                {exit.label}
            </button>
            <span id={id} className={phone ? 'sr-only' : 'board-lesson__exit-line t-footnote'} style={phone ? undefined : { maxWidth: width }}>
                {exit.line}
            </span>
        </div>
    );
}
