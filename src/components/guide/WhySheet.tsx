import { Sheet } from '../ui/Sheet';
import { LESSON_RULES, type MoveLesson } from '../../guide/script';
import { useT } from '../../i18n/t';

export interface WhySheetProps {
    /** The move whose rule it says; null: nothing to say (closed). */
    lesson: MoveLesson | null;
    open: boolean;
    onClose: () => void;
}

/**
 * "Zašto?" (redesign §5.4, §5.10): the move's full rule in a sheet named by its goal line, never shown unprompted, and
 * "Više u Pravilima ›", its section of the Rules in a new tab. The page pauses the table while it is open.
 */
export function WhySheet({ lesson, open, onClose }: WhySheetProps) {
    const t = useT();
    return (
        <Sheet open={open && lesson !== null} onClose={onClose} title={lesson ? t.guide.goal[lesson].goal : t.guide.why.label} showClose data-testid="guide-why">
            {lesson && (
                <div className="flex flex-col gap-2">
                    <p className="t-body">{t.guide.why.text[lesson]}</p>
                    <a href={`/rules#${LESSON_RULES[lesson]}`} target="_blank" rel="noopener noreferrer"
                        className="t-callout inline-flex min-h-11 items-center self-start font-semibold text-accent">
                        {t.guide.rules}
                    </a>
                </div>
            )}
        </Sheet>
    );
}
