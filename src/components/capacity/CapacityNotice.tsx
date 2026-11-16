import { useEffect, useRef } from 'react';
import { Banner, Button } from '../ui';
import { cx } from '../ui/cx';
import type { CapacityRefusal } from '../../types/capacity';
import { useT } from '../../i18n/t';

export interface CapacityNoticeProps {
    refusal: CapacityRefusal;
    /** Who the page serves: a guest refused while guests wait is offered an account. */
    guest: boolean;
    /** Signup is full: the account button names the waitlist (Ruling 6). */
    signupFull?: boolean;
    onRetry: () => void;
    /** Where the account button goes; without it there's no account button (a page that is the waitlist itself). */
    onSignUp?: () => void;
    /** Layout only. */
    className?: string;
}

/**
 * Why the server won't start a new game now (capacity spec §8), where the game was to start: the site's banner with the
 * yellow bar, never an error. Its title (also its name) and line, then the way on: a guest refused while guests wait
 * gets Sign up (Red za stol while signup is full) first; everyone gets Try again. New games paused reads the same for
 * everyone.
 * It takes focus when it appears: it isn't an alert, so that is how a screen reader hears it, and focus has a place once
 * the button that had it is gone (Try again unmounts it while the next try runs). A second refusal mounts a new notice,
 * which takes focus again: a refusal is said again on a repeat.
 */
export function CapacityNotice({ refusal, guest, signupFull = false, onRetry, onSignUp, className }: CapacityNoticeProps) {
    const t = useT();
    const c = t.capacity;
    const guests = refusal === 'guestsPaused';
    const title = guests ? c.guestsTitle : c.pausedTitle;
    const signUp = guest && guests && onSignUp;
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        box.current?.focus();
    }, []);
    return (
        // full width and left-aligned in any column (a door's foot, a centred empty state). Focusable from script only;
        // the banner's notch is cut on a layer, so the ring is drawn inside it (focus-inside, as the sheet's)
        <div ref={box} tabIndex={-1} className={cx('focus-inside self-stretch text-left', className)}>
            {/* its icon at the title */}
            <Banner tone="info" label={title} className="items-start">
                <p className="font-semibold">{title}</p>
                <p className="mt-1 text-text-2">{guests ? c.guestsBody : c.pausedBody}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                    {signUp && (
                        <Button size="sm" onClick={onSignUp}>
                            {signupFull ? t.auth.waitlist.title : t.guest.needsAccount.signUp}
                        </Button>
                    )}
                    <Button size="sm" variant="secondary" onClick={onRetry}>
                        {t.common.retry}
                    </Button>
                </div>
            </Banner>
        </div>
    );
}
