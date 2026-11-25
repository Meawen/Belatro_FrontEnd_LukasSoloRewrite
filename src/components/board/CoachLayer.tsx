import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type ReactNode, type Ref, type RefObject } from 'react';
import { AnimatePresence, m, useIsPresent, type HTMLMotionProps } from 'motion/react';
import { fade, spring, stagger } from '../../motion/tokens';
import { cardPoints } from '../info/rulesData';
import { DeckGrid } from '../guide/DeckGrid';
import { DECK_RANKS, DECK_SUITS, SLOT, SUIT_FILL } from '../guide/deck';
import { cx } from '../ui/cx';
import { useArc } from './cardMotion';
import { COUNTER_W, bidChipBox, coachRooms, lessonObstacles, type LessonAt } from './coachRooms';
import { CLEAR, EDGE, type CoachAt } from './coachSpot';
import { bubbleSpot, seatSpot } from './seatSpot';
import { trickCentre, type Layout, type Rect, type Targets } from './model/cardTargets';
import { GOAL_HEIGHT, QUIET, goalDensity, type Coach, type CoachBubble, type CoachDeck, type CoachVoices } from './coach';
import type { BoardModel, SeatModel, SeatPosition } from './model/boardModel';
import type { CardId } from './model/rules';
import type { Boja, Rank } from '../../types/game';
import { useT } from '../../i18n/t';

/**
 * A bubble is gone 6 s after it shows (spec §5.6), at its seat at most 220 wide (in the strip as wide as its text, up to
 * the room's, as the bar before Task 10c was). A strip shows two bubbles at most (§5.6), as many as its height holds
 * (Task 4b), 2 px apart.
 */
const LIFE_MS = 6000;
const BUBBLE_W = 220;
const ROWS = 2;
const STRIP_GAP = 2;
/**
 * A bubble at its tallest, in one form wherever it shows (Task 10c, S3), to keep it off the other lesson pieces (R19):
 * its padding (3 + 4), the name's caption line (16.2) and its line wrapped at its width, ≤ 60 characters of footnote
 * (330 px: 320.2 measured in Chromium for the widest draft), and the 4-px tail. While its seat is to act, my partner's
 * sits a timer bar lower (bubbleSpot: 3 + 4).
 */
const BUBBLE = { pad: 7, name: 16.2, line: 18.2, lineW: 330, sides: 16, tail: 4, timer: 7 };
/**
 * The line model's character widths away from a seat (heightOf; Task 10c fix round 2), so it never counts a real line
 * narrower than Chromium lays it out: hand 1's 24 refusal lines and the cast's names measured in system-ui with
 * board.css's type (the re-review's rereview10c/measure.mjs, rerun in task10c/fix2/widths.txt). A footnote character
 * is at most 6.64 px (hr illegal.mustTrump: 212.6 px for 32; the old 5.5 underestimated every one of the 24), a
 * caption character at most 9.5 (MARA: 38.0 px for 4); rounded up. After an inline name, 6 px (board.css).
 */
const CHAR_W = 6.7;
const NAME_W = 9.5;
const NAME_GAP = 6;
/** What an upright strip keeps between the goal block over it and its bubbles (C1, R51). */
const UNDER_GOAL = 8;
/**
 * The least a bubble takes away from its seat (R51): the compact form's one line, its tail at a side, 25.2 (the bar it
 * stands for took 20.2). The declaration moment's band needs as much.
 */
const LEAST = BUBBLE.pad + BUBBLE.line;
/** The declaration moment's bubble (board.css `.board-moment__bubble`): 24 tall at its seat's bubble spot. */
const MOMENT_H = 24;
/** Which seats keep their bubble at the seat when two would meet (R19): my partner first, then the opponents, me last. */
const ANCHOR_ORDER: readonly SeatPosition[] = ['partner', 'left', 'right', 'me'];

type Box = { x0: number; x1: number; y0: number; y1: number };
const meets = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const boxOf = (r: Rect): Box => ({ x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.h });
/** A mini's flight (spring.ui settles in about its visual duration), then its points beside its slot (spec §5.8). */
const FLY_MS = spring.ui.visualDuration * 1000;
const POINTS_MS = 700;
/**
 * The compact grid (4 × 12 + 3 × 2 tall) with its counter under it (2 + 16): a deck room lower than the grid shows the
 * counter and Exit only, and one narrower than the counter (coachRooms' COUNTER_W) Exit alone (Task 4c: 667×323's result).
 */
const GRID_H = 4 * SLOT.compact.h + 3 * SLOT.compact.gap;
const PANEL_H = GRID_H + 2 + 16;
/** Exit's chip (38.8, "Izađi") and the 12 px its hit area reaches left of it (board.css): a narrower room drops that reach. */
const EXIT_W = 51;

export interface CoachLayerProps {
    coach: Coach;
    /** The board's model as the seats show it (the step before, while a challenge banner says who). */
    model: BoardModel;
    targets: Targets;
    layout: Layout;
    /** Where the board is, as for coachSpot (Board.tsx); `result` while a sheet is docked. */
    where: CoachAt;
    /** The sheet docked at the board's bottom (the hand result, or the end sheet), else null: the lesson is at `result`. */
    docked: 'result' | 'end' | null;
    /** The declaration moment is up: its own bubbles are at the seats, so the coach's go to the strip. */
    moment: boolean;
    /** The board lays out for a phone (LearnPage's onPhone): Exit's line is for screen readers only. */
    phone: boolean;
    reduced: boolean;
    /**
     * Who speaks where, each time it changes (and nobody, once the layer goes): Board hands it to the seats (Task 10c:
     * the speaker's cue, the bid chip under its own bubble). The one place it is worked out; no second measure.
     */
    onVoices?: (voices: CoachVoices) => void;
}

/**
 * Škola bele's lesson layer (redesign §5.6–§5.8, §7.3), at coachRooms' rooms, which move only when the window does,
 * my bid panel comes and goes, play opens, or a sheet docks or resizes:
 * - the goal line in the goal room (`coach-goal`), on the strip upright. While the declaration moment is up it steps
 *   aside (Task 4c: its bubbles and panel are the table's then): it fades out, out of reach, and back when it closes;
 * - the seat bubbles (`coach-bubble`, `data-seat`, `data-place`), one per seat, the newest; off a phone at their seat's
 *   bubble spot (bubbleSpot) where it keeps off all but its own seat (R33), else in the lesson strip, newest on top, as
 *   many as its rows hold. A seat the lesson takes (`covers`), and every seat while the declaration moment shows its own
 *   bubbles, speaks there too; where there is no strip, under the goal line in the goal room (Ruling 1). While the moment
 *   is up, in the goal's place too, clear of the moment's bubbles (clearOfMoment). One form everywhere (Task 10c, S3):
 *   away from its seat a bubble's tail points at its speaker's plate (`data-tail`);
 * - the deck in the deck room (`guide-deck`, `data-count`): each card added flies in from the trick's centre as a mini
 *   and shows its points for 700 ms (under reduced motion its slot fades in), with Exit beside it (`coach-exit`).
 * The region takes no taps; only the goal's controls and Exit do. The bubbles are for the eye: the page's live region
 * says each one. Who speaks where goes to the seats through `onVoices` (Task 10c): a seat whose bubble shows in the strip
 * or the goal room is `speaking` (its plate's cue, M4a), and one whose bubble at its seat meets its bid chip is `hushed`
 * (the chip fades out under it, M2).
 */
export function CoachLayer({ coach, model, targets, layout, where, docked, moment, phone, reduced, onVoices }: CoachLayerProps) {
    const root = useRef<HTMLDivElement>(null);
    const sheet = useDockedSheet(docked, root, layout);
    const at: LessonAt = docked ? 'result' : where;
    // up to ~12 ms at the smallest windows: once per layout, moment and sheet
    const rooms = useMemo(() => coachRooms(layout, at, sheet), [layout, at, sheet]);
    const blocked = useMemo(() => lessonObstacles(layout, at, sheet), [layout, at, sheet]);
    const shown = useShownBubbles(coach.bubbles);
    // the goal line where its room has any (667×323's result has none), stepping aside for the declaration moment
    const goal = coach.goal != null && !moment && rooms.goal.w > 0;
    // R18: the goal's density by its room; it takes GOAL_HEIGHT from the room's top where no strip is under it
    const density = goalDensity(rooms.goal.h);
    const goalH = rooms.strip ? rooms.goal.h : Math.min(rooms.goal.h, GOAL_HEIGHT[density]);

    // the seats whose bubble stays at the seat: off a phone, not a seat the lesson takes, and off what the lesson leaves
    // alone but its own seat, the goal room, the deck room and the seats before it in ANCHOR_ORDER (R19, R33), from the
    // layout alone
    const seatKey = model.seats.map((seat) => `${seat.id}:${seat.position}:${seat.isMe}`).join();
    const anchored = useMemo(
        () => anchoredSeats(model, targets, layout, rooms, blocked),
        // the seats' places, not the model's every change
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [seatKey, layout, rooms, blocked],
    );
    const seatOf = (bubble: CoachBubble) => model.seats.find((seat) => seat.id === bubble.seat);
    const inStrip = (seat: SeatModel | undefined) => moment || !seat || !anchored.has(seat.position);
    const atSeats = shown.filter((bubble) => !inStrip(seatOf(bubble)));
    const stripped = shown.filter((bubble) => inStrip(seatOf(bubble))).reverse();
    // where the others show, newest on top (R48, R51): the first place below that holds the newest of them whole, its
    // line on as many rows as it needs, the place growing past its bottom only into free felt (6 px off everything, the
    // goal and the deck room too). In each, the stacked form (the name over the line) where it fits, else the compact
    // one (the name inline, as the bar had it), the compact one too where only it shows two. Upright the strip, 8 px under
    // the goal block; else under the goal line in the goal room; then the goal's place (R19, the last resort: the bubble
    // replaces the goal line while it shows, an opacity cross-fade; upright the goal room and the strip together). Where no
    // place holds it whole, the last one shows it compact, its clamp the guard. Where the goal room is empty, none shows
    // but at its seat. While the declaration moment is up the goal steps aside: its bubbles take the goal's place too,
    // clear of the moment's (no growing there: the moment's bubbles aren't in `blocked`)
    const goalBox = boxOf({ ...rooms.goal, h: goalH });
    const places: Place[] = [];
    if (moment) {
        const band = clearOfMoment(rooms.strip ? { ...rooms.goal, h: rooms.strip.y + rooms.strip.h - rooms.goal.y } : rooms.goal, model, targets, layout);
        if (band) places.push({ room: band, replaces: false, grows: false });
    } else if (rooms.strip) {
        places.push({ room: { ...rooms.strip, y: rooms.strip.y + UNDER_GOAL, h: rooms.strip.h - UNDER_GOAL }, replaces: false, grows: true });
        places.push({ room: { ...rooms.goal, h: rooms.strip.y + rooms.strip.h - rooms.goal.y }, replaces: goal, grows: true });
    } else if (goal) {
        const under = rooms.goal.h - goalH;
        if (under > 0) places.push({ room: { ...rooms.goal, y: rooms.goal.y + goalH, h: under }, replaces: false, grows: true });
        places.push({ room: rooms.goal, replaces: true, grows: true });
    } else {
        places.push({ room: rooms.goal, replaces: false, grows: true });
    }
    const away = placeAway(stripped, places.filter((place) => place.room.w > 0 && place.room.h > 0), {
        tailOf: (bubble, room, form) => {
            const seat = seatOf(bubble);
            return seat ? tailToward(seat, targets, layout, room, form === 'compact') : 'up';
        },
        free: (box, replaces) => {
            const pieces = [...blocked, boxOf(rooms.deck), ...(goal && !replaces ? [goalBox] : [])];
            return box.y1 <= layout.board.h - EDGE && !pieces.some((one) => meets(box, { x0: one.x0 - CLEAR, x1: one.x1 + CLEAR, y0: one.y0 - CLEAR, y1: one.y1 + CLEAR }));
        },
    });
    const awayBubbles = away?.bubbles ?? [];
    const replaced = goal && away !== null && away.replaces;

    // how many of them the strip holds, as it measured them there (Task 4b), tried afresh for other bubbles or another room
    const [fit, setFit] = useState<Fit | null>(null);
    const sig = away ? `${away.form}:${fitSig(awayBubbles, away.room)}` : '';
    const n = Math.min(ROWS, awayBubbles.length, fit?.sig === sig ? fit.n : ROWS);

    // who speaks where (Task 10c), for the seats: away from their seat, the bubbles the strip shows (M4a); at its seat, a
    // bubble at its tallest over its own bid chip (M2). Said once per change, so the board renders once more, never again
    const speaking = [...new Set(awayBubbles.slice(0, n).map((bubble) => bubble.seat))];
    const hushed = atSeats.filter((bubble) => {
        const seat = seatOf(bubble)!;
        return meets(bubbleBox(seat, model, targets, layout), bidChipBox(seat, model, targets, layout));
    }).map((bubble) => bubble.seat);
    const voices = `${speaking.join()}|${hushed.join()}`;
    useLayoutEffect(() => {
        onVoices?.(speaking.length || hushed.length ? { speaking, hushed } : QUIET);
        // its value is `voices`'
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [voices, onVoices]);
    useLayoutEffect(() => () => onVoices?.(QUIET), [onVoices]);

    return (
        <div ref={root} className="board-region board-coach board-lesson">
            <AnimatePresence>
                {goal && (
                    <Goal key="goal" room={{ ...rooms.goal, h: goalH }} density={density} onStrip={rooms.strip !== null} replaced={replaced} reduced={reduced}>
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
                    {away && (
                        <Strip key="strip" room={away.room} form={away.form} fallback={rooms.strip === null} bubbles={awayBubbles} n={n} sig={sig} onFit={setFit}
                            teamOf={(bubble) => seatOf(bubble)?.team ?? null} tailOf={(bubble) => away.tails.get(bubble.key) ?? 'up'} reduced={reduced} />
                    )}
                </AnimatePresence>
            </div>
            {(coach.deck || coach.exit) && (
                <div className="board-lesson__deck" data-narrow={rooms.deck.w < EXIT_W || undefined}
                    style={{ left: rooms.deck.x, top: rooms.deck.y, width: rooms.deck.w, height: rooms.deck.h }}>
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

/**
 * The goal line in its room (§5.7), at its density (R18, R21): on the strip upright, at the room's top elsewhere, as
 * tall as its density takes there (a bubble may come under it). While a bubble shows in its place (R19, `replaced`) it
 * fades out and is out of reach, and fades back when the bubble goes; so while it leaves (the declaration moment, Task
 * 4c), no longer `coach-goal`. Where its title or sub-line is cut (an ellipsis, the last resort), `tight` leaves the
 * sub-line out, or it outgrows its box (spills), it says so: `data-truncated`, for fit-check.
 */
function Goal({ room, density, onStrip, replaced, reduced, children }: {
    room: Rect;
    density: ReturnType<typeof goalDensity>;
    onStrip: boolean;
    replaced: boolean;
    reduced: boolean;
    children: ReactNode;
}) {
    const present = useIsPresent();
    const box = useRef<HTMLDivElement>(null);
    const [truncated, setTruncated] = useState(false);
    const tight = density === 'tight';
    const tightNow = useRef(tight);
    tightNow.current = tight;
    // the mark follows the layout as it is now (setTruncated bails out when nothing changed, so it never loops)
    const measure = useCallback(() => {
        const frame = box.current;
        if (!frame) return;
        const parts = [...frame.querySelectorAll<HTMLElement>('.board-goal__title, .board-goal__sub')];
        const cut = (part: HTMLElement) => part.scrollWidth > part.clientWidth + 0.5 || part.scrollHeight > part.clientHeight + 0.5;
        const dropped = tightNow.current && parts.some((part) => part.classList.contains('board-goal__sub'));
        setTruncated(dropped || parts.some(cut) || spills(frame));
    }, []);
    // after every render (the goal, its density, its room), the goal's own content observed for what comes after
    const observer = useRef<ResizeObserver | null>(null);
    useLayoutEffect(() => {
        measure();
        const content = box.current?.querySelector('.board-goal');
        if (content) observer.current?.observe(content);
    });
    // and after it: when the fonts finish loading (the pixel face swaps in late and changes the title's width, Task 4b),
    // and when the goal's box or content resizes, with no render to measure it
    useEffect(() => {
        const frame = box.current;
        const fonts = typeof document !== 'undefined' ? (document as Document & { fonts?: FontFaceSet }).fonts : undefined;
        let live = true;
        fonts?.addEventListener?.('loadingdone', measure);
        fonts?.ready?.then(() => {
            if (live) measure();
        });
        if (frame && typeof ResizeObserver !== 'undefined') {
            observer.current = new ResizeObserver(() => measure());
            observer.current.observe(frame);
            const content = frame.querySelector('.board-goal');
            if (content) observer.current.observe(content);
        }
        return () => {
            live = false;
            fonts?.removeEventListener?.('loadingdone', measure);
            observer.current?.disconnect();
            observer.current = null;
        };
    }, [measure]);
    return (
        <m.div
            ref={box}
            data-testid={present ? 'coach-goal' : undefined}
            data-density={density}
            data-truncated={truncated || undefined}
            data-strip={onStrip || undefined}
            data-replaced={replaced || undefined}
            aria-hidden={replaced || !present || undefined}
            inert={replaced || !present || undefined}
            className="board-lesson__goal"
            style={{ left: room.x, top: room.y, width: room.w, height: room.h }}
            {...appear(reduced)}
            animate={{ opacity: replaced ? 0 : 1 }}
        >
            {children}
        </m.div>
    );
}

/**
 * Whether the goal outgrows its box (fix round 2): a line of it, the title's, the sub-line's or "Zašto?"'s, above its
 * top or past its bottom. "Zašto?" counts by its text, not its 44-px hit area's padding, which may reach out of the box
 * over the felt (its scrollHeight would count that); a part that isn't shown counts not at all.
 */
function spills(frame: HTMLElement): boolean {
    // its box as laid out, to the fraction (clientHeight rounds)
    const { top, bottom } = frame.getBoundingClientRect();
    return [...frame.querySelectorAll<HTMLElement>('.board-goal__title, .board-goal__sub, .board-goal__why')].some((part) => {
        const line = part.getBoundingClientRect();
        if (line.width === 0 && line.height === 0) return false;
        const style = part.classList.contains('board-goal__why') ? getComputedStyle(part) : null;
        const y0 = line.top + (style ? Number.parseFloat(style.paddingTop) || 0 : 0);
        const y1 = line.bottom - (style ? Number.parseFloat(style.paddingBottom) || 0 : 0);
        return y0 < top - 0.5 || y1 > bottom + 0.5;
    });
}

/**
 * The seats whose bubble stays at its seat (R19, R33): off a phone, not the seat the lesson takes, and with its bubble at
 * its tallest (BUBBLE) inside the board and off `blocked` but its own seat's boxes (a seat's bubble may cover its own
 * plate, chips and declared cards, never another seat, the trick, my hand, the HUD, a pile or the sheet: Task 4c), the
 * goal room, the deck room and every seat kept before it in ANCHOR_ORDER. Each other seat speaks in the strip, or under
 * the goal line. From the layout and the rooms alone, so a seat doesn't hop as lines come.
 */
function anchoredSeats(model: BoardModel, targets: Targets, layout: Layout, rooms: ReturnType<typeof coachRooms>, blocked: (Box & { of?: SeatPosition })[]): Set<SeatPosition> {
    const kept = new Set<SeatPosition>();
    if (layout.kind === 'portrait') return kept;
    const taken = [boxOf(rooms.goal), boxOf(rooms.deck)];
    const { w: W, h: H } = layout.board;
    for (const position of ANCHOR_ORDER) {
        const seat = model.seats.find((one) => one.position === position);
        if (!seat || position === rooms.covers) continue;
        const box = bubbleBox(seat, model, targets, layout);
        if (box.x0 < 0 || box.x1 > W || box.y0 < 0 || box.y1 > H) continue;
        if (taken.some((one) => meets(box, one)) || blocked.some((one) => one.of !== position && meets(box, one))) continue;
        kept.add(position);
        taken.push(box);
    }
    return kept;
}

/**
 * Where the coach's bubbles go while the declaration moment is up (Task 4c): the goal steps aside, so the goal room and,
 * upright, the strip under it; of that, the tallest band (its full width) that keeps 6 px off every seat's moment bubble
 * (24 tall at its bubble spot, as wide as a line there may run: spotOf), so they never sit on the moment's. Null where no
 * band holds a row (667×323, the right seat's place): the coach's lines are the live region's alone meanwhile.
 */
function clearOfMoment(room: Rect, model: BoardModel, targets: Targets, layout: Layout): Rect | null {
    const cuts = model.seats
        .map((seat) => {
            const { left, top, transform, maxWidth: w } = spotOf(seat, model, targets, layout);
            const x0 = transform?.includes('translateX(-100%)') ? left - w : left;
            const y0 = transform?.includes('translateY(-100%)') ? top - MOMENT_H : top;
            return { x0: x0 - CLEAR, x1: x0 + w + CLEAR, y0: y0 - CLEAR, y1: y0 + MOMENT_H + CLEAR };
        })
        .filter((cut) => cut.x0 < room.x + room.w && room.x < cut.x1)
        .sort((a, b) => a.y0 - b.y0);
    const bottom = room.y + room.h;
    let best: Rect | null = null;
    let y = room.y;
    for (const cut of [...cuts, { y0: bottom, y1: bottom }]) {
        const end = Math.min(cut.y0, bottom);
        if (end - y >= LEAST && end - y > (best?.h ?? 0)) best = { ...room, y, h: end - y };
        y = Math.max(y, cut.y1);
    }
    return best;
}

/** A seat's bubble at its tallest (BUBBLE), in board coordinates, as spotOf places it. */
function bubbleBox(seat: SeatModel, model: BoardModel, targets: Targets, layout: Layout): Box {
    const spot = spotOf({ ...seat, current: false }, model, targets, layout);
    const { maxWidth: w, left, top } = spot;
    const body = BUBBLE.pad + BUBBLE.name + BUBBLE.line * Math.ceil(BUBBLE.lineW / Math.max(1, w - BUBBLE.sides));
    const x0 = spot.transform?.includes('translateX(-100%)') ? left - w : left;
    // mine stands over my plate, its tail under it; the others hang under theirs, a timer bar lower on their turn
    if (seat.isMe) return { x0, x1: x0 + w, y0: top - body, y1: top + BUBBLE.tail };
    return { x0, x1: x0 + w, y0: top - BUBBLE.tail, y1: top + body + BUBBLE.timer };
}

/** How many of the strip's bubbles fit it (`n`), as measured for these bubbles in this room (`sig`, fitSig). */
interface Fit {
    sig: string;
    n: number;
}

/** The strip's bubbles in its room: a bubble's text is its key's, so these keys and this room's size decide the fit. */
const fitSig = (bubbles: CoachBubble[], room: Rect) => `${bubbles.map((bubble) => bubble.key).join()}|${room.w}x${room.h}`;

/**
 * The edge of a bubble away from its seat that its tail is on (Task 10c, S3): the one facing its speaker's plate. The
 * compact form (R51) spends no height on it: a speaker above or under it has the tail on the side toward the speaker, at
 * that edge's top or bottom end ('left-top', …).
 */
type Tail = 'up' | 'down' | 'left' | 'right' | 'left-top' | 'right-top' | 'left-bottom' | 'right-bottom';

/** A bubble's density away from its seat (R51): the name over the line where the place holds it, else inline before it. */
type Form = 'stacked' | 'compact';

/**
 * A bubble with its tail in a room `w` wide (R51), as the model counts it: its line wrapped at the room's width less its
 * sides and a side tail, at CHAR_W a character (compact: after its name inline, NAME_W a character and 6 px), the name's
 * line over it (stacked), its padding, and a tail above or under it. Never lower than Chromium lays out hand 1's lines.
 */
function heightOf(bubble: CoachBubble, w: number, form: Form, tail: Tail): number {
    const text = bubble.line.length * CHAR_W + (form === 'compact' ? bubble.name.length * NAME_W + NAME_GAP : 0);
    const lines = Math.max(1, Math.ceil(text / Math.max(1, w - BUBBLE.sides - BUBBLE.tail)));
    return BUBBLE.pad + (form === 'stacked' ? BUBBLE.name : 0) + lines * BUBBLE.line + (tail === 'up' || tail === 'down' ? BUBBLE.tail : 0);
}

/** How many rows a bubble's line may run to in a place `h` tall, its form and tail around it: its clamp, a guard only. */
function linesIn(h: number, form: Form, tail: Tail): number {
    const around = BUBBLE.pad + (form === 'stacked' ? BUBBLE.name : 0) + (tail === 'up' || tail === 'down' ? BUBBLE.tail : 0);
    return Math.max(1, Math.floor((h - around) / BUBBLE.line + 1e-6));
}

/** A place for the bubbles away from their seats (R48): its room, whether it is the goal's (R19), whether it may grow. */
interface Place {
    room: Rect;
    replaces: boolean;
    grows: boolean;
}

/** Where the bubbles away from their seats show: the place's room (as grown), its form, the bubbles it holds and their tails. */
interface Away {
    room: Rect;
    replaces: boolean;
    form: Form;
    bubbles: CoachBubble[];
    tails: Map<string, Tail>;
}

/**
 * Where the bubbles away from their seats show (R48, R51), newest first: the first of `places` that holds the newest
 * whole, grown past its bottom where `free` says the felt is free; in it the stacked form where it holds as many as the
 * compact one would (two at most), else the compact one, with the older bubbles that fit under the newest. Where no
 * place holds it whole, the last place shows it compact, alone (its clamp then cuts it: the guard, for what the bar cut
 * too). Null without bubbles or places.
 */
function placeAway(bubbles: CoachBubble[], places: Place[], { tailOf, free }: {
    tailOf: (bubble: CoachBubble, room: Rect, form: Form) => Tail;
    free: (box: Box, replaces: boolean) => boolean;
}): Away | null {
    if (!bubbles.length || !places.length) return null;
    const tailsIn = (room: Rect, form: Form) => new Map(bubbles.map((bubble) => [bubble.key, tailOf(bubble, room, form)]));
    const tryForm = (place: Place, form: Form): Away | null => {
        const { room, replaces, grows } = place;
        const tails = tailsIn(room, form);
        const height = (bubble: CoachBubble) => heightOf(bubble, room.w, form, tails.get(bubble.key)!);
        const need = height(bubbles[0]);
        const h = need <= room.h + 0.5 ? room.h
            : grows && free({ x0: room.x, x1: room.x + room.w, y0: room.y + room.h, y1: room.y + need }, replaces) ? need : null;
        if (h === null) return null;
        const held = [bubbles[0]];
        let used = need;
        for (const bubble of bubbles.slice(1)) {
            if (held.length >= ROWS || used + STRIP_GAP + height(bubble) > h + 0.5) break;
            used += STRIP_GAP + height(bubble);
            held.push(bubble);
        }
        return { room: { ...room, h }, replaces, form, bubbles: held, tails };
    };
    for (const place of places) {
        const stacked = tryForm(place, 'stacked');
        const compact = tryForm(place, 'compact');
        const best = stacked && (!compact || stacked.bubbles.length >= compact.bubbles.length) ? stacked : compact;
        if (best) return best;
    }
    const last = places[places.length - 1];
    return { room: last.room, replaces: last.replaces, form: 'compact', bubbles: [bubbles[0]], tails: tailsIn(last.room, 'compact') };
}

/** A plate as a cast name makes it ("Mara", its team mark and its padding: about 60 wide) and 26 tall (board.css). */
const PLATE = { w: 60, h: 26 };

/**
 * Which edge of a bubble in `room` (the strip, or the goal room) faces its speaker's plate (Task 10c, S3): from the
 * plate's centre (seatSpot's corner, and a cast name's plate) past the room's box, the axis it is further along on
 * deciding (up or down, left or right). A plate the room covers (the seat the lesson takes, R34) by its centre against the
 * room's. In the compact form (R51) an up or down tail goes to that edge's end on the side the speaker is on. From the
 * layout alone, so a tail doesn't flip as lines come.
 */
function tailToward(seat: SeatModel, targets: Targets, layout: Layout, room: Rect, compact = false): Tail {
    const { left, top, transform } = seatSpot(seat, targets, layout);
    const cx = transform?.includes('translateX(-100%)') ? left - PLATE.w / 2 : left + PLATE.w / 2;
    const cy = top + PLATE.h / 2;
    const past = (c: number, lo: number, hi: number) => (c < lo ? c - lo : c > hi ? c - hi : 0);
    let dx = past(cx, room.x, room.x + room.w);
    let dy = past(cy, room.y, room.y + room.h);
    if (dx === 0 && dy === 0) {
        dx = cx - (room.x + room.w / 2);
        dy = cy - (room.y + room.h / 2);
    }
    if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
    if (!compact) return dy < 0 ? 'up' : 'down';
    return `${cx < room.x + room.w / 2 ? 'left' : 'right'}-${dy < 0 ? 'top' : 'bottom'}`;
}

/**
 * The lesson strip (§5.6, §7.3), or under the goal line in the goal room (`fallback`): the newest bubbles, newest on top,
 * two at most and as many as its height holds as they are laid out (Task 4b: it measures them, and says how many fit
 * through `onFit`; CoachLayer keeps the count, `n`, and so knows who speaks there). Each in the place's form (`form`,
 * R51: stacked or compact), its tail toward its speaker (`tailOf`, Task 10c), inside its box, so the measure counts it.
 * A bubble grows to its text, its line clamped only past what the place holds (a guard); one that doesn't fit under a
 * newer one leaves (it fades out of the flow) rather than being cut. It fades out with its last bubble; while it leaves,
 * so do they.
 */
function Strip({ room, form, fallback, bubbles, n, sig, onFit, teamOf, tailOf, reduced }: {
    room: Rect;
    form: Form;
    fallback: boolean;
    /** Newest first. */
    bubbles: CoachBubble[];
    /** How many show. */
    n: number;
    /** These bubbles in this room (fitSig). */
    sig: string;
    /** Fewer fit than show: how many do, for `sig`. */
    onFit: (fit: Fit) => void;
    teamOf: (bubble: CoachBubble) => SeatModel['team'];
    tailOf: (bubble: CoachBubble) => Tail;
    reduced: boolean;
}) {
    const present = useIsPresent();
    const stack = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const shown = [...(stack.current?.children ?? [])].filter((one) => one.classList.contains('board-lesson__bubble') && !one.hasAttribute('data-leaving'));
        let used = 0;
        let k = 0;
        for (const one of shown) {
            const next = used + (k > 0 ? STRIP_GAP : 0) + one.getBoundingClientRect().height;
            if (k > 0 && next > room.h + 0.5) break;
            used = next;
            k += 1;
        }
        if (k < shown.length) onFit({ sig, n: Math.max(1, k) });
        // a bubble's text is its key's: these bubbles, this room and how many show decide it
    }, [sig, n, room.h, onFit]);
    return (
        <m.div
            ref={stack}
            className="board-lesson__strip"
            data-form={form}
            data-fallback={fallback || undefined}
            style={{ left: room.x, top: room.y, width: room.w, height: room.h }}
            exit={{ opacity: 0, transition: reduced ? fade : spring.quick }}
        >
            {/* the strip's first bubbles fade in too (a new strip's AnimatePresence lets them run their entrance); one that
                goes leaves the flow at once (popLayout), so it never pushes the others past the strip */}
            <AnimatePresence mode="popLayout">
                {bubbles.slice(0, n).map((bubble) => (
                    <Bubble key={bubble.key} bubble={bubble} team={teamOf(bubble)} place="strip" tail={tailOf(bubble)} lines={linesIn(room.h, form, tailOf(bubble))}
                        leaving={!present} reduced={reduced} />
                ))}
            </AnimatePresence>
        </m.div>
    );
}

/** A seat's bubble spot (bubbleSpot), at most 220 wide and inside the board's edge. */
function spotOf(seat: SeatModel, model: BoardModel, targets: Targets, layout: Layout): { left: number; top: number; transform?: string; maxWidth: number } {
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
 * A bubble (§5.6), in one form wherever it shows (Task 10c, S3): the speaker's name in its team's colour over its line,
 * on ink, a pixel tail toward the speaker. At a seat it grows from the seat's side (spring.quick, scale 0.96 → 1 with
 * opacity) and leaves the way it came, at most 220 wide, its tail at the corner its seat is at (`side`); in the strip
 * (and in the goal's place, R19) it is as wide as its text up to the room's width, as the bar it replaces was (so a line
 * keeps to one row where it did), stacked or compact as its place holds (R51: the name inline where the stacked form
 * doesn't fit), its tail on the edge facing its speaker's plate (`tail`, `data-tail`), and it cross-fades (opacity
 * only). Under reduced motion it only fades.
 */
function Bubble({ bubble, team, place, side, tail, lines, leaving = false, reduced, ref }: {
    bubble: CoachBubble;
    team: SeatModel['team'];
    place: 'seat' | 'strip';
    side?: ReturnType<typeof sideOf>;
    tail?: Tail;
    /** Away from its seat: the most rows its line may take there (its clamp, a guard). */
    lines?: number;
    /** Its strip is leaving: so is it. */
    leaving?: boolean;
    reduced: boolean;
    /** AnimatePresence's popLayout measures a leaving bubble by it. */
    ref?: Ref<HTMLDivElement>;
}) {
    const present = useIsPresent() && !leaving;
    // at a seat it grows from there; in the strip (and in the goal's place, R19) it cross-fades
    const motion = reduced || place === 'strip'
        ? appear(reduced)
        : { initial: { opacity: 0, scale: 0.96 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.96 }, transition: spring.quick };
    const toward = side ?? tail;
    return (
        <m.div
            ref={ref}
            data-testid={present ? 'coach-bubble' : undefined}
            data-leaving={present ? undefined : true}
            data-seat={bubble.seat}
            data-place={place}
            data-tail={tail}
            className="board-lesson__bubble"
            style={{ transformOrigin: side ? side.replace('-', ' ') : 'top center', ...(lines ? { '--lines': lines } : {}) } as CSSProperties}
            {...motion}
        >
            {toward && <span className="board-lesson__tail" data-side={toward} />}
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
 * The docked sheets' box in board coordinates (§7.3 `result`; the hand result's, or the end sheet's, or both as one):
 * read once they have a size (a ResizeObserver, or at once without one), from their place in their layer (offsets: an
 * entrance's transform doesn't count), and read again whenever one resizes while docked at this layout (Task 4c: the
 * end sheet grows when its actions appear); the same box again changes nothing. Undefined until read, and once it leaves.
 */
function useDockedSheet(docked: CoachLayerProps['docked'], root: RefObject<HTMLDivElement | null>, layout: Layout): Rect | undefined {
    const [read, setRead] = useState<{ layout: Layout; box: Rect } | null>(null);
    useEffect(() => {
        if (!docked) return;
        const sheets = [...document.querySelectorAll<HTMLElement>('.ui-sheet.board-dock')];
        const area = root.current;
        if (!sheets.length || !area) return;
        const measure = () => {
            const board = area.getBoundingClientRect();
            const boxes = sheets.filter((sheet) => sheet.offsetHeight > 0 && sheet.offsetWidth > 0).map((sheet) => {
                const layer = sheet.offsetParent?.getBoundingClientRect() ?? { left: 0, top: 0 };
                const x = layer.left + sheet.offsetLeft - board.left;
                const y = layer.top + sheet.offsetTop - board.top;
                return { x0: x, y0: y, x1: x + sheet.offsetWidth, y1: y + sheet.offsetHeight };
            });
            if (!boxes.length) return;
            const x0 = Math.min(...boxes.map((b) => b.x0));
            const y0 = Math.min(...boxes.map((b) => b.y0));
            const box = { x: x0, y: y0, w: Math.max(...boxes.map((b) => b.x1)) - x0, h: Math.max(...boxes.map((b) => b.y1)) - y0 };
            setRead((was) => (was?.layout === layout && was.box.x === box.x && was.box.y === box.y && was.box.w === box.w && was.box.h === box.h ? was : { layout, box }));
        };
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
        if (observer) sheets.forEach((sheet) => observer.observe(sheet));
        else measure();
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
    // a room too low for the grid (the smallest windows: Ruling R14), or where its counter would run off the board's
    // bottom (812×375's end sheet, Task 4c), keeps the counter and Exit only; one narrower than the counter (667×323's
    // result) Exit alone. 375×553's 78.7 keeps its grid, reaching past the room as before Task 4c (R14)
    const wide = room.w >= COUNTER_W;
    const grid = wide && room.h >= GRID_H && room.y + PANEL_H <= layout.board.h;
    const flights = useFlights(deck.cards, grid && !reduced);
    const flying = new Set(flights.map((flight) => flight.id));
    const centre = trickCentre(layout);
    if (!wide) return null;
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

/**
 * Exit in the deck room (§5.1, Ruling 69): a quiet chip beside the deck, its hit area the app's 44 px (R20: padding and
 * a negative margin, over the display-only grid and the room's clearance), its line its description. Off a phone where
 * it goes shows under it: its short form in one row that never wraps (Task 10c, M5: "na početnu"), the line still said
 * whole; without a short form the line itself, wrapping within the room's width (`data-whole`). On a phone the line is
 * for screen readers only.
 */
function Exit({ exit, phone, width }: { exit: NonNullable<Coach['exit']>; phone: boolean; width: number }) {
    const id = useId();
    const short = !phone && exit.short !== undefined;
    return (
        <div data-testid="coach-exit" className="board-lesson__exit">
            <button type="button" className="board-lesson__exit-button press" aria-describedby={id} onClick={exit.onExit}>
                <span className="board-lesson__exit-chip t-footnote font-semibold">{exit.label}</span>
            </button>
            {short ? (
                <>
                    <span id={id} className="sr-only">{exit.line}</span>
                    <span aria-hidden="true" className="board-lesson__exit-line t-footnote">{exit.short}</span>
                </>
            ) : (
                <span id={id} className={phone ? 'sr-only' : 'board-lesson__exit-line t-footnote'} data-whole={phone ? undefined : true}
                    style={phone ? undefined : { maxWidth: width }}>
                    {exit.line}
                </span>
            )}
        </div>
    );
}
