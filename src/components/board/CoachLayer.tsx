/*
 * Where this file's comments cite a reason (final review I4): the IDs resolve in Škola bele redesign's record, in the
 * owner's notes (the stiglja-notes repository, sdd/2026-11-13-skola-bele-redesign/):
 * - "R1"–"R99" (also written "Ruling R22") are the redesign's rulings, one line each in rulings.md;
 * - "§" numbers, and "spec", are the design spec there (2026-11-13-skola-bele-redesign-design.md);
 * - "editor N" are the editor reviews' findings, and task IDs ("Task 11.7c", "fix round 1", "item 8", "C1", "M4a", "S3")
 *   the plan's tasks (plan.md) and their reviews' findings; the rulings name them where they decided something.
 * That R-namespace is the redesign's own. It is not the board-fit spec's ("Ruling R…", "R-31" in board-fit's comments),
 * nor the open beta's: its rulings are written here without the R ("Ruling 69", "Rulings 87/89/92"), as the design spec
 * cites the ones it keeps.
 */
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type DependencyList, type ReactNode, type Ref, type RefObject } from 'react';
import { AnimatePresence, m, useIsPresent, type HTMLMotionProps } from 'motion/react';
import { fade, spring, stagger } from '../../motion/tokens';
import { cardPoints } from '../info/rulesData';
import { DeckGrid } from '../guide/DeckGrid';
import { DECK_RANKS, DECK_SUITS, SLOT, SUIT_FILL } from '../guide/deck';
import { cx } from '../ui/cx';
import { useArc } from './cardMotion';
import { BUBBLE, BUBBLE_TYPE, LEAST_ROW, SHEET_GAP, SUB_W, TRAY, UNDER_GOAL, bidChipBox, bubbleObstacles, coachRooms, deckForm, deckKit, gridOf, lessonObstacles, lessonScale, type DeckKit, type LessonAt, type LessonRooms } from './coachRooms';
import { CLEAR, EDGE, largest, type CoachAt } from './coachSpot';
import { bubbleSpot, seatSpot } from './seatSpot';
import { boundsOf, trickCentre, type Layout, type Rect, type Targets } from './model/cardTargets';
import { QUIET, goalDensity, goalHeights, type Coach, type CoachBubble, type CoachDeck, type CoachVoices, type LessonScale } from './coach';
import type { BoardModel, SeatModel, SeatPosition } from './model/boardModel';
import type { CardId } from './model/rules';
import type { Boja, Rank } from '../../types/game';
import { useT } from '../../i18n/t';

/**
 * A bubble is gone 6 s after it shows (spec §5.6), at its seat at most 220 wide (on desktop 280, R44; in the strip as
 * wide as its text, up to the room's, as the bar before Task 10c was, on desktop up to 280 there too, R49). A strip
 * shows two bubbles at most (§5.6), as many as its height holds (Task 4b), 2 px apart. Its form (padding, name line,
 * tail) and its line's type at each scale are coachRooms' BUBBLE and BUBBLE_TYPE.
 */
const LIFE_MS = 6000;
const ROWS = 2;
/**
 * The line model's character widths away from a seat (heightOf; Task 10c fix round 2), so it never counts a real
 * refusal line narrower than Chromium lays it out: hand 1's 24 refusal lines and the cast's names measured in system-ui
 * with board.css's type (the re-review's rereview10c/measure.mjs, rerun in task10c/fix2/widths.txt; the desktop's
 * callout in task10d/widths-callout.txt). A footnote character is at most 6.64 px (hr illegal.mustTrump: 212.6 px for
 * 32), a callout one at most 7.45 (the same line: 238.2), a caption character at most 9.5 (MARA: 38.0 px for 4); rounded
 * up. The beat lines' "…" is wider: those lines run 6.8–8.2 px a footnote character (9.3 in callout), up to 7.6 px over
 * the model, but they are short (13 to 34 characters, at most 250 px), far from any row's edge in the rooms they show
 * in. After an inline name, 6 px (board.css).
 */
const CHAR_W: Record<LessonScale, number> = { phone: 6.7, desktop: 7.5 };
const NAME_W = 9.5;
const NAME_GAP = 6;
/**
 * The least a bubble takes away from its seat (R51): the compact form's one line, its tail at a side, 25.2 (the bar it
 * stands for took 20.2). The declaration moment's band needs as much.
 */
const LEAST = LEAST_ROW;
/**
 * The narrowest a bubble at its seat may be (Task 10d, S3): where its widest doesn't fit beside its plate, it tries
 * narrower in 20-px steps down to this, its line on more rows.
 */
const ANCHOR_MIN: Record<LessonScale, number> = { phone: 100, desktop: 160 };
const ANCHOR_STEP = 20;
/** The declaration moment's bubble (board.css `.board-moment__bubble`): 24 tall at its seat's bubble spot. */
const MOMENT_H = 24;
/** The goal's densities, least first. */
const DENSITY_ORDER = ['tight', 'short', 'compact', 'roomy'] as const;
/** Which seats keep their bubble at the seat when two would meet (R19): my partner first, then the opponents, me last. */
const ANCHOR_ORDER: readonly SeatPosition[] = ['partner', 'left', 'right', 'me'];

type Box = { x0: number; x1: number; y0: number; y1: number };
const meets = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const boxOf = (r: Rect): Box => ({ x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.h });
/** A mini's flight (spring.ui settles in about its visual duration), then its points beside its slot (spec §5.8). */
const FLY_MS = spring.ui.visualDuration * 1000;
const POINTS_MS = 700;
/** The grid: compact (4 × 12 + 3 × 2 tall) on phones, the large one (4 × 19 + 3 × 3) on desktop where its tray holds it (S1). */
type DeckSize = 'compact' | 'large';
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
 * - the deck in the deck room (`guide-deck`, `data-count`), one object on its opaque tray with Exit (`coach-exit`, R76):
 *   each card added flies in from the trick's centre as a mini and shows its points for 700 ms (under reduced motion its
 *   slot fades in).
 * The region takes no taps; only the goal's controls and Exit do. The bubbles are for the eye: the page's live region
 * says each one. Who speaks where goes to the seats through `onVoices` (Task 10c): a seat whose bubble shows in the strip
 * or the goal room is `speaking` (its plate's cue, M4a), and one whose bid bubble shows anywhere while bidding (Task 11.7c,
 * editor 8: one voice a moment), or in play at its seat over its bid chip (M2), is `hushed` (the chip fades out while it
 * shows, and back in as it leaves).
 */
export function CoachLayer({ coach, model, targets, layout, where, docked, moment, phone, reduced, onVoices }: CoachLayerProps) {
    const root = useRef<HTMLDivElement>(null);
    const sheet = useDockedSheet(docked, root, layout);
    // the bela prompt and the challenge banner while they show (Task 10f): the rooms and the bubbles keep off them
    const panels = useBoardPanels(root, layout);
    const at: LessonAt = docked ? 'result' : where;
    // desktop or phone (S1, R44): the deck's grid, the goal's title, a bubble's width and type
    const scale = lessonScale(layout);
    // what the deck shows in its room (R76: the tray's forms)
    const kit = deckKit(layout);
    // up to ~12 ms at the smallest windows (~40 with a panel up): once per layout, moment, sheet and panel. Where the lesson
    // takes a seat, the goal keeps off its fan where a room as tall is left (R68); the rooms without that preference are
    // R71's second choice, where a line the fan-free rooms would cut reads whole over the fan (on its backing)
    // (fix round 3) the fan-free rooms keep off the declaration moment's bubbles too, as at 68d7415: its band there holds the
    // coach's line where the rooms without them leave none (667×323 at zvanja); the rooms over the fan keep the deck off them
    // only, R71's second choice where the line reads whole only there (800×300)
    // (Task 11.7c) the goal keeps 8 px off the seats' plates and chips as drawn (R75)
    const offFans = useMemo(() => coachRooms(layout, at, sheet, panels.deck.length ? [...panels.all, ...panels.deck] : panels.all, { plates: panels.plates, seats: panels.seats }), [layout, at, sheet, panels]);
    // (final review I1) the rooms over the fan and the bubbles' own are worked out only where the goal's rooms leave a line
    // cut, each about as dear as the goal's (on a slow phone held sideways, a long task as the declaration moment's bubbles
    // come): once per layout, moment, sheet and panels, when first asked for. Null where they are the goal's
    const overFans = useLazy(() => (offFans.covers ? coachRooms(layout, at, sheet, panels.all, { offFans: false, deckPanels: panels.deck, plates: panels.plates, seats: panels.seats }) : null), [offFans, layout, at, sheet, panels]);
    // R75 binds the goal alone, the bubbles keep R71: a line the goal's rooms cut may take the goal's place (R19) in the
    // rooms as the deck's rules have them, over the seat the lesson takes (R34), as before (667×323 in play, 851×329 at the
    // result). Where nothing is laid out (jsdom) they are the goal's
    const theirs = useLazy(() => (panels.plates ? coachRooms(layout, at, sheet, panels.deck.length ? [...panels.all, ...panels.deck] : panels.all, { bubbles: true }) : null), [layout, at, sheet, panels]);
    const blocked = useMemo(() => lessonObstacles(layout, at, sheet, panels.all), [layout, at, sheet, panels]);
    const shown = useShownBubbles(coach.bubbles);
    // the seats whose bubble stays at the seat, and where by its plate (Task 10d, S3): off a phone, not a seat the lesson
    // takes, and off what the lesson leaves alone but its own seat, the goal room, the deck room and the seats before it in
    // ANCHOR_ORDER (R19, R33), from the layout and the moment alone
    const seatKey = model.seats.map((seat) => `${seat.id}:${seat.position}:${seat.isMe}`).join();
    const bubbleBlocked = useMemo(() => bubbleObstacles(layout, at, sheet, panels.all), [layout, at, sheet, panels]);
    // a room by its speaker (S3) in play, where the board is laid out: off the seats as it draws them (plates, chips,
    // declared cards, timer bars) and every fan, not coachSpot's reserve for them (item 8: Mara's beat at 812×375 in the
    // felt under her plate, before the goal's empty room)
    const nearBlocked = useMemo(() => (at === 'play' && panels.plates ? [...bubbleBlocked.filter((b) => b.of === undefined), ...[...panels.plates, ...(panels.seats ?? [])].map(boxOf)] : blocked), [at, panels, bubbleBlocked, blocked]);
    // the seats' fans, each back where the board puts it (board coordinates): lesson text drawn over one gets a backing
    // (Task 10f). The rooms keep off the trick and my hand; a fan is the card the lesson may sit over, on the seat's place
    // Rulings 87 and 89 let it take (a trick still in the model at the result is swept, not drawn)
    const cards = useMemo(() => Object.entries(targets.cards).filter(([key]) => key.startsWith('back:')).map(([, card]) => boundsOf(card)), [targets]);
    const anchorsOff = useMemo(
        () => anchorSeats(model, targets, layout, offFans, bubbleBlocked),
        // the seats' places, not the model's every change
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [seatKey, layout, offFans, bubbleBlocked],
    );
    const seatOf = (bubble: CoachBubble) => model.seats.find((seat) => seat.id === bubble.seat);
    /**
     * The goal, the bubbles at their seats, by their speakers and away from them, in `rooms` with these `anchors` (see
     * below); and whether every bubble shown reads whole there (R71: no ellipsis, no name cut, no more rows than its place
     * holds).
     */
    const layOut = (rooms: LessonRooms, anchors: Map<SeatPosition, Anchor>) => {
        // the goal line where its room has any (667×323's result has none), stepping aside for the declaration moment
        const goal = coach.goal != null && !moment && rooms.goal.w > 0;
        // R18: the goal's density by its room; it takes its density's height from the room's top where no strip is under it
        const roomDensity = goalDensity(rooms.goal.h, scale);
        const goalH = rooms.strip ? rooms.goal.h : Math.min(rooms.goal.h, goalHeights(scale)[roomDensity]);
        const goalBox = boxOf({ ...rooms.goal, h: goalH });
        // the goal room and, upright, the strip under it; what upright keeps between the goal block and the bubbles (C1)
        const stack = rooms.strip ? rooms.strip.y + rooms.strip.h - rooms.goal.y : rooms.goal.h;
        const gap = layout.kind === 'portrait' ? UNDER_GOAL : 0;
        // the goal's density, ranked, once bubbles under it take `used` (R54: it gives up no more than they need; R74, R94:
        // down to the short density with its title at callout, before a bubble takes its place)
        const shownFor = (used: number) => Math.max(Math.min(goalH, CALLOUT_SHORT), Math.min(goalH, stack - gap - used));
        const rankAfter = (used: number) => DENSITY_ORDER.indexOf(goalDensity(shownFor(used), scale));

        // Stipe's handover while someone else bids (I3, M4b): where no anchor holds my seat's bubble at its tallest, the first
        // that its own line holds, stacked, else compact (the same R33 check)
        const anchorOf = (bubble: CoachBubble): Anchor | undefined => {
            const seat = seatOf(bubble);
            if (!seat) return undefined;
            const kept = anchors.get(seat.position);
            if (!seat.isMe || at !== 'bidding' || layout.kind === 'portrait' || seat.position === rooms.covers) return kept;
            // (and where its own line holds it wider than the tallest line's anchor: editor 6, one row at 812×375)
            const taken = [boxOf(rooms.goal), boxOf(rooms.deck), ...[...anchors.entries()].filter(([position]) => position !== seat.position).map(([, one]) => one.box)];
            for (const form of ['stacked', 'compact'] as const) {
                const found = anchorsOf(seat, model, targets, layout, { text: bubble.line, name: bubble.name, form }).find((one) => fitsAt(one, seat.position, taken, bubbleBlocked, layout));
                if (found && (!kept || found.spot.maxWidth > kept.spot.maxWidth)) return { ...found, form };
            }
            return kept;
        };
        const inStrip = (bubble: CoachBubble) => moment || !anchorOf(bubble);
        const atSeats = shown.filter((bubble) => !inStrip(bubble));
        const stripped = shown.filter((bubble) => inStrip(bubble)).reverse();
        // where the others show, newest on top (R48, R51). Off upright phones and the declaration moment, each first in a
        // free room by its speaker's plate (Task 10d, S3: the free room nearest the speaker before the goal room; the oldest
        // first, so a newer bubble never moves an older one), where one holds it whole. The rest: the first place below that
        // holds the newest of them whole, its line on as many rows as it needs, the place growing past its bottom only into
        // free felt (6 px off everything, the goal, the deck room and the other bubbles too). In each, the stacked form (the
        // name over the line) where it fits, else the compact one (the name inline, as the bar had it), the compact one too
        // where only it shows two. Upright the strip, 8 px under the goal block; else under the goal line in the goal room
        // (upright 8 px under it too, C1); then the goal's place (R19, the last resort: the bubble replaces the goal line while
        // it shows, an opacity cross-fade; upright the goal room and the strip together). Where no place holds it whole, the
        // last one shows it compact, its clamp the guard. Where the goal room is empty, none shows but at its seat or by its
        // speaker. While the declaration moment is up the goal steps aside: its bubbles take the goal's place too, clear of the
        // moment's (no growing there: the moment's bubbles aren't in `blocked`)
        const atSeatBoxes = atSeats.map((bubble) => anchorOf(bubble)!.box);
        const isFree = (box: Box, others: Box[]) => box.y1 <= layout.board.h - EDGE && !others.some((one) => meets(box, { x0: one.x0 - CLEAR, x1: one.x1 + CLEAR, y0: one.y0 - CLEAR, y1: one.y1 + CLEAR }));
        const tailOf = (bubble: CoachBubble, room: Rect, side: boolean) => {
            const seat = seatOf(bubble);
            return seat ? tailToward(seat, targets, layout, room, side) : 'up';
        };
        const near: Away[] = [];
        let rest = stripped;
        if (!moment && layout.kind !== 'portrait') {
            const left: CoachBubble[] = [];
            for (const bubble of [...stripped].reverse()) {
                const seat = seatOf(bubble);
                // off every lesson box placed so far, in one pass (I2): the whole goal room (where the other bubbles go), the
                // deck room, the bubbles at their seats and the rooms by the speakers before it
                const taken = [boxOf(rooms.goal), ...(rooms.strip ? [boxOf(rooms.strip)] : []), ...atSeatBoxes, ...near.map((one) => boxOf(one.room))];
                const room = seat ? nearRoom(seat, targets, layout, [...nearBlocked, boxOf(rooms.deck), ...taken]) : null;
                const one = room && placeAway([bubble], [{ room, replaces: false, grows: false }], { scale, tailOf, free: () => false }, false);
                // (where its line reads whole there, by the widths the browser sets: R71, 812×375's foulFound)
                if (one && readsWhole(bubble, one, scale)) near.push(one);
                else left.unshift(bubble);
            }
            // newest first, as `stripped`
            rest = left;
        }
        const places: Place[] = [];
        if (moment) {
            const band = clearOfMoment(rooms.strip ? { ...rooms.goal, h: rooms.strip.y + rooms.strip.h - rooms.goal.y } : rooms.goal, model, targets, layout);
            if (band) places.push({ room: band, replaces: false, grows: false });
        } else if (rooms.strip) {
            // the strip, 8 px under the goal (C1), growing past its bottom into free felt; then as much of the goal room and
            // the strip as the goal at its least leaves (R54, R74), the goal giving up only what the bubbles shown need (`yields`)
            const least = CALLOUT_SHORT;
            places.push({ room: { ...rooms.strip, y: rooms.strip.y + gap, h: rooms.strip.h - gap }, replaces: false, grows: true });
            places.push({ room: { ...rooms.strip, y: rooms.goal.y + least + gap, h: stack - least - gap }, replaces: false, grows: false, yields: rankAfter });
            places.push({ room: { ...rooms.goal, h: stack }, replaces: goal, grows: true });
        } else if (goal) {
            // under the goal line (upright 8 px down, C1), growing past the goal room's bottom into free felt; then (R54, R55: a
            // goal that shrinks beats one that steps aside) the goal giving up room down to its least as the bubbles need:
            // upright, and on desktop where its room is wide enough for its sub-line on one row (SUB_W); sideways it keeps its
            // own (R56: whole wherever it was)
            const under = rooms.goal.h - goalH - gap;
            if (under > 0) places.push({ room: { ...rooms.goal, y: rooms.goal.y + goalH + gap, h: under }, replaces: false, grows: true });
            const least = Math.min(goalH, CALLOUT_SHORT);
            if ((layout.kind === 'portrait' || (scale === 'desktop' && rooms.goal.w >= SUB_W)) && least < goalH) {
                places.push({ room: { ...rooms.goal, y: rooms.goal.y + least + gap, h: rooms.goal.h - least - gap }, replaces: false, grows: false, yields: rankAfter });
            }
            places.push({ room: rooms.goal, replaces: true, grows: true });
        } else {
            places.push({ room: rooms.goal, replaces: false, grows: true });
        }
        const nearBoxes = near.map((one) => boxOf(one.room));
        const placedAway = placeAway(rest, places.filter((place) => place.room.w > 0 && place.room.h > 0), {
            scale,
            tailOf,
            free: (box, replaces) => isFree(box, [...blocked, boxOf(rooms.deck), ...(goal && !replaces ? [goalBox] : []), ...atSeatBoxes, ...nearBoxes]),
        });
        // where the goal yields, it gives up only what the bubbles under it need, never below its least (R54); its density
        // follows. A grown place stays grown (N1), the goal whole over it
        const goalShown = placedAway?.yields ? shownFor(placedAway.used) : goalH;
        const shrunk = goalShown < goalH;
        const away = placedAway?.yields
            ? { ...placedAway, room: { ...placedAway.room, y: rooms.goal.y + goalShown + gap, h: stack - goalShown - gap } }
            : placedAway;
        const awayBubbles = away?.bubbles ?? [];
        const replaced = goal && away !== null && away.replaces;

        // R71: the newest of the bubbles away shows, and every one shown reads whole where it is, by the widths the browser
        // sets (the line model's last resort counts every character at its widest)
        const whole = (rest.length === 0 || away !== null) && [...near, ...(away ? [away] : [])].every((one) => one.bubbles.every((bubble) => readsWhole(bubble, one, scale)));
        return { rooms, goal, roomDensity, anchorOf, atSeats, near, away, awayBubbles, replaced, goalShown, shrunk, whole };
    };
    // R71: the fan-free rooms where every bubble shown reads whole there, else the rooms over the ruled fan where it reads
    // whole there, else the fan-free ones
    const off = layOut(offFans, anchorsOff);
    const overRooms = off.whole ? null : overFans();
    const over = overRooms && layOut(overRooms, anchorSeats(model, targets, layout, overRooms, bubbleBlocked));
    const fans = over?.whole ? over : off;
    // (then the bubbles' own rooms, where they read whole there and no goal shows in them: it steps aside for them, R19, or
    // there is none at the moment; and where they meet no plate drawn but those of the seat they take, R34: editor 15)
    const ownRooms = fans.whole ? null : theirs();
    const own = ownRooms && layOut(ownRooms, anchorSeats(model, targets, layout, ownRooms, bubbleBlocked));
    const taken = blocked.filter((b) => b.of !== undefined && b.of === own?.rooms.covers);
    const clear = own && [...own.near, ...(own.away ? [own.away] : [])].every(({ room }) => !(panels.plates ?? []).some((plate) => meets(boxOf(room), boxOf(plate)) && !taken.some((b) => meets(boxOf(plate), b))));
    const { rooms, goal, roomDensity, anchorOf, atSeats, near, away, awayBubbles, replaced, goalShown, shrunk } = own?.whole && (own.replaced || !own.goal) && clear ? own : fans;

    // how many of them the strip holds, as it measured them there (Task 4b), tried afresh for other bubbles or another room
    const [fit, setFit] = useState<Fit | null>(null);
    const sig = away ? `${away.form}:${fitSig(awayBubbles, away.room)}` : '';
    const n = Math.min(ROWS, awayBubbles.length, fit?.sig === sig ? fit.n : ROWS);

    // who speaks where (Task 10c), for the seats: away from their seat, the bubbles by their speaker and those the strip
    // shows (M4a); at its seat, a bubble at its tallest over its own bid chip (M2). Said once per change, so the board
    // renders once more, never again
    const speaking = [...new Set([...near.flatMap((one) => one.bubbles), ...awayBubbles.slice(0, n)].map((bubble) => bubble.seat))];
    // one voice a moment (editor 8): while bidding a seat's bid bubble shown anywhere hushes its bid chip, which fades back
    // in as the bubble leaves; in play (the caller's chip) only a bubble at its seat over it (M2)
    const bidding = at === 'bidding' || at === 'myBid';
    const hushed = model.seats.filter((seat) => seat.bid !== null && (bidding
        ? speaking.includes(seat.id) || atSeats.some((bubble) => bubble.seat === seat.id)
        : atSeats.some((bubble) => bubble.seat === seat.id && meets(anchorOf(bubble)!.box, bidChipBox(seat, model, targets, layout))))).map((seat) => seat.id);
    const voices = `${speaking.join()}|${hushed.join()}`;
    useLayoutEffect(() => {
        onVoices?.(speaking.length || hushed.length ? { speaking, hushed } : QUIET);
        // its value is `voices`'
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [voices, onVoices]);
    useLayoutEffect(() => () => onVoices?.(QUIET), [onVoices]);
    const teamOf = (bubble: CoachBubble) => seatOf(bubble)?.team ?? null;
    const tray = deckForm(rooms.deck, kit);
    const calloutShort = shrunk && goalShown < goalHeights(scale).short - 0.01;
    // R73: the strip keyed by its place and the time it came there (fix round 1): a strip that moves, or comes again where
    // one is still leaving, is a new one; a bubble that comes to a strip in place enters it, its older bubbles kept
    const placeNow = away ? placeKey(away) : null;
    const strips = useRef({ place: null as string | null, gen: 0 });
    if (strips.current.place !== placeNow) strips.current = { place: placeNow, gen: strips.current.gen + (placeNow === null ? 0 : 1) };
    // and a bubble a strip shows is drawn once (fix round 1): where a strip that moves (a new place or form: R51's compact
    // where a second bubble comes, the goal yielding) still holds it as it leaves, that copy goes at once and the new
    // strip shows it at once, in its new row; only the bubbles that leave fade, where they were (R73)
    const liveKeys = [...near.flatMap((one) => one.bubbles), ...awayBubbles.slice(0, n)].map((bubble) => bubble.key).join('\n');
    const live = useMemo<ReadonlySet<string>>(() => new Set(liveKeys ? liveKeys.split('\n') : []), [liveKeys]);
    const shownBefore = useRef<ReadonlySet<string>>(NONE_LIVE);
    useLayoutEffect(() => {
        shownBefore.current = live;
    }, [live]);
    // upright at the result, the goal's block in the band over the docked sheet (editor 9): while no bubble shows in its
    // strip the goal sits at the block's bottom, 12 px over the sheet, by Challenge; a bubble there lifts it back to its
    // room's top, spring.ui (the strip under the goal as ever: R73, R78). Under reduced motion it moves by no transform: the
    // goal is keyed by where it is, so it fades out there and in where it goes (tokens.ts' fade; fix round 1)
    const sinks = at === 'result' && layout.kind === 'portrait' && rooms.strip !== null && sheet !== undefined && Math.abs(rooms.strip.y + rooms.strip.h + SHEET_GAP - sheet.y) < 0.5;
    const drop = sinks && !away ? rooms.strip!.y + rooms.strip!.h - rooms.goal.y - goalShown : 0;
    // a goal the coach has now that no room holds (R37's 667×323 at the result): none is drawn, and the layer says so for
    // fit-check (final review I3, ledger C1). The goal stepping aside for the declaration moment is not missing
    const missing = coach.goal != null && !moment && rooms.goal.w <= 0;

    return (
        <div ref={root} className="board-region board-coach board-lesson" data-scale={scale} data-goal={missing ? 'none' : undefined}>
            <AnimatePresence>
                {goal && (
                    // a goal that gives way to a bubble under it cross-fades into its smaller self and back (R55)
                    // under its short density's height (R74, R94) still the short density, its title at callout
                    // (under reduced motion its lift off the sheet is a cross-fade too: keyed by where it is)
                    <Goal key={`${shrunk ? 'goal:shrunk' : 'goal'}${reduced && drop ? ':sunk' : ''}`} room={{ ...rooms.goal, y: rooms.goal.y + drop, h: goalShown }} density={!shrunk ? roomDensity : calloutShort ? 'short' : goalDensity(goalShown, scale)}
                        least={calloutShort ? 'callout' : undefined} onStrip={rooms.strip !== null} moves={sinks} replaced={replaced} reduced={reduced} cards={cards} overPlate={rooms.goalCut === true}>
                        {coach.goal}
                    </Goal>
                )}
            </AnimatePresence>
            <div aria-hidden="true">
                <LiveBubbles.Provider value={live}>
                    <AnimatePresence>
                        {atSeats.map((bubble) => {
                            const seat = seatOf(bubble)!;
                            return <SeatBubble key={bubble.key} bubble={bubble} seat={seat} anchor={anchorOf(bubble)!} scale={scale} reduced={reduced} />;
                        })}
                    </AnimatePresence>
                    <AnimatePresence>
                        {/* R73: a strip leaves with the room it had (keyed by it): a leaving bubble is never laid out again */}
                        {near.map((one) => (
                            <Strip key={`near:${one.bubbles[0].key}:${placeKey(one)}`} room={one.room} form={one.form} fallback near bubbles={one.bubbles} n={1} sig="" onFit={noFit}
                                teamOf={teamOf} tailOf={(bubble) => one.tails.get(bubble.key) ?? 'up'} scale={scale} reduced={reduced} shown={shownBefore.current} />
                        ))}
                    </AnimatePresence>
                    <AnimatePresence>
                        {away && (
                            <Strip key={`strip:${placeNow}:${strips.current.gen}`} room={away.room} form={away.form} fallback={rooms.strip === null} bubbles={awayBubbles} n={n} sig={sig} onFit={setFit}
                                teamOf={teamOf} tailOf={(bubble) => away.tails.get(bubble.key) ?? 'up'} scale={scale} reduced={reduced} shown={shownBefore.current} />
                        )}
                    </AnimatePresence>
                </LiveBubbles.Provider>
            </div>
            {(coach.deck || coach.exit) && (
                // the deck is one object (R76): its grid, its counter and Exit on one opaque tray, wherever its room shows
                // the counter; Exit alone has none
                <div className="board-lesson__deck" data-tray={(coach.deck && tray.tray) || undefined} data-narrow={rooms.deck.w < EXIT_W || undefined}
                    style={{ left: rooms.deck.x, top: rooms.deck.y, width: rooms.deck.w, height: rooms.deck.h, ...(tray.trayTop ? { '--tray-top': `${tray.trayTop}px` } : {}) }}>
                    {coach.deck && <LessonDeck deck={coach.deck} room={rooms.deck} kit={kit} layout={layout} reduced={reduced} />}
                    {coach.exit && <Exit exit={coach.exit} phone={phone} width={rooms.deck.w} />}
                </div>
            )}
        </div>
    );
}

/** A strip by its speaker holds one bubble, as the model placed it: nothing to re-measure. */
const noFit = () => {};
/**
 * A value worked out at most once for the same `deps`, as useMemo's, and only when a render first asks for it (final
 * review I1: rooms a render may not need). For pure work only: the same deps give the same value.
 */
function useLazy<T>(make: () => T, deps: DependencyList): () => T {
    // (a cell per deps; `make` reads nothing but them)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const cell = useMemo(() => ({ made: false, value: undefined as T }), deps);
    return () => {
        if (!cell.made) {
            cell.value = make();
            cell.made = true;
        }
        return cell.value;
    };
}
/**
 * A strip's place (R73): where it is, how wide and in which form. A new place is a new strip; the one before leaves with
 * its bubbles where they were, as they were laid out. The away strip is keyed by it and the time it came there, so a
 * strip that comes again where one is still leaving is never that one (the learn-beat shot at 375×812, where Mara's line
 * came where her last one had gone), and a newer bubble enters a strip in place (fix round 1: no remount, no ghost).
 */
const placeKey = ({ room, form }: { room: Rect; form: Form }) => `${room.x},${room.y},${room.w},${form}`;
/**
 * The keys of the bubbles the strips show now (fix round 1): a copy of one still in a strip on its way out, or leaving
 * its strip, is drawn no more (Bubble), so no line shows twice, one copy fading over the other.
 */
const LiveBubbles = createContext<ReadonlySet<string>>(new Set());
const NONE_LIVE: ReadonlySet<string> = new Set();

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
 * 4c), no longer `coach-goal`. Its title steps down a type size till its first line reads whole (R74, `data-step`); where
 * its title or sub-line is cut even so (an ellipsis, the last resort), `tight` leaves the sub-line out, or it outgrows its
 * box (spills), it says so: `data-truncated`, for fit-check; and where its room meets a plate or chip (`overPlate`, final
 * review I3), `data-truncated="plate"`. Its text never draws outside its box (final review item 8): a short goal whose
 * lines run out of it steps down to tight (its sub-line left out, marked), and one that still outgrows it is clipped
 * there (`data-clip`, marked too).
 */
function Goal({ room, density, least = 'display', onStrip, moves = false, replaced, reduced, cards, overPlate = false, children }: {
    room: Rect;
    density: ReturnType<typeof goalDensity>;
    /**
     * The largest type its title may take (R74's first step): `callout` where the goal gives a bubble under it more than
     * its density leaves.
     */
    least?: TitleStep;
    onStrip: boolean;
    /**
     * Its place may move as bubbles come and go (editor 9): it goes there by spring.ui, never by a jump; under reduced
     * motion by no transform at all (CoachLayer keys it by its place: it cross-fades).
     */
    moves?: boolean;
    replaced: boolean;
    reduced: boolean;
    /** The fans' backs' boxes (board coordinates): a line of the goal over one gets a backing (Task 10f, useBackings). */
    cards: readonly Box[];
    /** Its room meets a plate or chip as drawn (coachRooms' `goalCut`): a marked cut whatever its lines measure. */
    overPlate?: boolean;
    children: ReactNode;
}) {
    const present = useIsPresent();
    const box = useRef<HTMLDivElement>(null);
    const [truncated, setTruncated] = useState(false);
    // (item 8) its lines outgrow its box after every step: clipped at its box
    const [clipped, setClipped] = useState(false);
    // R74: the title's first step, display where the density is roomy, else title, or the least it may take
    const start = Math.max(density === 'roomy' ? 0 : 1, TITLE_STEPS.indexOf(least));
    // the title's step, and (item 8) whether a short goal left its sub-line out: it shows tight
    const [fit, setFit] = useState({ key: '', step: start, drop: false });
    const step = Math.max(fit.step, start);
    const shown = density === 'short' && fit.drop ? 'tight' : density;
    const tight = shown === 'tight';
    const tightNow = useRef(tight);
    tightNow.current = tight;
    const now = useRef({ fit, start, density });
    now.current = { fit, start, density };
    const fonts = useRef(0);
    const [backings, back] = useBackings(cards);
    // the mark and the backings follow the layout as it is now (each bails out when nothing changed, so it never loops).
    // R74 first: for this text in this box (and these fonts) its title steps down from `start` while its first line is
    // cut, one step a render (each in a layout effect, before the browser paints), to two rows at callout at the least
    const measure = useCallback(() => {
        const frame = box.current;
        if (!frame) return;
        const { fit: was, start: from, density: given } = now.current;
        const key = `${from}|${frame.clientWidth}|${fonts.current}|${frame.textContent ?? ''}`;
        if (was.key !== key) {
            setFit({ key, step: from, drop: false });
            return;
        }
        const parts = [...frame.querySelectorAll<HTMLElement>('.board-goal__title, .board-goal__sub')];
        const cut = (part: HTMLElement) => part.scrollWidth > part.clientWidth + 0.5 || part.scrollHeight > part.clientHeight + 0.5;
        const title = parts.find((part) => part.classList.contains('board-goal__title'));
        if (title && cut(title) && Math.max(was.step, from) < TITLE_STEPS.length - 1) {
            setFit({ key, step: Math.max(was.step, from) + 1, drop: was.drop });
            return;
        }
        // (item 8) a short goal whose lines run out of its box (its title on two rows at callout: 851×329's challenge, hr
        // 667×323's followSuit) leaves its sub-line out, tight's marked cut, before anything is clipped
        const over = spills(frame);
        if (over && given === 'short' && !was.drop) {
            setFit({ ...was, drop: true });
            return;
        }
        const dropped = tightNow.current && parts.some((part) => part.classList.contains('board-goal__sub'));
        setTruncated(dropped || parts.some(cut) || over);
        setClipped(over);
        back(frame, GOAL_TEXT);
    }, [back]);
    // after every render (the goal, its density, its room), the goal's own content observed for what comes after
    const observer = useRef<ResizeObserver | null>(null);
    useLayoutEffect(() => {
        measure();
        const content = box.current?.querySelector('.board-goal');
        if (content) observer.current?.observe(content);
    });
    // and after it: when the fonts finish loading (the pixel face swaps in late and changes the title's width, Task 4b: its
    // step is found afresh, R74), and when the goal's box or content resizes, with no render to measure it
    useEffect(() => {
        const frame = box.current;
        const faces = typeof document !== 'undefined' ? (document as Document & { fonts?: FontFaceSet }).fonts : undefined;
        let live = true;
        const loaded = () => {
            fonts.current += 1;
            measure();
        };
        faces?.addEventListener?.('loadingdone', loaded);
        faces?.ready?.then(() => {
            if (live) loaded();
        });
        if (frame && typeof ResizeObserver !== 'undefined') {
            observer.current = new ResizeObserver(() => measure());
            observer.current.observe(frame);
            const content = frame.querySelector('.board-goal');
            if (content) observer.current.observe(content);
        }
        return () => {
            live = false;
            faces?.removeEventListener?.('loadingdone', loaded);
            observer.current?.disconnect();
            observer.current = null;
        };
    }, [measure]);
    return (
        <m.div
            ref={box}
            data-testid={present ? 'coach-goal' : undefined}
            data-density={shown}
            data-step={TITLE_STEPS[step]}
            data-truncated={overPlate ? 'plate' : truncated || undefined}
            data-clip={clipped || undefined}
            data-strip={onStrip || undefined}
            data-replaced={replaced || undefined}
            aria-hidden={replaced || !present || undefined}
            inert={replaced || !present || undefined}
            className="board-lesson__goal"
            style={{ left: room.x, top: room.y, width: room.w, height: room.h }}
            {...appear(reduced)}
            // (a move of its place, as an upright goal's over its strip: spring.ui; under reduced motion none, it cross-fades)
            layout={moves && !reduced ? 'position' : undefined}
            // upright, where it gives way to a bubble under it and back, a cross-fade of spring.ui (R55; reduced, the fade)
            transition={reduced ? fade : onStrip ? spring.ui : spring.quick}
            animate={{ opacity: replaced ? 0 : 1 }}
        >
            <Backings rects={backings} />
            {children}
        </m.div>
    );
}

/** The goal's lines (as LearnPage builds them, coach.ts): its title, its sub-line and "Zašto?". */
const GOAL_TEXT = '.board-goal__title, .board-goal__sub, .board-goal__why';
/**
 * The goal's title by type step (R74, board.css `data-step`): display (the roomy density's), title (the others'),
 * callout, each on one line, never wrapping at display; then two rows at callout (`wrap`); only then its cut (marked).
 */
const TITLE_STEPS = ['display', 'title', 'callout', 'wrap'] as const;
type TitleStep = (typeof TITLE_STEPS)[number];
/**
 * The goal at its least where a bubble under it needs more than its density leaves (R74, R94): the short density with
 * its title at callout (15 × 1.05), the row as tall as "Zašto?" (18.2), 2 px, the sub-line (18.2).
 */
const CALLOUT_SHORT = 18.2 + 2 + 18.2;
/** A backing reaches 3 px past its line's text each side, and 2 px over and under it (an underline under the line). */
const BACKING = { x: 3, y: 2 };

/**
 * Lesson text over a card (Task 10f): Rulings 87 and 89 let the lesson take a seat's place, and there its pale text runs
 * over the fan's backs, their light pattern and white edge, where it hardly reads (667×323's "Zašto?"). Each line of a
 * frame's text (its text's own boxes, a Range's: not the element's, so a full-width line's empty ends don't count) that
 * meets a back's box where the board puts it (`cards`, board coordinates) gets an ink backing behind it, in the frame's
 * coordinates; a line over the felt alone gets none. `back(frame, parts)` reads them (in the frame's measure: after each
 * render, and when its fonts or box change); the same backings again change nothing.
 */
function useBackings(cards: readonly Box[]): [readonly Rect[], (frame: HTMLElement, parts: string) => void] {
    const [rects, setRects] = useState<readonly Rect[]>(NO_BACKINGS);
    const cardsNow = useRef(cards);
    cardsNow.current = cards;
    const back = useCallback((frame: HTMLElement, parts: string) => {
        const found = backingsIn(frame, parts, cardsNow.current);
        const key = (list: readonly Rect[]) => list.map((r) => [r.x, r.y, r.w, r.h].map((n) => n.toFixed(1)).join()).join('|');
        setRects((was) => (key(was) === key(found) ? was : found.length ? found : NO_BACKINGS));
    }, []);
    return [rects, back];
}
const NO_BACKINGS: readonly Rect[] = [];

/** The lines of `parts` in `frame` that meet a card's box (see useBackings), in the frame's coordinates. */
function backingsIn(frame: HTMLElement, parts: string, cards: readonly Box[]): Rect[] {
    const area = frame.closest('.board-area');
    if (!area || !cards.length || typeof document.createRange !== 'function') return [];
    const board = area.getBoundingClientRect();
    const own = frame.getBoundingClientRect();
    const out: Rect[] = [];
    for (const part of frame.querySelectorAll<HTMLElement>(parts)) {
        const texts = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
        for (let node = texts.nextNode(); node; node = texts.nextNode()) {
            if (!node.textContent?.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            // jsdom lays nothing out: no boxes there
            if (typeof range.getClientRects !== 'function') continue;
            for (const line of range.getClientRects()) {
                if (line.width < 1 || line.height < 1) continue;
                const drawn = { x0: line.left - board.left, x1: line.right - board.left, y0: line.top - board.top, y1: line.bottom - board.top };
                if (!cards.some((card) => meets(drawn, card))) continue;
                out.push({ x: line.left - own.left - BACKING.x, y: line.top - own.top - BACKING.y, w: line.width + 2 * BACKING.x, h: line.height + 2 * BACKING.y });
            }
        }
    }
    return out;
}

/** The backings behind a frame's text (useBackings): ink, under its text and over the cards (board.css). */
function Backings({ rects }: { rects: readonly Rect[] }) {
    return rects.map((r) => <span key={`${r.x},${r.y}`} aria-hidden="true" className="board-lesson__backing" style={{ left: r.x, top: r.y, width: r.w, height: r.h }} />);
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
 * A bubble at its seat (Task 10d, S3): where by its plate (`at`: where bubbleSpot puts it, `below` the others' plates and
 * `above` mine; else the other way; else `toward` the felt's middle beside it; else `away` beside it), its spot as
 * bubbleSpot's (its corner, its translate, its width), the corner or edge its tail is at, facing the plate, and its box
 * at its tallest.
 */
interface Anchor {
    at: 'below' | 'above' | 'toward' | 'away';
    spot: { left: number; top: number; transform?: string; maxWidth: number };
    side: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'left' | 'right';
    box: Box;
    /** Set where the box is its own line's (I3): stacked, or compact (the name inline before the line). */
    form?: Form;
}

/**
 * The seats whose bubble stays at its seat, and where (R19, R33; Task 10d, S3): off a phone, not the seat the lesson
 * takes, the first of its anchors (anchorsOf, a fixed order) whose box at its tallest is inside the board and off
 * `blocked` but its own seat's column (a seat's bubble may cover its own plate, chips and declared cards, never another
 * seat, its own fan, the trick, my hand, the HUD, a pile or the sheet: Task 4c), the goal room, the deck room and every
 * seat kept before it in ANCHOR_ORDER. Each other seat speaks away from it. From the layout, the moment and the rooms
 * alone, so a seat doesn't hop as lines come.
 */
function anchorSeats(model: BoardModel, targets: Targets, layout: Layout, rooms: ReturnType<typeof coachRooms>, blocked: (Box & { of?: SeatPosition })[]): Map<SeatPosition, Anchor> {
    const kept = new Map<SeatPosition, Anchor>();
    if (layout.kind === 'portrait') return kept;
    const taken = [boxOf(rooms.goal), boxOf(rooms.deck)];
    for (const position of ANCHOR_ORDER) {
        const seat = model.seats.find((one) => one.position === position);
        if (!seat || position === rooms.covers) continue;
        const anchor = anchorsOf(seat, model, targets, layout).find((one) => fitsAt(one, position, taken, blocked, layout));
        if (!anchor) continue;
        kept.set(position, anchor);
        taken.push(anchor.box);
    }
    return kept;
}

/** R33 for an anchor of `position`'s bubble: inside the board, off `taken` and off `blocked` but its own seat's column. */
function fitsAt({ box }: Anchor, position: SeatPosition, taken: Box[], blocked: (Box & { of?: SeatPosition })[], layout: Layout): boolean {
    const { w: W, h: H } = layout.board;
    return box.x0 >= 0 && box.x1 <= W && box.y0 >= 0 && box.y1 <= H
        && !taken.some((one) => meets(box, one)) && !blocked.some((one) => one.of !== position && meets(box, one));
}

/**
 * A seat's anchors by its plate, in their fixed order (Task 10d, S3, the spec's "flips or shifts"): where bubbleSpot
 * puts it (under the others' plates, a timer bar lower on their turn; over mine), then the other way (over theirs, under
 * mine), then beside the plate toward the felt's middle, then beside it away from it. Each at its widest first (220, on
 * desktop 280: R44; where bubbleSpot puts it, as wide as its spot lets it, spotOf), then narrower in 20-px steps down to
 * ANCHOR_MIN, its line on more rows. Its box at its tallest: a line of 60 characters (BUBBLE_TYPE's lineW) wrapped at its
 * width less its sides (and its tail, beside the plate), the name's line, its padding and its tail. The plate is a cast
 * name's (PLATE, as tailToward's); its tail faces it from the side chosen.
 */
function anchorsOf(seat: SeatModel, model: BoardModel, targets: Targets, layout: Layout, said?: { text: string; name: string; form: Form }): Anchor[] {
    const scale = lessonScale(layout);
    const { line, w: widest, lineW: tallestW } = BUBBLE_TYPE[scale];
    // its own line (I3): its text as the browser sets it (the line model where it can't), the name inline when compact;
    // else the widest 60 characters
    const font = scale === 'desktop' ? '400 15px' : '400 13px';
    const lineW = said ? textWidth(said.text, font, said.text.length * CHAR_W[scale]) + (said.form === 'compact' ? nameWidth(said.name) + NAME_GAP : 0) : tallestW;
    const nameRow = said?.form === 'compact' ? 0 : BUBBLE.name;
    const W = layout.board.w;
    const plate = seatSpot(seat, targets, layout);
    const rightward = !(plate.transform?.includes('translateX(-100%)') ?? false);
    const px0 = rightward ? plate.left : plate.left - PLATE.w;
    const px1 = px0 + PLATE.w;
    const py0 = plate.top;
    const py1 = plate.top + PLATE.h;
    const body = (w: number, beside = false) => BUBBLE.pad + nameRow + line * Math.ceil(lineW / Math.max(1, w - BUBBLE.sides - (beside ? BUBBLE.tail : 0)));
    const widths = (most: number) => {
        const out = [most];
        for (let w = most - ANCHOR_STEP; w >= ANCHOR_MIN[scale]; w -= ANCHOR_STEP) out.push(w);
        return out;
    };
    // its box as wide as its spot, or its own line's on one row and its sides (I3: a bubble is as wide as its text)
    const x = (left: number, w: number, grows: boolean) => {
        const wide = said ? Math.min(w, lineW + BUBBLE.sides + BUBBLE.tail) : w;
        return grows ? { x0: left, x1: left + wide } : { x0: left - wide, x1: left };
    };
    // each side at its widest before any side narrower: by how many steps narrower, then the sides' order
    const out: (Anchor & { step: number })[] = [];
    // where bubbleSpot puts it: under the others' plates (its box from the tail over it to a timer bar under it), over mine;
    // at a side or bottom seat as wide as a bubble, toward the table's middle, while the felt is free (editor 6: not held
    // to its plate's column; fitsAt tries it narrower where it meets something)
    const own = spotOf({ ...seat, current: false }, model, targets, layout, seat.position !== 'partner');
    const ownGrows = !(own.transform?.includes('translateX(-100%)') ?? false);
    const first: Anchor['at'] = seat.isMe ? 'above' : 'below';
    for (const [step, w] of widths(own.maxWidth).entries()) {
        const box = seat.isMe
            ? { ...x(own.left, w, ownGrows), y0: own.top - body(w), y1: own.top + BUBBLE.tail }
            : { ...x(own.left, w, ownGrows), y0: own.top - BUBBLE.tail, y1: own.top + body(w) + BUBBLE.timer };
        out.push({ step, at: first, spot: { ...own, maxWidth: w }, side: sideOf(seat), box });
    }
    // the other way: over the others' plates, its tail under it; under mine, its tail over it
    const room = rightward ? W - EDGE - plate.left : plate.left - EDGE;
    const flip = rightward ? '' : 'translateX(-100%) ';
    for (const [step, w] of widths(Math.min(widest, room)).entries()) {
        if (seat.isMe) {
            out.push({ step, at: 'below', spot: { left: plate.left, top: py1 + BUBBLE.tail, transform: flip || undefined, maxWidth: w }, side: rightward ? 'top-left' : 'top-right',
                box: { ...x(plate.left, w, rightward), y0: py1, y1: py1 + BUBBLE.tail + body(w) } });
        } else {
            out.push({ step, at: 'above', spot: { left: plate.left, top: py0 - BUBBLE.tail, transform: `${flip}translateY(-100%)`, maxWidth: w }, side: rightward ? 'bottom-left' : 'bottom-right',
                box: { ...x(plate.left, w, rightward), y0: py0 - BUBBLE.tail - body(w), y1: py0 } });
        }
    }
    // beside the plate, its tail on the edge facing it, by the plate's middle: toward the felt's middle, then away
    const right = (px0 + px1) / 2 < W / 2;
    for (const [at, toRight] of [['toward', right], ['away', !right]] as const) {
        const edge = toRight ? px1 : px0;
        for (const [step, w] of widths(Math.min(widest, toRight ? W - EDGE - edge : edge - EDGE)).entries()) {
            const top = py0 + BESIDE_DROP;
            out.push({ step, at, spot: { left: edge, top, transform: toRight ? undefined : 'translateX(-100%)', maxWidth: w }, side: toRight ? 'left' : 'right',
                box: { ...x(edge, w, toRight), y0: top, y1: top + body(w, true) } });
        }
    }
    return out
        .filter((one) => one.spot.maxWidth >= Math.min(ANCHOR_MIN[scale], own.maxWidth))
        .map((one, order) => ({ one, order }))
        .sort((a, b) => a.one.step - b.one.step || a.order - b.order)
        .map(({ one }) => ({ at: one.at, spot: one.spot, side: one.side, box: one.box }));
}

/** Beside its plate a bubble's top is 2 px under the plate's, so its tail (8 px down, 6 tall) meets the plate's middle. */
const BESIDE_DROP = 2;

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

/** How many of the strip's bubbles fit it (`n`), as measured for these bubbles in this room (`sig`, fitSig). */
interface Fit {
    sig: string;
    n: number;
}

/** The strip's bubbles in its room: a bubble's text is its key's, so these keys and this room's size decide the fit. */
const fitSig = (bubbles: CoachBubble[], room: Rect) => `${bubbles.map((bubble) => bubble.key).join()}|${room.w}x${room.h}`;

/**
 * The edge of a bubble away from its seat that its tail is on (Task 10c, S3): the one facing its speaker's plate, at the
 * end nearest it (editor 16): over or under it at that edge's left or right end ('up-left', …) or its middle. The
 * compact form (R51) the same where the tail's 4 px cost it no bubble and no row (fix round 1); where they would, a
 * speaker above or under it has the tail on the side toward the speaker, at that edge's top or bottom end ('left-top', …).
 */
type Tail = 'up' | 'down' | 'up-left' | 'up-right' | 'down-left' | 'down-right' | 'left' | 'right' | 'left-top' | 'right-top' | 'left-bottom' | 'right-bottom';
/** A tail over or under its bubble, which takes its 4 px of the bubble's height. */
const across = (tail: Tail) => tail.startsWith('up') || tail.startsWith('down');

/** A bubble's density away from its seat (R51): the name over the line where the place holds it, else inline before it. */
type Form = 'stacked' | 'compact';

/**
 * A bubble with its tail in a room `w` wide (R51), as the model counts it: its line wrapped at its width (the room's;
 * on desktop 280 at most, R49) less its sides and a side tail, at CHAR_W a character (compact: after its name inline,
 * NAME_W a character and 6 px), the name's line over it (stacked), its padding, and a tail above or under it, its rows
 * the scale's type (R44). Never lower than Chromium lays out hand 1's refusal lines.
 */
function heightOf(bubble: CoachBubble, w: number, form: Form, tail: Tail, scale: LessonScale): number {
    const text = bubble.line.length * CHAR_W[scale] + (form === 'compact' ? bubble.name.length * NAME_W + NAME_GAP : 0);
    const lines = Math.max(1, Math.ceil(text / Math.max(1, stripWidth(w, scale) - BUBBLE.sides - BUBBLE.tail)));
    return BUBBLE.pad + (form === 'stacked' ? BUBBLE.name : 0) + lines * BUBBLE_TYPE[scale].line + (across(tail) ? BUBBLE.tail : 0);
}

/** A bubble away from its seat is as wide as its text up to its room's width; on desktop 280 at most (R44, R49). */
const stripWidth = (w: number, scale: LessonScale) => (scale === 'desktop' ? Math.min(w, BUBBLE_TYPE.desktop.w) : w);

/** How many rows a bubble's line may run to in a place `h` tall, its form and tail around it: its clamp, a guard only. */
function linesIn(h: number, form: Form, tail: Tail, scale: LessonScale): number {
    const around = BUBBLE.pad + (form === 'stacked' ? BUBBLE.name : 0) + (across(tail) ? BUBBLE.tail : 0);
    return Math.max(1, Math.floor((h - around) / BUBBLE_TYPE[scale].line + 1e-6));
}

/**
 * The width of `text` as the board sets it, measured in the browser (an OffscreenCanvas in the system face: `font`
 * without the family), else by the line model (`model`: jsdom has none). `tracking` adds the caption's 0.04em a character.
 */
function textWidth(text: string, font: string, model: number, tracking = 0): number {
    if (typeof OffscreenCanvas === 'undefined') return model;
    if (measurer?.made !== OffscreenCanvas) measurer = { made: OffscreenCanvas, context: new OffscreenCanvas(1, 1).getContext('2d') };
    const { context } = measurer;
    if (!context) return model;
    context.font = `${font} system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
    return context.measureText(text).width + tracking * [...text].length;
}
/** One context, made once per OffscreenCanvas (a test may stand one in). */
let measurer: { made: typeof OffscreenCanvas; context: OffscreenCanvasRenderingContext2D | null } | undefined;

/**
 * A name's width as the caption face sets it (uppercase, 600, 12 px, 0.04em tracking); by the model the cast's letters
 * at most NAME_W and the widest (W, M) 12, so a long dev name of W's counts as wide as it is (fit-check's busy names).
 */
const nameWidth = (name: string) => textWidth(name.toUpperCase(), '600 12px', [...name].reduce((w, ch) => w + (/[WMwm]/.test(ch) ? 12 : NAME_W), 0), 0.48);

/**
 * Whether `bubble` reads whole in its place away from its seat (R71): its line (after its name inline, compact) on no
 * more rows than the place's clamp (linesIn), and the place as tall as those rows; its name whole, on its own row
 * (stacked) or inline at half the bubble's width at most (compact, board.css). Widths as the browser sets them (the line
 * model counts every character at its widest, so it would call 984166c's whole lines cut), its rows as the browser
 * breaks them, by words (Task 11.7c: 812×375's foulFound, a word to a row more than its width).
 */
function readsWhole(bubble: CoachBubble, away: Away, scale: LessonScale): boolean {
    const tail = away.tails.get(bubble.key) ?? 'up';
    const inner = stripWidth(away.room.w, scale) - BUBBLE.sides - BUBBLE.tail;
    const font = scale === 'desktop' ? '400 15px' : '400 13px';
    const name = nameWidth(bubble.name);
    const first = away.form === 'compact' ? Math.min(name, inner / 2) + NAME_GAP : 0;
    const rows = rowsOf(bubble.line, inner, first, font, bubble.line.length * CHAR_W[scale]);
    const tall = BUBBLE.pad + (away.form === 'stacked' ? BUBBLE.name : 0) + rows * BUBBLE_TYPE[scale].line + (across(tail) ? BUBBLE.tail : 0);
    return name <= (away.form === 'compact' ? inner / 2 : inner) && rows <= linesIn(away.room.h, away.form, tail, scale) && tall <= away.room.h + 0.5;
}

/**
 * How many rows `line` takes `inner` wide, `first` of its first row taken (an inline name): as the browser breaks it, by
 * words (text-wrap: balance keeps their count); where nothing measures (jsdom) by the line model's width (`model`).
 */
function rowsOf(line: string, inner: number, first: number, font: string, model: number): number {
    if (typeof OffscreenCanvas === 'undefined') return Math.max(1, Math.ceil((model + first) / Math.max(1, inner)));
    let rows = 1;
    let row = '';
    for (const word of line.split(' ')) {
        const longer = row ? `${row} ${word}` : word;
        if (row && textWidth(longer, font, 0) + (rows === 1 ? first : 0) > inner) {
            rows += 1;
            row = word;
        } else row = longer;
    }
    return rows;
}

/**
 * A place for the bubbles away from their seats (R48): its room, whether it is the goal's (R19), whether it may grow, and
 * whether the goal gives up room for it (R54, `yields`: the goal's density, ranked, once the bubbles take `used` of it).
 */
interface Place {
    room: Rect;
    replaces: boolean;
    grows: boolean;
    yields?: (used: number) => number;
}

/** Where the bubbles away from their seats show: the place's room (as grown), its form, the bubbles it holds and their tails. */
interface Away {
    room: Rect;
    replaces: boolean;
    form: Form;
    bubbles: CoachBubble[];
    tails: Map<string, Tail>;
    /** How tall the bubbles it holds are, with their gaps. */
    used: number;
    /** Its place's `yields` (R54). */
    yields?: (used: number) => number;
}

/**
 * Where the bubbles away from their seats show (R48, R51), newest first: the first of `places` that holds the newest
 * whole, grown past its bottom where `free` says the felt is free; in it the stacked form where it holds as many as the
 * compact one would (two at most), else the compact one, with the older bubbles that fit under the newest. Where no
 * place holds it whole, the last place shows it compact, alone (its clamp then cuts it: the guard, for what the bar cut
 * too), or with `lastResort` off, null. Null without bubbles or places.
 */
function placeAway(bubbles: CoachBubble[], places: Place[], { scale, tailOf, free }: {
    scale: LessonScale;
    tailOf: (bubble: CoachBubble, room: Rect, side: boolean) => Tail;
    free: (box: Box, replaces: boolean) => boolean;
}, lastResort = true): Away | null {
    if (!bubbles.length || !places.length) return null;
    // each bubble's tail toward its speaker from where it sits in the place, top down, newest first (R78), not from the
    // whole place's box (fix round 1, editor 16: 800×300's handover at the place's top, my plate under it, not beside it);
    // `side`, the compact form's tail at its side's end (R51)
    const tailsIn = (room: Rect, form: Form, side: boolean) => {
        const tails = new Map<string, Tail>();
        let top = room.y;
        for (const bubble of bubbles) {
            const tail = tailOf(bubble, { ...room, y: top, h: heightOf(bubble, room.w, form, 'down', scale) }, side);
            tails.set(bubble.key, tail);
            top += heightOf(bubble, room.w, form, tail, scale) + BUBBLE.gap;
        }
        return tails;
    };
    // the compact form with its tail over or under it where its 4 px cost it no bubble and no row, else at its side's end
    const tryForm = (place: Place, form: Form): Away | null => {
        const across = fitIn(place, form, false);
        if (form === 'stacked') return across;
        const aside = fitIn(place, form, true);
        return across && across.used <= across.room.h + 1e-6 && (!aside || across.bubbles.length >= aside.bubbles.length) ? across : aside;
    };
    const fitIn = (place: Place, form: Form, side: boolean): Away | null => {
        const { room, replaces, grows } = place;
        const tails = tailsIn(room, form, side);
        const height = (bubble: CoachBubble) => heightOf(bubble, room.w, form, tails.get(bubble.key)!, scale);
        const need = height(bubbles[0]);
        const h = need <= room.h + 0.5 ? room.h
            : grows && free({ x0: room.x, x1: room.x + room.w, y0: room.y + room.h, y1: room.y + need }, replaces) ? need : null;
        if (h === null) return null;
        const held = [bubbles[0]];
        let used = need;
        for (const bubble of bubbles.slice(1)) {
            if (held.length >= ROWS || used + BUBBLE.gap + height(bubble) > h + 0.5) break;
            used += BUBBLE.gap + height(bubble);
            held.push(bubble);
        }
        return { room: { ...room, h }, replaces, form, bubbles: held, tails, used, yields: place.yields };
    };
    // the stacked form where it holds as many as the compact one; where the goal gives up room for it (R54), of the forms
    // that hold the most bubbles, the one that leaves the goal the densest, stacked on a tie (S3's one form)
    const pick = (place: Place, stacked: Away | null, compact: Away | null): Away | null => {
        const usual = stacked && (!compact || stacked.bubbles.length >= compact.bubbles.length) ? stacked : compact;
        if (!place.yields || !stacked || !compact) return usual;
        const most = [stacked, compact].filter((one) => one.bubbles.length === Math.max(stacked.bubbles.length, compact.bubbles.length));
        const after = (one: Away) => place.yields!(one.used);
        return most.reduce((best, one) => (after(one) > after(best) ? one : best));
    };
    // a place where the goal keeps its room first; the goal gives up room (the next place) only where that shows more of
    // the bubbles (R60) or where the first holds none
    for (const [i, place] of places.entries()) {
        const best = pick(place, tryForm(place, 'stacked'), tryForm(place, 'compact'));
        if (!best) continue;
        const next = places[i + 1];
        const more = next?.yields && !place.yields ? pick(next, tryForm(next, 'stacked'), tryForm(next, 'compact')) : null;
        return more && more.bubbles.length > best.bubbles.length ? more : best;
    }
    if (!lastResort) return null;
    const last = places[places.length - 1];
    return { room: last.room, replaces: last.replaces, form: 'compact', bubbles: [bubbles[0]], tails: tailsIn(last.room, 'compact', true), used: heightOf(bubbles[0], last.room.w, 'compact', 'left', scale), yields: last.yields };
}

/**
 * A free room by `seat`'s plate for its bubble away from its seat (Task 10d, S3: a free room nearest the speaker comes
 * before the goal room): the largest room 6 px off `pieces` within a bubble's width (and a plate's) and NEAR_Y of the
 * plate's middle, at least NEAR_MIN wide and one compact line tall; of it as much as a bubble takes (its width, two
 * stacked lines), as near the plate's middle as it goes. Null where there is none.
 */
function nearRoom(seat: SeatModel, targets: Targets, layout: Layout, pieces: Box[]): Rect | null {
    const scale = lessonScale(layout);
    const { w: widest, line } = BUBBLE_TYPE[scale];
    const { x: cx, y: cy } = plateCentre(seat, targets, layout);
    const { w: W, h: H } = layout.board;
    const within = { x0: Math.max(EDGE, cx - widest - PLATE.w), x1: Math.min(W - EDGE, cx + widest + PLATE.w), y0: Math.max(0, cy - NEAR_Y), y1: Math.min(H - EDGE, cy + NEAR_Y) };
    const room = largest(within, pieces, NEAR_MIN[scale], BUBBLE.pad + line);
    if (!room) return null;
    const w = Math.min(room.x1 - room.x0, widest);
    const h = Math.min(room.y1 - room.y0, BUBBLE.pad + BUBBLE.name + 2 * line + BUBBLE.tail);
    return { x: clamp(cx - w / 2, room.x0, room.x1 - w), y: clamp(cy - h / 2, room.y0, room.y1 - h), w, h };
}

/** How far from its speaker's plate a room for its bubble may be (nearRoom), and the narrowest it may be. */
const NEAR_Y = 120;
const NEAR_MIN: Record<LessonScale, number> = { phone: 120, desktop: 160 };
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));

/** A plate as a cast name makes it ("Mara", its team mark and its padding: about 60 wide) and 26 tall (board.css). */
const PLATE = { w: 60, h: 26 };

/** A seat's plate's middle (seatSpot's corner, and a cast name's plate). */
function plateCentre(seat: SeatModel, targets: Targets, layout: Layout): { x: number; y: number } {
    const { left, top, transform } = seatSpot(seat, targets, layout);
    return { x: transform?.includes('translateX(-100%)') ? left - PLATE.w / 2 : left + PLATE.w / 2, y: top + PLATE.h / 2 };
}

/**
 * Which edge of a bubble in `room` (its band of the strip or the goal room: placeAway) faces its speaker's plate (Task
 * 10c, S3), and its end nearest it (editor 16): from the plate's centre (seatSpot's corner, and a cast name's plate) past
 * the room's box, a side edge where the speaker is beside it (twice as far along as over or under it: SIDE), else the top
 * or bottom edge, at its left or right end where the speaker is past a third of its width (the bubble at that end of its
 * place, board.css), else at its middle. A plate the room covers (the seat the lesson takes, R34) by its centre against
 * the room's, the axis it is further along on deciding. The compact form (R51) the same, its 4 px counted as the stacked
 * form's are (fix round 1, editor 16: Stipe's handover at 667×323 and 800×300 on its bottom edge toward my plate, not on
 * its side, level with Ana's); `side`, where those 4 px would cost it a bubble or a row (placeAway), that edge's end on
 * the side the speaker is on, as R51 had it. From the layout and the bubble's own line, so a tail doesn't flip as lines
 * come.
 */
function tailToward(seat: SeatModel, targets: Targets, layout: Layout, room: Rect, side = false): Tail {
    const { x: cx, y: cy } = plateCentre(seat, targets, layout);
    const past = (c: number, lo: number, hi: number) => (c < lo ? c - lo : c > hi ? c - hi : 0);
    let dx = past(cx, room.x, room.x + room.w);
    let dy = past(cy, room.y, room.y + room.h);
    const inside = dx === 0 && dy === 0;
    if (inside) {
        dx = cx - (room.x + room.w / 2);
        dy = cy - (room.y + room.h / 2);
    }
    if (Math.abs(dx) > (inside ? 1 : SIDE) * Math.abs(dy)) return dx < 0 ? 'left' : 'right';
    const edge = dy < 0 ? 'up' : 'down';
    if (side) return `${cx < room.x + room.w / 2 ? 'left' : 'right'}-${dy < 0 ? 'top' : 'bottom'}`;
    return cx < room.x + room.w / 3 ? `${edge}-left` : cx > room.x + (2 * room.w) / 3 ? `${edge}-right` : edge;
}
/** A speaker past a corner of a bubble's place takes a side edge only where it is this much further beside than over it. */
const SIDE = 3;

/**
 * The lesson strip (§5.6, §7.3), or under the goal line in the goal room (`fallback`), or a free room by its speaker
 * (`near`, Task 10d, S3: one bubble): the newest bubbles, newest on top, two at most and as many as its height holds as
 * they are laid out (Task 4b: it measures them, and says how many fit through `onFit`; CoachLayer keeps the count, `n`,
 * and so knows who speaks there). Each in the place's form (`form`, R51: stacked or compact), its tail toward its speaker
 * (`tailOf`, Task 10c), inside its box, so the measure counts it. A bubble grows to its text (on desktop 280 at most,
 * R49), its line clamped only past what the place holds (a guard); one that doesn't fit under a newer one leaves (it
 * fades out of the flow) rather than being cut. It fades out with its last bubble; while it leaves, so do they, but one
 * a strip shows now (LiveBubbles), which goes at once; and a bubble that was on show (`shown`) shows at once, no fade in
 * again (fix round 1: no line twice where a strip moves).
 */
function Strip({ room, form, fallback, near = false, bubbles, n, sig, onFit, teamOf, tailOf, scale, reduced, shown }: {
    room: Rect;
    form: Form;
    fallback: boolean;
    near?: boolean;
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
    scale: LessonScale;
    reduced: boolean;
    /** The bubbles the strips showed before this render (CoachLayer): one of them mounting here doesn't fade in. */
    shown: ReadonlySet<string>;
}) {
    const present = useIsPresent();
    const stack = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const shown = [...(stack.current?.children ?? [])].filter((one) => one.classList.contains('board-lesson__bubble') && !one.hasAttribute('data-leaving'));
        let used = 0;
        let k = 0;
        for (const one of shown) {
            const next = used + (k > 0 ? BUBBLE.gap : 0) + one.getBoundingClientRect().height;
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
            data-near={near || undefined}
            style={{ left: room.x, top: room.y, width: room.w, height: room.h }}
            exit={{ opacity: 0, transition: reduced ? fade : spring.quick }}
        >
            {/* the strip's first bubbles fade in too (a new strip's AnimatePresence lets them run their entrance); one that
                goes leaves the flow at once (popLayout), so it never pushes the others past the strip */}
            <AnimatePresence mode="popLayout">
                {bubbles.slice(0, n).map((bubble) => (
                    <Bubble key={bubble.key} bubble={bubble} team={teamOf(bubble)} place="strip" tail={tailOf(bubble)} lines={linesIn(room.h, form, tailOf(bubble), scale)}
                        scale={scale} leaving={!present} enters={!shown.has(bubble.key)} reduced={reduced} />
                ))}
            </AnimatePresence>
        </m.div>
    );
}

/**
 * A seat's bubble spot (bubbleSpot), at most 220 wide (on desktop 280, R44) and inside the board's edge; as wide as its
 * seat's column lets its chips run, or (`wide`, editor 6) as wide as a bubble is, toward the table's middle.
 */
function spotOf(seat: SeatModel, model: BoardModel, targets: Targets, layout: Layout, wide = false): { left: number; top: number; transform?: string; maxWidth: number } {
    const spot = bubbleSpot(seat, model, targets, layout);
    const leftward = spot.transform?.includes('translateX(-100%)') ?? false;
    const room = leftward ? spot.left - EDGE : layout.board.w - EDGE - spot.left;
    return { left: spot.left, top: spot.top, transform: spot.transform, maxWidth: Math.min(BUBBLE_TYPE[lessonScale(layout)].w, wide ? Infinity : spot.maxWidth ?? Infinity, room) };
}

/** Which corner of the bubble its seat is at where bubbleSpot puts it: it grows from there, and its tail points there. */
function sideOf(seat: SeatModel): 'top-left' | 'top-right' | 'bottom-left' {
    if (seat.isMe) return 'bottom-left';
    return seat.position === 'right' ? 'top-right' : 'top-left';
}

/**
 * A bubble at its seat, at its anchor (Task 10d, S3): `data-anchor` says which way by its plate it sits; `data-sized`
 * that its own line, not the tallest, decided it (I3), and `data-form` its compact form there.
 */
function SeatBubble({ bubble, seat, anchor, scale, reduced }: { bubble: CoachBubble; seat: SeatModel; anchor: Anchor; scale: LessonScale; reduced: boolean }) {
    const { side } = anchor;
    const beside = side === 'left' || side === 'right' ? side : undefined;
    return (
        <span className="board-lesson__spot" data-anchor={anchor.at} data-form={anchor.form === 'compact' ? 'compact' : undefined} data-sized={anchor.form ? 'line' : undefined}
            style={anchor.spot}>
            <Bubble bubble={bubble} team={seat.team} place="seat" side={beside ? undefined : side} tail={beside} scale={scale} reduced={reduced} />
        </span>
    );
}

/**
 * A bubble (§5.6), in one form wherever it shows (Task 10c, S3): the speaker's name in its team's colour over its line,
 * on ink, a pixel tail toward the speaker; on desktop its line in callout type (R44). At a seat it grows from the corner
 * or edge its plate is at (spring.quick, scale 0.96 → 1 with opacity) and leaves the way it came, at most 220 wide (280
 * on desktop), its tail at that corner (`side`) or, beside its plate, on that edge (`tail`); in the strip (and in the
 * goal's place, R19, or by its speaker) it is as wide as its text up to the room's width, as the bar it replaces was (so
 * a line keeps to one row where it did), stacked or compact as its place holds (R51: the name inline where the stacked
 * form doesn't fit), its tail on the edge facing its speaker's plate (`tail`, `data-tail`), and it cross-fades (opacity
 * only). Under reduced motion it only fades. A strip's bubble is drawn once (fix round 1): a copy on its way out whose
 * line a strip shows now (LiveBubbles) is hidden at once, keeping its slot so the others leaving keep theirs (R73), and
 * one that was on show where its strip moved (`enters` off) shows at once, in its new row.
 */
function Bubble({ bubble, team, place, side, tail, lines, scale, leaving = false, enters = true, reduced, ref }: {
    bubble: CoachBubble;
    team: SeatModel['team'];
    place: 'seat' | 'strip';
    side?: Anchor['side'];
    tail?: Tail;
    /** Away from its seat: the most rows its line may take there (its clamp, a guard). */
    lines?: number;
    scale: LessonScale;
    /** Its strip is leaving: so is it. */
    leaving?: boolean;
    /** Its entrance plays (a strip's bubble that was on show elsewhere a moment ago comes without it). */
    enters?: boolean;
    reduced: boolean;
    /** AnimatePresence's popLayout measures a leaving bubble by it. */
    ref?: Ref<HTMLDivElement>;
}) {
    const present = useIsPresent() && !leaving;
    // a copy of a line a strip shows now: drawn no more
    const live = useContext(LiveBubbles);
    const copy = !present && place === 'strip' && live.has(bubble.key);
    // at a seat it grows from there; in the strip (and in the goal's place, R19) it cross-fades
    const motion = reduced || place === 'strip'
        ? appear(reduced)
        : { initial: { opacity: 0, scale: 0.96 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.96 }, transition: spring.quick };
    const toward = side ?? tail;
    const origin = side ? side.replace('-', ' ') : place === 'seat' && tail ? `${tail} center` : 'top center';
    return (
        <m.div
            ref={ref}
            data-testid={present ? 'coach-bubble' : undefined}
            data-leaving={present ? undefined : true}
            data-seat={bubble.seat}
            data-place={place}
            data-tail={tail}
            className="board-lesson__bubble"
            style={{ transformOrigin: origin, ...(lines ? { '--lines': lines } : {}), ...(copy ? { visibility: 'hidden' } : {}) } as CSSProperties}
            {...motion}
            initial={enters ? motion.initial : false}
        >
            {toward && <span className="board-lesson__tail" data-side={toward} />}
            <span className="board-lesson__body">
                <span className={cx('board-lesson__name t-caption', team === 'B' ? 'text-team-b-text' : 'text-team-a')}>{bubble.name}</span>
                <span className={cx('board-lesson__line', scale === 'desktop' ? 't-callout' : 't-footnote')}>{bubble.line}</span>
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

/**
 * The board's panels over the felt (Task 10f): the bela prompt (BelaPrompt, over my card), the challenge banner's panel
 * (ChallengeBanner, where the trick goes, or under the HUD over a docked sheet) and the declaration moment's bubbles
 * (DeclarationMoment, at each seat's bubble spot). They are placed by the board, not by the lesson, and show while the
 * board's model says so. Every room keeps off the first two. The moment's bubbles: the fan-free rooms keep off them
 * (fix round 1: R69's side-by-side deck on my partner's place round her plate; fix round 3: there the coach's band keeps
 * 667×323's line), the rooms over the ruled fan only for the deck (fix round 2: R71's second choice reads 800×300's line
 * whole there, where the fan-free band cuts it).
 */
const MOMENT = '.board-moment__bubble';
const PANELS = `[data-testid="bela-prompt"], .board-banner__panel, ${MOMENT}`;
/** The seats' plates and chips as Seats draws them (R75: the goal keeps 8 px off them; fit-check's plate and chip). */
const PLATES = '.board-seat__name, .board-seat__chips > *';
/** The rest of a seat as Seats draws it: its declared cards and its timer bar (R95, item 8). */
const SEAT_PARTS = '.board-seat__declared, .board-seat__timer';
interface BoardPanels {
    all: readonly Rect[];
    deck: readonly Rect[];
    /** The seats' plates and chips (PLATES), undefined where none is laid out (jsdom): coachRooms then takes the layout's. */
    plates?: readonly Rect[];
    /** With them, the seats' declared cards and timer bars (SEAT_PARTS). */
    seats?: readonly Rect[];
}
const NO_PANELS: BoardPanels = { all: [], deck: [] };

/**
 * The board's panels while they show (PANELS), in board coordinates: each as laid out, its middle where it is drawn
 * (the banner's entrance scales it about its middle) and its size without that scale. Read after every render, and when
 * one comes, goes or changes its text with no render of the board (the declaration moment's bubbles come in turn on its
 * own clock): a MutationObserver on the board area reads them again only for a change in or of a panel. The same boxes
 * again change nothing. Their text is the system face, so no late font swap resizes them.
 */
function useBoardPanels(root: RefObject<HTMLDivElement | null>, layout: Layout): BoardPanels {
    const [read, setRead] = useState<{ layout: Layout; panels: BoardPanels }>({ layout, panels: NO_PANELS });
    const measure = useCallback(() => {
        const area = root.current?.parentElement;
        if (!area) return;
        const board = area.getBoundingClientRect();
        const shown = [...area.querySelectorAll<HTMLElement>(PANELS)].filter((panel) => panel.offsetWidth > 0 && panel.offsetHeight > 0);
        const boxOfPanel = (panel: HTMLElement): Rect => {
            const drawn = panel.getBoundingClientRect();
            const w = panel.offsetWidth;
            const h = panel.offsetHeight;
            return { x: drawn.left + drawn.width / 2 - w / 2 - board.left, y: drawn.top + drawn.height / 2 - h / 2 - board.top, w, h };
        };
        const all = shown.filter((panel) => !panel.matches(MOMENT)).map(boxOfPanel);
        const deck = shown.filter((panel) => panel.matches(MOMENT)).map(boxOfPanel);
        const drawnOf = (selector: string) => [...area.querySelectorAll<HTMLElement>(selector)].filter((one) => one.offsetWidth > 0 && one.offsetHeight > 0).map(boxOfPanel);
        const drawn = drawnOf(PLATES);
        const plates = drawn.length ? drawn : undefined;
        const seats = plates && drawnOf(SEAT_PARTS);
        const same = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && a.w === b.w && a.h === b.h;
        const sameList = (a: readonly Rect[] = [], b: readonly Rect[] = []) => a.length === b.length && a.every((one, i) => same(one, b[i]));
        setRead((was) => (was.layout === layout && sameList(was.panels.all, all) && sameList(was.panels.deck, deck) && (was.panels.plates === undefined) === (plates === undefined) && sameList(was.panels.plates, plates) && sameList(was.panels.seats, seats)
            ? was
            : { layout, panels: all.length || deck.length || plates ? { all, deck, plates, seats } : NO_PANELS }));
    }, [root, layout]);
    useLayoutEffect(() => measure());
    useEffect(() => {
        const area = root.current?.parentElement;
        if (!area || typeof MutationObserver === 'undefined') return;
        const panel = (node: Node) => node instanceof Element && (node.matches(PANELS) || node.querySelector(PANELS) !== null || node.closest(PANELS) !== null);
        const observer = new MutationObserver((records) => {
            const changed = records.some((record) => (record.target instanceof Element && record.target.closest(PANELS) !== null)
                || (record.target.parentElement?.closest(PANELS) ?? null) !== null
                || [...record.addedNodes, ...record.removedNodes].some(panel));
            if (changed) measure();
        });
        observer.observe(area, { childList: true, characterData: true, subtree: true });
        return () => observer.disconnect();
    }, [root, measure]);
    return read.layout === layout ? read.panels : NO_PANELS;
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

/**
 * The deck and its counter (§5.8), display-only, in its tray (R76: 4 px in), as its room's form has them (coachRooms'
 * deckForm: the grid over the row of the counter and Exit, or beside the counter over Exit, or the counter and Exit
 * alone); its minis fly in from the trick's centre. On desktop the large grid where the tray holds it (S1), else the
 * compact one. A grid that would run off the board's bottom (812×375's end sheet, Task 4c) doesn't show.
 */
function LessonDeck({ deck, room, kit, layout, reduced }: { deck: CoachDeck; room: Rect; kit: DeckKit; layout: Layout; reduced: boolean }) {
    const t = useT();
    const form = deckForm(room, kit);
    const size: DeckSize = form.size;
    const gridSize = gridOf(SLOT[size]);
    const grid = form.grid && room.y + TRAY + gridSize.h + (form.side ? 0 : kit.counter.h) <= layout.board.h;
    const flights = useFlights(deck.cards, grid && !reduced);
    const flying = new Set(flights.map((flight) => flight.id));
    const centre = trickCentre(layout);
    if (!form.counter) return null;
    return (
        <div data-testid="guide-deck" data-count={deck.cards.length} data-size={size} data-row={form.row || undefined} data-side={(grid && form.side) || undefined} className="board-lesson__deck-panel">
            {grid && <DeckGrid cards={flying.size ? deck.cards.filter((id) => !flying.has(id)) : deck.cards} trump={deck.trump} size={size} />}
            <span className="board-lesson__count">{t.guide.deck.label(deck.cards.length)}</span>
            {flights.map((flight) => <Mini key={flight.id} flight={flight} trump={deck.trump} size={size} from={{ x: centre.x - room.x - TRAY, y: centre.y - room.y - TRAY }} />)}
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
function Mini({ flight, trump, size, from }: { flight: Flight; trump: Boja | null; size: DeckSize; from: { x: number; y: number } }) {
    const arc = useArc();
    const [boja, rank] = flight.id.split('-') as [Boja, Rank];
    const { w, h, gap } = SLOT[size];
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
 * Exit in the deck room (§5.1, Ruling 69): a quiet tag in the tray's row beside the counter (R76), its hit area the app's
 * 44 px (R20: padding and a negative margin, over the display-only grid and counter and the room's clearance), its line
 * its description. Off a phone where it goes shows in the same tag, after its label (editor 14: one tag row, not two
 * stacked tags): its short form, which never wraps ("na početnu"), the line still said whole; without a short form the
 * line itself under the room, wrapping within its width (`data-whole`). On a phone the line is for screen readers only.
 */
function Exit({ exit, phone, width }: { exit: NonNullable<Coach['exit']>; phone: boolean; width: number }) {
    const id = useId();
    const short = !phone && exit.short !== undefined;
    return (
        <div data-testid="coach-exit" className="board-lesson__exit">
            <button type="button" className="board-lesson__exit-button press" aria-describedby={id} onClick={exit.onExit}>
                <span className="board-lesson__exit-chip t-footnote font-semibold">
                    {exit.label}
                    {short && <span aria-hidden="true" className="board-lesson__exit-line font-normal">{exit.short}</span>}
                </span>
            </button>
            {phone || short ? (
                <span id={id} className="sr-only">{exit.line}</span>
            ) : (
                <span id={id} className="board-lesson__exit-line t-footnote" data-whole style={{ maxWidth: width }}>{exit.line}</span>
            )}
        </div>
    );
}
