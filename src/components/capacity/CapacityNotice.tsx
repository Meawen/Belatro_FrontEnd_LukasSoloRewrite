import { useEffect, useRef } from 'react';
import { Banner, Button } from '../ui';
import { cx } from '../ui/cx';
import type { CapacityRefusal } from '../../types/capacity';
import { useT } from '../../i18n/t';

export interface CapacityNoticeProps {
    refusal: CapacityRefusal;
    /** Who the page serves: a guest refused while guests wait is offered an account. */
    guest: boolean;
    /** Signup is full: the account button names the waitlist (Ruling 6), and so does the guest line. */
    signupFull?: boolean;
    /** Try again; without it there's no Try again button (a page whose own button is the retry: the end sheet's Play again). */
    onRetry?: () => void;
    /** Where the account button goes; without it there's no account button (a page that is the waitlist itself). */
    onSignUp?: () => void;
    /**
     * Its focus doesn't scroll (the end sheet over the board: the result line above it stays in view). Without it, a
     * notice that shows below the fold scrolls into view as it takes focus (the landing page's guest panel pushes the
     * Botovi door down on a phone as the guest is made).
     */
    keepScroll?: boolean;
    /** Layout only. */
    className?: string;
}

const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/**
 * Focus is busy elsewhere, so the notice leaves it be: in a field being typed in, or in an open modal the notice
 * isn't in (a sheet's trap is a keydown handler on its panel: focus pulled out of it leaves Tab and Escape dead).
 */
function focusBusyElsewhere(notice: HTMLElement): boolean {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return false;
    if (active.matches(EDITABLE)) return true;
    const modal = active.closest('[aria-modal="true"]');
    return modal !== null && !modal.contains(notice);
}

/**
 * Why the server won't start a new game now (capacity spec §8), where the game was to start: the site's banner with the
 * yellow bar, never an error. Its title (also its name) and line, then the way on: a guest refused while guests wait
 * gets Sign up (Red za stol while signup is full) first; then Try again, where the page gives one (the end sheet's Play
 * again is its own retry). New games paused reads the same for everyone.
 * It takes focus when it appears: it isn't an alert, so that is how a screen reader hears it, and focus has a place once
 * the button that had it is gone (Try again unmounts it while the next try runs). A second refusal mounts a new notice,
 * which takes focus again: a refusal is said again on a repeat. It doesn't take focus from a text field or from an
 * open modal it isn't in (the game menu over the end sheet, a sheet over a page whose list redraws). Taking focus
 * scrolls it into view, except with `keepScroll`.
 */
export function CapacityNotice({ refusal, guest, signupFull = false, onRetry, onSignUp, keepScroll = false, className }: CapacityNoticeProps) {
    const t = useT();
    const c = t.capacity;
    const guests = refusal === 'guestsPaused';
    const title = guests ? c.guestsTitle : c.pausedTitle;
    const signUp = guest && guests && onSignUp;
    // the guest line promises Sign up only where Sign up is the button; otherwise it names the waitlist
    const body = !guests ? c.pausedBody : signUp && !signupFull ? c.guestsBody : c.guestsBodyFull;
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const notice = box.current;
        if (notice && !focusBusyElsewhere(notice)) notice.focus(keepScroll ? { preventScroll: true } : undefined);
        // runs once, as the notice appears
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return (
        // full width and left-aligned in any column (a door's foot, a centred empty state). Focusable from script only;
        // the banner's notch is cut on a layer, so the ring is drawn inside it (focus-inside, as the sheet's)
        <div ref={box} tabIndex={-1} className={cx('focus-inside self-stretch text-left', className)}>
            {/* its icon at the title */}
            <Banner tone="info" label={title} className="items-start">
                <p className="font-semibold">{title}</p>
                <p className="mt-1 text-text-2">{body}</p>
                {(signUp || onRetry) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                        {signUp && (
                            <Button size="sm" onClick={onSignUp}>
                                {signupFull ? t.auth.waitlist.title : t.guest.needsAccount.signUp}
                            </Button>
                        )}
                        {onRetry && (
                            <Button size="sm" variant="secondary" onClick={onRetry}>
                                {t.common.retry}
                            </Button>
                        )}
                    </div>
                )}
            </Banner>
        </div>
    );
}
