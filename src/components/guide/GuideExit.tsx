import { useId } from 'react';
import { Button } from '../ui/Button';
import { useT } from '../../i18n/t';

/** Where Exit goes, and what it does (spec §5.1: Home for a member, the landing page for a guest or a visitor). */
export interface GuideExitProps {
    line: string;
    onExit: () => void;
}

/** Exit on the start card and the finish (redesign §5.1, Ruling 69): a quiet button and, under it, where it goes. */
export function GuideExit({ line, onExit }: GuideExitProps) {
    const t = useT();
    const id = useId();
    return (
        <div className="flex flex-col items-center gap-1 text-center">
            <Button variant="quiet" aria-describedby={id} onClick={onExit}>{t.guide.exit.label}</Button>
            <p id={id} className="t-footnote text-text-2">{line}</p>
        </div>
    );
}
