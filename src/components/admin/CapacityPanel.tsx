import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button, ErrorState, Input, Loader, Panel, PixelIcon, Segmented, type IconName } from '../ui';
import { ErrorAlert } from '../common/ErrorAlert';
import { capacityService } from '../../services/capacityService';
import { ApiError } from '../../services/api';
import type { CapacityLimits, CapacityStatus, NewGames } from '../../types/capacity';
import { errorMessage, isNetworkOrServerFailure } from '../../utils/errorMessage';
import { cat, useT } from '../../i18n/t';
import { formatNumber } from '../../i18n/format';
import { StatTile } from './StatTile';

type Limit = keyof CapacityLimits;

// the switch's positions and the form's fields, in the page's order, with the wire's names
const POSITIONS: NewGames[] = ['OPEN', 'ACCOUNTS_ONLY', 'PAUSED'];
const LIMITS: Limit[] = ['botGameCeiling', 'guestShare', 'tableCap', 'cpuLowerMs', 'cpuHigherMs'];

/** The fields' texts from the server's limits. */
const limitTexts = (limits: CapacityLimits) => Object.fromEntries(LIMITS.map((key) => [key, String(limits[key])])) as Record<Limit, string>;
// before the first read (the form shows only after it)
const NO_TEXTS = Object.fromEntries(LIMITS.map((key) => [key, ''])) as Record<Limit, string>;

/** A failed save's line: a network or server failure says try again (its text is the browser's or Spring's); else the code's line. */
const failure = (error: unknown, fallback: string) =>
    isNetworkOrServerFailure(error instanceof ApiError ? error.status : 0) ? fallback : errorMessage(error, fallback);

/**
 * Admin's New games (capacity spec §6, US-1 to US-3): the switch, saved on a press; what's running against
 * each limit, the load with its lateness, and today's cuts and automatic pauses; and the five limits, saved together.
 * It reads on load and on Refresh, as the beta counts do; there's no live push.
 */
export function CapacityPanel() {
    const t = useT();
    const headingId = useId();
    const [status, setStatus] = useState<CapacityStatus | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [switchError, setSwitchError] = useState<string | null>(null);
    // the fields' texts; set from each read and each saved answer, never from the switch's answer
    const [fields, setFields] = useState(NO_TEXTS);
    const [invalid, setInvalid] = useState<Limit[]>([]);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    // one switch press at a time
    const switching = useRef(false);
    // no answer lands after unmount
    const mounted = useRef(true);

    const clearNotes = () => {
        setSaved(false);
        setInvalid([]);
        setSaveError(null);
    };

    const load = useCallback(() => {
        setLoadFailed(false);
        setRefreshing(true);
        capacityService.getCapacity().then(
            (answer) => {
                if (!mounted.current) return;
                setStatus(answer);
                setFields(limitTexts(answer));
                setSaved(false);
                setInvalid([]);
                setSaveError(null);
                setSwitchError(null);
                setRefreshing(false);
            },
            () => {
                if (!mounted.current) return;
                setLoadFailed(true);
                setRefreshing(false);
            },
        );
    }, []);

    useEffect(() => {
        mounted.current = true;
        load();
        return () => {
            mounted.current = false;
        };
    }, [load]);

    // the switch shows the server's position: it moves on the answer
    const choose = async (newGames: NewGames) => {
        if (switching.current) return;
        switching.current = true;
        setSwitchError(null);
        try {
            const fresh = await capacityService.setNewGames(newGames);
            if (mounted.current) setStatus(fresh);
        } catch (error) {
            if (mounted.current) setSwitchError(failure(error, cat().admin.capacity.switchFailed));
        } finally {
            switching.current = false;
        }
    };

    const save = async (e: FormEvent) => {
        e.preventDefault();
        clearNotes();
        // a whole number, 0 or more (a guest share of 0 is valid); the server checks how they fit together
        const bad = LIMITS.filter((key) => !/^\d{1,9}$/.test(fields[key].trim()));
        if (bad.length > 0) {
            setInvalid(bad);
            return;
        }
        setSaving(true);
        try {
            const limits = Object.fromEntries(LIMITS.map((key) => [key, Number(fields[key].trim())])) as Record<Limit, number>;
            const fresh = await capacityService.setLimits(limits);
            if (!mounted.current) return;
            setStatus(fresh);
            setFields(limitTexts(fresh));
            setSaved(true);
        } catch (error) {
            // a 400 CAPACITY_LIMITS_INVALID keeps what was typed, with the code's line
            if (mounted.current) setSaveError(failure(error, cat().admin.capacity.saveFailed));
        } finally {
            if (mounted.current) setSaving(false);
        }
    };

    const c = t.admin.capacity;

    if (loadFailed) {
        return (
            <Panel>
                <ErrorState title={c.loadFailed} action={<Button variant="secondary" onClick={load}>{t.common.retry}</Button>} />
            </Panel>
        );
    }

    if (!status) {
        return <Loader text={c.loading} />;
    }

    const of = (now: number, limit: number) => `${formatNumber(now)} / ${formatNumber(limit)}`;
    const tiles: { key: string; label: string; value: string; icon: IconName }[] = [
        { key: 'botGames', label: c.tile.botGames, value: of(status.botGames, status.botGameCeiling), icon: 'robot' },
        { key: 'guestGames', label: c.tile.guestGames, value: of(status.guestGames, status.guestShare), icon: 'user' },
        { key: 'tables', label: c.tile.tables, value: of(status.tables, status.tableCap), icon: 'cards' },
        { key: 'load', label: c.tile.load(formatNumber(status.latenessMs)), value: c.level[status.load], icon: 'gear' },
        { key: 'cutToday', label: c.tile.cutToday, value: formatNumber(status.guestGamesCutToday), icon: 'door' },
        { key: 'autoPausesToday', label: c.tile.autoPausesToday, value: formatNumber(status.autoPausesToday), icon: 'warning' },
    ];

    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id={headingId} className="t-title">
                    {c.title}
                </h2>
                <Button variant="secondary" size="sm" leftIcon={<PixelIcon name="refresh" />} loading={refreshing} onClick={load}>
                    {t.common.refresh}
                </Button>
            </div>
            <p className="t-callout text-text-2">{c.lead}</p>
            <Segmented
                label={c.title}
                options={POSITIONS.map((value) => ({ value, label: c.newGames[value] }))}
                value={status.newGames}
                onChange={choose}
                className="self-start"
            />
            <ErrorAlert message={switchError} />
            <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {tiles.map((tile) => (
                    <StatTile key={tile.key} label={tile.label} value={tile.value} icon={tile.icon} />
                ))}
            </dl>
            <Panel>
                <form onSubmit={save} className="flex flex-col items-start gap-3" noValidate>
                    <div className="grid w-full gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {LIMITS.map((key) => (
                            <Input
                                key={key}
                                label={c.limits[key]}
                                name={key}
                                inputMode="numeric"
                                autoComplete="off"
                                value={fields[key]}
                                onChange={(e) => {
                                    const text = e.target.value;
                                    setFields((was) => ({ ...was, [key]: text }));
                                    clearNotes();
                                }}
                                error={invalid.includes(key) ? c.wholeNumber : undefined}
                            />
                        ))}
                    </div>
                    <p className="t-footnote text-text-3">{c.limitsHelper}</p>
                    <Button type="submit" loading={saving}>
                        {c.save}
                    </Button>
                    {saved && (
                        <p role="status" className="t-callout text-success">
                            {c.saved}
                        </p>
                    )}
                    <ErrorAlert message={saveError} />
                </form>
            </Panel>
        </section>
    );
}
