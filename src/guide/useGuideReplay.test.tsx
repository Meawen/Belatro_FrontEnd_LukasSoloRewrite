import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import hand1 from './hand1.recording.json'
import { stepsOf, type GuideStep, type LessonKey } from './script'
import { advance } from './testing'
import { PACE_MS, rebased, useGuideReplay, type GuideReplay } from './useGuideReplay'
import type { BoardState } from '../components/board/model/accept'
import type { CoachMove } from '../components/board/coach'
import type { GameCard } from '../types/game'

// Škola bele hand 1 on rails (open beta §7.2): the replay of B8's recording, its pace, its clocks and its coach; its
// story beats, which hold and move on by themselves, skip, pause, the deck and the bids (redesign §5.5, §5.8)

const HAND1 = stepsOf(hand1)
const T9: GameCard = { boja: 'TREF', rank: 'DEVETKA' }
const H7: GameCard = { boja: 'HERC', rank: 'SEDMICA' }
/** Every beat's hold in these tests (the page sums its lines' holdMs). */
const HOLD = 2500
const holdFor = () => HOLD

beforeEach(() => {
    vi.useFakeTimers()
})
afterEach(() => {
    vi.useRealTimers()
})

type Result = { current: GuideReplay }
/** Fake time moves `ms` on, then React renders what it fed (one act each: a feed's next timer is set after its render). */
const after = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
/** Up to 10 s, a render at least every 100 ms, until the learner is at a step. */
function untilReady(result: Result) {
    for (let waited = 0; waited < 10_000 && !result.current.ready; waited += 100) after(100)
    expect(result.current.ready).toBe(true)
}
/** Up to 10 s, a render at least every 100 ms (`each` after each), until the beat's hold has run: the learner is past it. */
function untilPast(result: Result, each: () => void = () => {}) {
    const beat = result.current.step
    const at = () => result.current.ready && result.current.step === beat
    for (let waited = 0; waited < 10_000 && at(); waited += 100) {
        after(100)
        each()
    }
    expect(at()).toBe(false)
}

/** The step's move through the replay's actions, as the Board sends it; true when it went. */
function send(result: Result, move: NonNullable<GuideStep['move']> | CoachMove): boolean {
    let went = false
    act(() => {
        const { actions } = result.current
        if (move.kind === 'bid') went = actions.bidTrump(move.trump)
        else if (move.kind === 'pass') went = actions.passBid()
        else if (move.kind === 'challenge') went = actions.challenge()
        else went = actions.play(move.card, 'declareBela' in move ? move.declareBela : move.bela)
    })
    return went
}

/** From where the replay is, plays the expected moves (and lets each beat's hold run) up to `lesson`'s step, once it is ready. */
function playTo(result: Result, lesson: LessonKey) {
    for (;;) {
        untilReady(result)
        const step = result.current.step!
        if (step.lesson === lesson) return
        if (step.move) expect(send(result, step.move)).toBe(true)
        else untilPast(result)
    }
}

describe('useGuideReplay: hand 1 on rails (open beta §7.2)', () => {
    test('starts at the deal and stops at each step; the other seats come one pair per 900 ms', () => {
        expect(PACE_MS).toBe(900)
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        // the deal, at once: six cards, nobody has bid
        expect(result.current.state.privateView?.hand).toHaveLength(6)
        expect(result.current.state.publicView.bids).toEqual([])
        expect(result.current.step).toBeNull()
        expect(result.current.ready).toBe(false)
        expect(result.current.hold).toBeNull()
        expect(result.current.done).toBe(false)
        after(899)
        expect(result.current.step).toBeNull()
        after(1)
        // ivo's pass: the first beat, held
        expect(result.current.step?.lesson).toBe('dalje')
        expect(result.current.ready).toBe(true)
        expect(result.current.hold).toBe(HOLD)
        expect(result.current.state.publicView.bids).toHaveLength(1)
        // nothing moves while its hold runs
        after(HOLD - 100)
        expect(result.current.state.publicView.bids).toHaveLength(1)
        expect(result.current.ready).toBe(true)

        after(100)
        // the hold is over: the table moves on; the lesson stays until the next step is reached
        expect(result.current.ready).toBe(false)
        expect(result.current.hold).toBeNull()
        expect(result.current.step?.lesson).toBe('dalje')
        after(900)
        expect(result.current.state.publicView.bids).toHaveLength(2)
        expect(result.current.ready).toBe(false)
        after(899)
        expect(result.current.ready).toBe(false)
        after(1)
        expect(result.current.step?.lesson).toBe('mus')
        expect(result.current.ready).toBe(true)
        expect(result.current.hold).toBeNull()
        expect(result.current.state.publicView.bids).toHaveLength(3)
        expect(result.current.state.privateView?.yourTurn).toBe(true)
    })

    test('the clocks: no serverNow, no turn or window deadline, and play opens 5 s after the call with no card before it', () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        const states = new Set<BoardState>()
        const keep = () => states.add(result.current.state)
        keep()
        playTo(result, 'mus')
        const call = Date.now()
        expect(send(result, { kind: 'bid', trump: 'HERC' })).toBe(true)
        // the server's answer comes at once (the next macrotask), not on the table's pace
        after(0)
        keep()
        expect(result.current.step?.lesson).toBe('zvanja')
        expect(result.current.ready).toBe(true)
        const opens = result.current.state.publicView.zvanja?.playOpensAt
        expect(opens).toEqual(expect.any(Number))
        expect(Math.abs(opens! - (call + 5000))).toBeLessThanOrEqual(100)

        // zvanja's hold (2.5 s) ends before play opens (5 s after the call): the table still waits for play to open
        after(HOLD)
        keep()
        expect(result.current.ready).toBe(false)
        after(4900 - HOLD)
        keep()
        expect(result.current.state.publicView.currentTrick.plays).toEqual({})
        after(200)
        keep()
        expect(result.current.state.publicView.currentTrick.plays).toEqual({ ivo: { boja: 'TREF', rank: 'AS' } })

        // the rest of the hand, every state kept
        for (const step of HAND1.steps.slice(3)) {
            for (let waited = 0; waited < 10_000 && !result.current.ready; waited += 100) {
                after(100)
                keep()
            }
            expect(result.current.step?.lesson).toBe(step.lesson)
            if (step.move) expect(send(result, step.move)).toBe(true)
            else untilPast(result, keep)
            keep()
        }
        expect(result.current.done).toBe(true)
        // every frame went through the board's acceptance rule with its recorded clocks neutralised
        expect(states.size).toBeGreaterThan(30)
        for (const state of states) {
            expect(state.publicView).not.toHaveProperty('serverNow')
            expect(state.skew).toBe(0)
            expect(state.publicView.turnExpiresAt).toBeNull()
            expect(state.publicView.challengeWindowExpiresAt).toBeNull()
            // one rebased moment for the whole hand: its key never changes
            if (state.publicView.zvanja) expect(state.publicView.zvanja.playOpensAt).toBe(opens)
        }
        expect(result.current.state.publicView.gameState).toBe('HAND_COMPLETE')
    })

    test('rebased maps each recorded playOpensAt once, from its first frame’s serverNow', () => {
        const frame = HAND1.frames[8]
        if (frame.channel !== 'public') throw new Error('frame 8 is public')
        const recorded = frame.body.zvanja!.playOpensAt!
        const first = rebased(frame, 1_000_000, new Map())
        expect(first.frame.kind).toBe('public')
        expect(first.frame.view.zvanja?.playOpensAt).toBe(1_000_000 + recorded - frame.body.serverNow!)
        expect(first.opens.get(recorded)).toBe(first.frame.view.zvanja?.playOpensAt)
        // a later frame with the same recorded value: the same rebased one, whatever the time
        const later = rebased(HAND1.frames[9], 2_000_000, first.opens)
        expect(later.frame.kind).toBe('private')
        if (later.frame.kind !== 'private') return
        expect(later.frame.source).toBe('live')
        expect(later.frame.view.publicPart.zvanja?.playOpensAt).toBe(first.frame.view.zvanja?.playOpensAt)
        expect(later.opens).toBe(first.opens)
        // the recording itself is left as it was
        expect(frame.body.serverNow).toEqual(expect.any(Number))
        expect(frame.body.zvanja!.playOpensAt).toBe(recorded)
    })

    test('allowed accepts only the step’s move; a refused move keeps the state and says why', () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        after(900)
        // a beat: nothing marked, nothing allowed
        expect(result.current.step?.lesson).toBe('dalje')
        expect(result.current.coach.marked).toBeUndefined()
        expect(result.current.coach.allowed({ kind: 'pass' })).toBe(false)
        act(() => result.current.coach.onRefused?.({ kind: 'challenge' }))
        // a beat waits on no one (redesign §5.5): a challenge there says the real rule, before the foul
        expect(result.current.refusal).toBe('challengeEarly')
        // the refusal goes with its beat
        untilPast(result)
        expect(result.current.refusal).toBeNull()
        untilReady(result)

        expect(result.current.step?.lesson).toBe('mus')
        expect(result.current.coach.allowed({ kind: 'bid', trump: 'HERC' })).toBe(true)
        expect(result.current.coach.allowed({ kind: 'bid', trump: 'KARA' })).toBe(false)
        expect(result.current.coach.allowed({ kind: 'pass' })).toBe(false)
        act(() => result.current.coach.onRefused?.({ kind: 'pass' }))
        expect(result.current.refusal).toBe('pass')
        act(() => result.current.coach.onRefused?.({ kind: 'bid', trump: 'KARA' }))
        expect(result.current.refusal).toBe('bid')
        // the actions check the same rule: a wrong one goes nowhere
        expect(send(result, { kind: 'bid', trump: 'KARA' })).toBe(false)
        expect(send(result, { kind: 'pass' })).toBe(false)
        expect(result.current.step?.lesson).toBe('mus')
        expect(result.current.ready).toBe(true)

        playTo(result, 'followSuit')
        expect(result.current.coach.marked).toEqual(['TREF-DEVETKA'])
        expect(result.current.coach.allowed({ kind: 'play', card: T9, bela: false })).toBe(true)
        expect(result.current.coach.allowed({ kind: 'play', card: T9, bela: true })).toBe(false)
        expect(result.current.coach.allowed({ kind: 'play', card: { boja: 'TREF', rank: 'DESETKA' }, bela: false })).toBe(false)
        expect(result.current.coach.allowed({ kind: 'challenge' })).toBe(false)
        const before = result.current.state
        act(() => result.current.coach.onRefused?.({ kind: 'play', card: H7, bela: false }))
        expect(result.current.refusal).toBe('illegal')
        expect(result.current.state).toBe(before)
        expect(result.current.step?.lesson).toBe('followSuit')
        after(5000)
        expect(result.current.state).toBe(before)
        act(() => result.current.coach.onRefused?.({ kind: 'challenge' }))
        expect(result.current.refusal).toBe('challengeEarly')
        expect(send(result, { kind: 'play', card: H7, bela: false })).toBe(false)
        expect(result.current.state).toBe(before)

        // the right card: the refusal goes, the result comes at once
        expect(send(result, { kind: 'play', card: T9, bela: false })).toBe(true)
        expect(result.current.refusal).toBeNull()
        expect(result.current.ready).toBe(false)
        expect(result.current.coach.marked).toBeUndefined()
        expect(result.current.coach.allowed({ kind: 'play', card: T9, bela: false })).toBe(false)
        after(0)
        expect(result.current.state.publicView.currentTrick.plays.ti).toEqual(T9)
    })

    test('a refusal is said again when repeated, and never carries into the next lesson (Ruling 69)', () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        playTo(result, 'followSuit')
        expect(result.current.refused).toBe(0)
        act(() => result.current.coach.onRefused?.({ kind: 'play', card: H7, bela: false }))
        act(() => result.current.coach.onRefused?.({ kind: 'play', card: H7, bela: false }))
        // the same refusal twice: the same line, counted twice, so the panel says it again
        expect(result.current.refusal).toBe('illegal')
        expect(result.current.refused).toBe(2)
        expect(send(result, { kind: 'play', card: T9, bela: false })).toBe(true)
        after(0)
        // while the table moves on, a Challenge is refused with the real rule
        act(() => result.current.coach.onRefused?.({ kind: 'challenge' }))
        expect(result.current.ready).toBe(false)
        expect(result.current.refusal).toBe('challengeEarly')
        // the next lesson starts with nothing refused
        untilReady(result)
        expect(result.current.step?.lesson).toBe('mustTrump')
        expect(result.current.refusal).toBeNull()
        expect(result.current.refused).toBe(3)
    })

    test('an allowed move goes on at once, a beat goes on after its hold, and the whole hand reaches done', () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        const wrong: Partial<Record<LessonKey, CoachMove>> = {
            mus: { kind: 'bid', trump: 'PIK' },
            followSuit: { kind: 'play', card: { boja: 'TREF', rank: 'DECKO' }, bela: false },
            bela: { kind: 'play', card: { boja: 'HERC', rank: 'KRALJ' }, bela: false },
            challenge: { kind: 'play', card: { boja: 'TREF', rank: 'BABA' }, bela: false },
        }
        for (const step of HAND1.steps) {
            untilReady(result)
            expect(result.current.step).toBe(step)
            expect(result.current.done).toBe(false)
            const mistake = wrong[step.lesson]
            if (mistake) {
                const before = result.current.state
                expect(send(result, mistake)).toBe(false)
                expect(result.current.state).toBe(before)
                expect(result.current.step).toBe(step)
            }
            if (step.move) {
                // a move is never held, and skip does nothing where it is awaited
                expect(result.current.hold).toBeNull()
                act(() => result.current.skip())
                expect(result.current.step).toBe(step)
                expect(result.current.ready).toBe(true)
                expect(send(result, step.move)).toBe(true)
                // nothing waits on the pace: the move's result is fed on the next macrotask
                after(0)
            } else {
                expect(result.current.hold).toBeGreaterThan(0)
                expect(result.current.hold).toBeLessThanOrEqual(HOLD)
                untilPast(result)
            }
        }
        expect(result.current.done).toBe(true)
        expect(result.current.ready).toBe(false)
        expect(result.current.step?.lesson).toBe('foulFound')
        const view = result.current.state.publicView
        expect([view.teamAScore, view.teamBScore]).toEqual([232, 0])
        // the stored hand the board reads: the corrected one, after the right challenge
        expect(result.current.hands.ended?.handSummary).toMatchObject({ finalScoreA: 232, finalScoreB: 0, padanje: false })
        expect(result.current.hands.ended?.challenges).toEqual([{ order: 0, player: 'ti', success: true }])
        // nothing more is fed after the last frame
        after(10_000)
        expect(result.current.state.publicView).toBe(view)
    })
})

describe('useGuideReplay: story beats hold and move on; skip, pause, the deck and the bids (redesign §5.5, §5.8)', () => {
    test('a beat advances after holdFor(step)', async () => {
        const holdFor = vi.fn((step: GuideStep) => (step.lesson === 'dalje' ? 2500 : 1700))
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        await advance(PACE_MS)
        const dalje = HAND1.steps[0]
        expect(result.current.step).toBe(dalje)
        expect(result.current.ready).toBe(true)
        expect(result.current.hold).toBe(2500)
        expect(holdFor).toHaveBeenCalledWith(dalje)
        await advance(2500 - 100)
        expect(result.current.step).toBe(dalje)
        expect(result.current.ready).toBe(true)
        await advance(200)
        // past it: on toward mus (dalje's lesson shows until mus is reached)
        expect(result.current.ready).toBe(false)
        expect(result.current.hold).toBeNull()
        untilReady(result)
        expect(result.current.step?.lesson).toBe('mus')

        // each beat its own hold: zvanja's is 1700
        expect(send(result, HAND1.steps[1].move!)).toBe(true)
        await advance(0)
        expect(result.current.step?.lesson).toBe('zvanja')
        expect(result.current.hold).toBe(1700)
        await advance(1700 - 100)
        expect(result.current.ready).toBe(true)
        await advance(200)
        expect(result.current.ready).toBe(false)
    })

    test('skip ends a beat at once', async () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        await advance(PACE_MS)
        expect(result.current.step?.lesson).toBe('dalje')
        act(() => result.current.coach.onRefused?.({ kind: 'challenge' }))
        expect(result.current.refusal).toBe('challengeEarly')
        act(() => result.current.skip())
        // on toward mus at once: the hold and the beat's refusal are gone, its lesson shows until mus is reached
        expect(result.current.ready).toBe(false)
        expect(result.current.hold).toBeNull()
        expect(result.current.refusal).toBeNull()
        expect(result.current.step?.lesson).toBe('dalje')
        // the table goes on at its pace from there
        await advance(PACE_MS - 100)
        expect(result.current.state.publicView.bids).toHaveLength(1)
        await advance(100)
        expect(result.current.state.publicView.bids).toHaveLength(2)
    })

    test('skip at a move changes nothing', async () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        playTo(result, 'mus')
        act(() => result.current.coach.onRefused?.({ kind: 'pass' }))
        const before = result.current
        // a tap on the felt at the learner's own move, during its refusal
        act(() => result.current.skip())
        act(() => result.current.skip())
        const unchanged = () => {
            expect(result.current.step).toBe(before.step)
            expect(result.current.ready).toBe(true)
            expect(result.current.state).toBe(before.state)
            expect(result.current.refusal).toBe('pass')
            expect(result.current.refused).toBe(1)
            expect(result.current.hold).toBeNull()
        }
        unchanged()
        await advance(10_000)
        unchanged()

        // nor while the table moves between steps: the next beat still holds its full time
        expect(send(result, HAND1.steps[1].move!)).toBe(true)
        act(() => result.current.skip())
        await advance(0)
        expect(result.current.step?.lesson).toBe('zvanja')
        expect(result.current.ready).toBe(true)
        expect(result.current.hold).toBe(HOLD)
    })

    test('a paused hold resumes with its remaining time', async () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        await advance(PACE_MS)
        expect(result.current.step?.lesson).toBe('dalje')
        expect(result.current.hold).toBe(2500)
        await advance(1000)
        act(() => result.current.setPaused(true))
        expect(result.current.hold).toBe(1500)
        await advance(5000)
        // paused: still at dalje with what it had left, and nothing fed
        expect(result.current.step?.lesson).toBe('dalje')
        expect(result.current.ready).toBe(true)
        expect(result.current.hold).toBe(1500)
        expect(result.current.state.publicView.bids).toHaveLength(1)
        // paused twice (the menu, then Zašto?): the same pause
        act(() => result.current.setPaused(true))
        expect(result.current.hold).toBe(1500)
        act(() => result.current.setPaused(false))
        // neither restarted nor skipped
        expect(result.current.hold).toBe(1500)
        await advance(1400)
        expect(result.current.step?.lesson).toBe('dalje')
        expect(result.current.ready).toBe(true)
        await advance(200)
        expect(result.current.ready).toBe(false)
        expect(result.current.hold).toBeNull()
    })

    test('paused, the table feeds no frame; unpaused, it goes on at its pace', async () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        await advance(PACE_MS)
        act(() => result.current.skip())
        await advance(PACE_MS - 100)
        act(() => result.current.setPaused(true))
        await advance(10_000)
        expect(result.current.state.publicView.bids).toHaveLength(1)
        expect(result.current.ready).toBe(false)
        act(() => result.current.setPaused(false))
        await advance(PACE_MS - 100)
        expect(result.current.state.publicView.bids).toHaveLength(1)
        await advance(100)
        expect(result.current.state.publicView.bids).toHaveLength(2)
    })

    test('the learner’s move is never held', async () => {
        const holdFor = vi.fn<(step: GuideStep) => number>(() => 100)
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        playTo(result, 'followSuit')
        const step = result.current.step
        expect(result.current.hold).toBeNull()
        await advance(60_000)
        expect(result.current.step).toBe(step)
        expect(result.current.ready).toBe(true)
        expect(result.current.hold).toBeNull()
        // only beats ask for a hold
        expect(holdFor).toHaveBeenCalled()
        expect(holdFor.mock.calls.every(([asked]) => asked.move === null)).toBe(true)
    })

    test('deck reaches 32 when the last trick ends, before padanje', () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        expect(result.current.deck).toEqual([])
        playTo(result, 'followSuit')
        // the first trick isn't over: nothing in the deck yet
        expect(result.current.deck).toEqual([])
        expect(send(result, { kind: 'play', card: T9, bela: false })).toBe(true)
        after(0)
        // my card ends trick 1: its four cards, in play order from its lead
        expect(result.current.deck).toEqual(['TREF-AS', 'KARA-SEDMICA', 'TREF-SEDMICA', 'TREF-DEVETKA'])
        untilReady(result)
        expect(result.current.deck).toHaveLength(4)

        playTo(result, 'lastTrick')
        expect(result.current.deck).toHaveLength(28)
        expect(send(result, HAND1.steps[12].move!)).toBe(true)
        untilReady(result)
        // the last trick ended with the hand: 32 at padanje, before its hold
        expect(result.current.step?.lesson).toBe('padanje')
        expect(result.current.deck).toHaveLength(32)
        expect(new Set(result.current.deck).size).toBe(32)
        const full = result.current.deck
        playTo(result, 'foulFound')
        untilPast(result)
        expect(result.current.done).toBe(true)
        expect(result.current.deck).toEqual(full)
    })

    test('padanje then challenge at frame 73', async () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        playTo(result, 'padanje')
        const padanje = result.current.step!
        expect(padanje.frame).toBe(73)
        const left = result.current.hold!
        expect(left).toBeGreaterThan(1)
        expect(left).toBeLessThanOrEqual(HOLD)
        await advance(left - 1)
        expect(result.current.step).toBe(padanje)
        expect(result.current.ready).toBe(true)
        await advance(1)
        // after padanje's hold: the challenge, on the same frame, at once
        expect(result.current.step?.lesson).toBe('challenge')
        expect(result.current.step?.frame).toBe(73)
        expect(result.current.ready).toBe(true)
        expect(result.current.hold).toBeNull()
        expect(result.current.state.publicView.gameState).toBe('HAND_COMPLETE')
        // and it waits for the learner
        await advance(10_000)
        expect(result.current.step?.lesson).toBe('challenge')
        expect(result.current.ready).toBe(true)
    })

    test('bids lists Ivo, Mara and Ana’s passes before mus', async () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        const said = () => result.current.bids.map((bid) => [bid.playerId, bid.action, bid.selectedTrump])
        expect(result.current.bids).toEqual([])
        expect(result.current.trump).toBeNull()
        await advance(PACE_MS)
        expect(said()).toEqual([['ivo', 'PASS', null]])
        playTo(result, 'mus')
        // oldest first
        expect(said()).toEqual([['ivo', 'PASS', null], ['mara', 'PASS', null], ['ana', 'PASS', null]])
        expect(result.current.trump).toBeNull()
        // my call joins them and names the trump
        expect(send(result, HAND1.steps[1].move!)).toBe(true)
        await advance(0)
        expect(said()).toEqual([['ivo', 'PASS', null], ['mara', 'PASS', null], ['ana', 'PASS', null], ['ti', 'CALL_TRUMP', 'HERC']])
        expect(result.current.trump).toBe('HERC')
    })

    // R3, until Task 9 (the old page's Nastavi): without holdFor a beat waits, and next() is skip
    test('without holdFor a beat waits for next(), as the old page’s Nastavi', () => {
        const { result } = renderHook(() => useGuideReplay(HAND1))
        after(PACE_MS)
        expect(result.current.step?.lesson).toBe('dalje')
        expect(result.current.hold).toBe(Infinity)
        after(60_000)
        expect(result.current.step?.lesson).toBe('dalje')
        expect(result.current.ready).toBe(true)
        expect(result.current.state.publicView.bids).toHaveLength(1)
        act(() => result.current.next())
        expect(result.current.ready).toBe(false)
        untilReady(result)
        expect(result.current.step?.lesson).toBe('mus')
        // at a move, next() does nothing either
        act(() => result.current.next())
        expect(result.current.step?.lesson).toBe('mus')
        expect(result.current.ready).toBe(true)
    })
})

// Task 8b (R32): a skip or a pause batched with a feed in one act, as a tap can land in the same batch as a timer
describe('useGuideReplay: a skip or a pause in the same batch as a feed', () => {
    test('a skip from a render between steps never ends the next beat before it shows', () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        // a render while the table moves toward dalje: its index is dalje's, but there's no hold to end yet
        const seen = result.current
        expect(seen.ready).toBe(false)
        expect(seen.hold).toBeNull()
        act(() => {
            vi.advanceTimersByTime(PACE_MS)
            seen.skip()
        })
        // dalje was reached in that batch and shows with its full hold
        expect(result.current.step?.lesson).toBe('dalje')
        expect(result.current.ready).toBe(true)
        expect(result.current.hold).toBe(HOLD)
        expect(result.current.state.publicView.bids).toHaveLength(1)
    })

    test('a pause batched before a due feed: no frame is fed while paused', () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        expect(result.current.state.publicView.bids).toHaveLength(0)
        act(() => {
            result.current.setPaused(true)
            vi.advanceTimersByTime(PACE_MS)
        })
        expect(result.current.state.publicView.bids).toHaveLength(0)
        expect(result.current.step).toBeNull()
        after(10_000)
        expect(result.current.state.publicView.bids).toHaveLength(0)
        // unpaused, the table goes on at its pace
        act(() => result.current.setPaused(false))
        after(PACE_MS)
        expect(result.current.state.publicView.bids).toHaveLength(1)
        expect(result.current.step?.lesson).toBe('dalje')
    })

    test('a pause, a due feed and an unpause in one batch: the table goes on at its pace', () => {
        const { result } = renderHook(() => useGuideReplay(HAND1, holdFor))
        act(() => {
            result.current.setPaused(true)
            vi.advanceTimersByTime(PACE_MS)
            result.current.setPaused(false)
        })
        // the due feed was refused while paused, and the batch ends unpaused with nothing else changed
        expect(result.current.state.publicView.bids).toHaveLength(0)
        expect(result.current.step).toBeNull()
        // the feeder's timer is set again: it doesn't stall
        after(PACE_MS)
        expect(result.current.state.publicView.bids).toHaveLength(1)
        expect(result.current.step?.lesson).toBe('dalje')
    })
})
