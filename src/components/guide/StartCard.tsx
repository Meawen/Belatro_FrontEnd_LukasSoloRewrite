import { useEffect, useRef } from 'react';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { cx } from '../ui/cx';
import { CastPlate, type CastSeat } from './CastPlate';
import { GuideExit, type GuideExitProps } from './GuideExit';
import { useT } from '../../i18n/t';

export interface StartCardProps {
    /** "Sjedni za stol": the hand starts (and is counted). */
    onStart: () => void;
    exit: GuideExitProps;
    /** The cast as the board seats them: across from me, on my left, on my right, and in mine Stipe, who deals (§5.3). */
    cast: { partner: CastSeat; left: CastSeat; right: CastSeat; me: CastSeat };
    /** A short landscape window (LearnPage's): the card is tighter, so Exit stays on screen at 667×323. */
    compact?: boolean;
}

/**
 * Škola bele's start card (redesign §5.2), on the felt: its pixel title, one line, the table (Task 10b, S8), "Sjedni
 * za stol" (which takes focus, §6), and Exit with its line. The deck on the board replaces the old points table and rule
 * paragraphs.
 *
 * The table is a small picture, not the board (11.7a, editor 17): a patch of the board's felt (its dither, and the
 * arena's wash in its own values with the vignette scaled to the patch, in the wooden rim) with the cast's plates around
 * it in the board's own plate (Mara across, Ana and Ivo on either side, each in their team's colour), and on its bottom
 * side, mine, Stipe with the dealer's D: he deals, and "Sjedni za stol", under him, takes his seat ("Idem po kavu"
 * follows on the board). The real Board in a pre-deal state isn't clean behind a card: B8's recording has no frame
 * before the deal (its first already holds my eight cards), and a mounted board runs things behind the card (the felt's
 * particle loop on every animation frame unless motion is reduced or effects are off, its resize, orientation and
 * density listeners). The picture is inert and hidden from screen readers.
 */
export function StartCard({ onStart, exit, cast, compact = false }: StartCardProps) {
    const t = useT();
    const primary = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        primary.current?.focus();
    }, []);
    return (
        <Panel padding="none" data-testid="guide-start" data-compact={compact || undefined}
            className={cx('flex w-full max-w-md flex-col items-center text-center', compact ? 'gap-2 px-6 py-3' : 'gap-4 p-6')}>
            <h1 className={compact ? 't-title' : 't-display'}>{t.guide.start.title}</h1>
            <p className="t-callout">{t.guide.start.lead}</p>
            <div data-testid="guide-table" aria-hidden="true" inert className={cx('grid grid-cols-[1fr_auto_1fr] items-center gap-x-2', compact ? 'gap-y-1' : 'gap-y-1.5 py-1')}>
                <CastPlate seat={cast.partner} data-position="partner" className="col-start-2 row-start-1 justify-self-center" />
                <CastPlate seat={cast.left} data-position="left" className="col-start-1 row-start-2 justify-self-end" />
                {/* the board's felt in its wooden rim: the dither, and over it the arena's wash (top light, bottom dark) */}
                <span className={cx('felt notch relative col-start-2 row-start-2 w-28', compact ? 'h-7' : 'h-9')}>
                    <span data-wash="" className="absolute inset-0 bg-[linear-gradient(180deg,rgb(255_255_255/0.06),rgb(0_0_0/0.28))] shadow-[inset_0_0_0_3px_var(--rim),inset_0_0_8px_3px_rgb(0_0_0/0.4)]" />
                </span>
                <CastPlate seat={cast.right} data-position="right" className="col-start-3 row-start-2 justify-self-start" />
                <CastPlate seat={cast.me} dealer data-position="me" className="col-start-2 row-start-3 justify-self-center" />
            </div>
            <Button ref={primary} block onClick={onStart}>{t.guide.start.action}</Button>
            <GuideExit {...exit} />
        </Panel>
    );
}
