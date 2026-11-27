import type { HTMLAttributes } from 'react';
import { cx } from '../ui/cx';
// the board's plate styles (Seats' board-seat__name), which the cast's plates here wear
import '../board/board.css';

/** A seat at the table: who sits there, and their team (A is mine). */
export interface CastSeat {
    name: string;
    team: 'A' | 'B';
}

export interface CastPlateProps extends HTMLAttributes<HTMLSpanElement> {
    seat: CastSeat;
    /** The dealer's: the board's pixel D after the name. */
    dealer?: boolean;
}

/**
 * A cast plate as the board's Seats draws one (Task 10b S8): ink, notched, the team's square before the name, and for
 * the dealer the board's pixel D after it. The start card's table and Stipe's seat at the finish wear it (11.7a, editor
 * 13 and 17). A picture only: its place hides it from screen readers, so the D says nothing. Not Seats' plate, which is
 * the board's own (G6).
 */
export function CastPlate({ seat, dealer = false, className, ...rest }: CastPlateProps) {
    return (
        <span {...rest} className={cx('board-seat__name notch t-footnote font-semibold', className)}>
            <span className={seat.team === 'B' ? 'board-seat__team bg-team-b' : 'board-seat__team bg-team-a'} />
            <span className="board-seat__label">{seat.name}</span>
            {dealer && <span data-dealer="" className="board-seat__dealer font-pix">D</span>}
        </span>
    );
}
