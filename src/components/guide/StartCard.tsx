import { useEffect, useRef } from 'react';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { cx } from '../ui/cx';
import { GuideExit, type GuideExitProps } from './GuideExit';
import { useT } from '../../i18n/t';
// the board's plates (Seats), which the table here wears
import '../board/board.css';

/** A seat at the table: who sits there, and their team (A is mine). */
export interface CastSeat {
    name: string;
    team: 'A' | 'B';
}

export interface StartCardProps {
    /** "Sjedni za stol": the hand starts (and is counted). */
    onStart: () => void;
    exit: GuideExitProps;
    /** The cast as the board seats them: across from me, on my left, on my right. */
    cast: { partner: CastSeat; left: CastSeat; right: CastSeat };
    /** A short landscape window (LearnPage's): the card is tighter, so Exit stays on screen at 667×323. */
    compact?: boolean;
}

/**
 * Škola bele's start card (redesign §5.2), on the felt: its pixel title, one line, the table (Task 10b, S8), "Sjedni
 * za stol" (which takes focus, §6), and Exit with its line. The deck on the board replaces the old points table and rule
 * paragraphs.
 *
 * The table is a small picture, not the board: a patch of felt with the cast's plates around it in the board's own
 * plate (Mara across, Ana and Ivo on either side, each in their team's colour), and the empty seat, mine, below it, where
 * the button is. The real Board in a pre-deal state isn't clean behind a card: B8's recording has no frame before the deal
 * (its first already holds my eight cards), and a mounted board runs things behind the card (the felt's particle loop on
 * every animation frame unless motion is reduced or effects are off, its resize, orientation and density listeners).
 * The picture is inert and hidden from screen readers.
 */
export function StartCard({ onStart, exit, cast, compact = false }: StartCardProps) {
    const t = useT();
    const primary = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        primary.current?.focus();
    }, []);
    return (
        <Panel padding="none" data-testid="guide-start" data-compact={compact || undefined}
            className={cx('flex w-full max-w-md flex-col items-center text-center', compact ? 'gap-3 px-6 py-4' : 'gap-4 p-6')}>
            <h1 className={compact ? 't-title' : 't-display'}>{t.guide.start.title}</h1>
            <p className="t-callout">{t.guide.start.lead}</p>
            <div data-testid="guide-table" aria-hidden="true" inert className={cx('grid grid-cols-[1fr_auto_1fr] items-center gap-x-2 gap-y-1.5', !compact && 'py-1')}>
                <Plate seat={cast.partner} position="partner" className="col-start-2 row-start-1 justify-self-center" />
                <Plate seat={cast.left} position="left" className="col-start-1 row-start-2 justify-self-end" />
                {/* the felt in the board's wooden rim */}
                <span className="felt notch col-start-2 row-start-2 h-9 w-28 shadow-[inset_0_0_0_3px_var(--rim)]" />
                <Plate seat={cast.right} position="right" className="col-start-3 row-start-2 justify-self-start" />
            </div>
            <Button ref={primary} block onClick={onStart}>{t.guide.start.action}</Button>
            <GuideExit {...exit} />
        </Panel>
    );
}

/** A plate as Seats draws it: ink, notched, the team's square before the name. */
function Plate({ seat, position, className }: { seat: CastSeat; position: 'partner' | 'left' | 'right'; className: string }) {
    return (
        <span data-position={position} className={cx('board-seat__name notch t-footnote font-semibold', className)}>
            <span className={seat.team === 'B' ? 'board-seat__team bg-team-b' : 'board-seat__team bg-team-a'} />
            <span className="board-seat__label">{seat.name}</span>
        </span>
    );
}
