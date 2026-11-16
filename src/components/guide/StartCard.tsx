import { useEffect, useRef } from 'react';
import { Button } from '../ui/Button';
import { GuideExit, type GuideExitProps } from './GuideExit';
import { useT } from '../../i18n/t';

export interface StartCardProps {
    /** "Sjedni za stol": the hand starts (and is counted). */
    onStart: () => void;
    exit: GuideExitProps;
}

/**
 * Škola bele's start card (redesign §5.2), on the felt: its pixel title, one line, "Sjedni za stol" (which takes focus,
 * §6), and Exit with its line. The deck on the board replaces the old points table and rule paragraphs.
 */
export function StartCard({ onStart, exit }: StartCardProps) {
    const t = useT();
    const primary = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        primary.current?.focus();
    }, []);
    return (
        <div data-testid="guide-start" className="flex flex-col items-center gap-4 text-center">
            <h1 className="t-display">{t.guide.start.title}</h1>
            <p className="t-callout">{t.guide.start.lead}</p>
            <Button ref={primary} block onClick={onStart}>{t.guide.start.action}</Button>
            <GuideExit {...exit} />
        </div>
    );
}
