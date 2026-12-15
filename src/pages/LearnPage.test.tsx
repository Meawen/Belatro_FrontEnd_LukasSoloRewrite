import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { LearnPage } from './LearnPage'
import { advance, advanceUntil, click, playHand1, reach, windowOf } from '../guide/testing'
import { LESSONS, holdMs } from '../guide/script'
import { authService } from '../services/authService'
import { ApiError } from '../services/api'
import { userService } from '../services/userService'
import { Toaster } from '../components/ui/Toast'
import { en } from '../i18n/catalog/en'
import { setLang } from '../i18n/lang'
import hand1 from '../guide/hand1.recording.json'
import type { PublicGameView } from '../types/game'

/** B8's recording, as far as these tests read it: each private frame's public part. */
interface Recording { frames: { channel: 'public' | 'private'; body: { publicPart?: PublicGameView } }[] }

// Škola bele (open beta §7, redesign §5): /learn, signed in or out. The start card, then hand 1 replayed from B8's
// recording on the real board as ten puzzle moments and story beats, then the finish. The whole board renders, so a
// hand takes a while
vi.setConfig({ testTimeout: 60_000 })

// one switch for every test, as App.test's: signed out (the default here), a guest, or a member
const auth = vi.hoisted(() => ({ isAuthenticated: false, guest: false }))
vi.mock('../hooks/useAuth', () => ({
    useAuth: () => ({
        user: !auth.isAuthenticated ? null : auth.guest ? { id: 'g1', username: 'gost_4821', guest: true } : { id: 'u1', username: 'ana' },
        isAuthenticated: auth.isAuthenticated,
        isGuest: auth.isAuthenticated && auth.guest,
        isLoading: false,
        logout: vi.fn(),
        token: auth.isAuthenticated ? 'tok-1' : null,
    }),
}))
// the finish's bot game (spec §6): its request is botGame's own test's; here a stub
const bots = vi.hoisted(() => ({ startBotGame: vi.fn() }))
vi.mock('../services/botGame', () => ({ startBotGame: bots.startBotGame }))
// the guide's counts (spec §9): their request is guideEvents.test's; here what is counted, and when
const counts = vi.hoisted(() => ({ reportGuideEvent: vi.fn(() => Promise.resolve()) }))
vi.mock('../services/guideEvents', () => counts)

beforeEach(() => {
    counts.reportGuideEvent.mockClear()
    counts.reportGuideEvent.mockImplementation(() => Promise.resolve())
    // jsdom has no canvas (the board's felt)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.spyOn(authService, 'isAuthenticated').mockImplementation(() => auth.isAuthenticated)
    vi.spyOn(authService, 'startGuest').mockResolvedValue({ token: 'g-tok', user: { id: 'g1', username: 'gost_4821', guest: true } } as Awaited<ReturnType<typeof authService.startGuest>>)
    bots.startBotGame.mockReset()
})
afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    auth.isAuthenticated = false
    auth.guest = false
})

const ROLES = [
    { name: 'signed out', isAuthenticated: false, guest: false, line: 'Back to the start page', short: 'to start', note: en.guide.exit.menuStart, to: '/' },
    { name: 'a guest', isAuthenticated: true, guest: true, line: 'Back to the start page', short: 'to start', note: en.guide.exit.menuStart, to: '/' },
    { name: 'a member', isAuthenticated: true, guest: false, line: 'Back to Home', short: 'Home', note: en.guide.exit.menuHome, to: '/dashboard' },
] as const

/** Where the page went: each other route prints its path, and its search (hand 2's guide mode is in it). */
function Where() {
    const { pathname, search } = useLocation()
    return <p>{`at ${pathname + search}`}</p>
}

function renderLearn() {
    return render(
        <MemoryRouter initialEntries={['/learn']}>
            <Routes>
                <Route path="/learn" element={<LearnPage />} />
                <Route path="/" element={<Where />} />
                <Route path="/dashboard" element={<Where />} />
                <Route path="/game/:id" element={<Where />} />
            </Routes>
            <Toaster />
        </MemoryRouter>,
    )
}

const button = (name: string) => screen.getByRole('button', { name })
const calls = () => counts.reportGuideEvent.mock.calls
/** The newest refusal, said: a new node each time (Ruling 69). */
const refusal = () => screen.getByTestId('guide-refusal')
/** The page's one live region. */
const said = () => screen.getByTestId('guide-said')
const table = () => screen.queryByRole('region', { name: 'Game table' })
const tableCards = () => screen.queryAllByTestId('trick-card').length
const hand = () => screen.getAllByTestId('hand-card')
/** The goal line at a move (`data-lesson`), or null. */
const goal = (lesson: string) => document.querySelector<HTMLElement>(`[data-testid="guide-goal"][data-lesson="${lesson}"]`)
const bubbleOf = (seat: string) => screen.queryAllByTestId('coach-bubble').filter((one) => one.dataset.seat === seat)
/** A seat's plate name. */
const plate = (id: string) => screen.getByTestId(`seat-${id}`).querySelector<HTMLElement>('.board-seat__label')!
const deck = () => screen.getByTestId('guide-deck')
const finish = () => screen.getByTestId('guide-finish')
/** The finish's deck: 32 buttons named by card. */
const finishDeck = () => within(finish()).getByRole('group', { name: 'Deck 32 / 32' })
const handResult = () => screen.getByTestId('hand-result')
/** The hand result rises once the last trick has left the table, while padanje's lines hold. */
const resultRises = () => advanceUntil(() => screen.queryByTestId('hand-result') !== null, 'the hand result')
/** Fake timers (clicks then go through fireEvent: testing.tsx's click). */
function fake() {
    vi.useFakeTimers()
}

describe('Škola bele, hand 1 (redesign §5.2–§5.9)', () => {
    test('starts on the start card and deals on Sjedni za stol', () => {
        renderLearn()
        const start = screen.getByTestId('guide-start')
        expect(within(start).getByRole('heading', { level: 1, name: en.guide.start.title })).toBeInTheDocument()
        expect(within(start).getByText(en.guide.start.lead)).toBeInTheDocument()
        // the primary takes focus (spec §6); Exit says where it goes
        expect(button('Take a seat')).toHaveFocus()
        expect(button('Take a seat')).toHaveClass('ui-btn--primary')
        expect(button('Exit')).toHaveAccessibleDescription('Back to the start page')
        // the points table and the rule paragraphs are gone: the deck replaces them (spec §5.2)
        expect(screen.queryByRole('table')).toBeNull()
        expect(screen.queryByRole('link')).toBeNull()
        expect(table()).toBeNull()
        expect(document.title).toBe('Bela school · Stiglja')
        // opening the guide isn't starting it
        expect(calls()).toEqual([])
        expect(said()).toHaveAttribute('aria-live', 'polite')
        expect(said()).toHaveClass('sr-only')
        expect(said().textContent).toBe('')

        click(button('Take a seat'))
        expect(calls()).toEqual([['started']])
        expect(screen.queryByTestId('guide-start')).toBeNull()
        // on the board, its region focused so Enter or Space skips a hold; the deck empty, Exit beside it
        expect(table()).toHaveFocus()
        expect(deck()).toHaveAttribute('data-count', '0')
        expect(within(screen.getByTestId('coach-exit')).getByRole('button', { name: 'Exit' })).toBeInTheDocument()
        // one h1 per page; the same live region says the deal
        expect(screen.getByRole('heading', { level: 1, name: 'Bela school' })).toHaveClass('sr-only')
        expect(screen.getByTestId('guide-said')).toBe(said())
        expect(said()).toHaveTextContent(en.guide.dealing)
        // no lesson panel any more: the lesson layer
        expect(screen.queryByTestId('coach-panel')).toBeNull()
        expect(calls()).toEqual([['started']])
    })

    test('S8: the start card sits at the table, as the board seats the cast; nothing is asked and no timer runs before Sjedni za stol', async () => {
        const fetches = vi.spyOn(globalThis, 'fetch')
        fake()
        renderLearn()
        const cast = screen.getByTestId('guide-table')
        expect(cast).toHaveAttribute('aria-hidden', 'true')
        expect(cast).toHaveAttribute('inert')
        const plates = [...cast.querySelectorAll<HTMLElement>('.board-seat__name')].map((one) => [one.dataset.position!, one.querySelector('.board-seat__label')!.textContent!])
        // and in my seat Stipe, the dealer (11.7a, editor 17)
        expect(plates).toEqual([['partner', 'Mara'], ['left', 'Ana'], ['right', 'Ivo'], ['me', 'Stipe']])
        expect(cast.querySelector('[data-position="me"] [data-dealer]')).toHaveTextContent(/^D$/)
        // the card waits as long as it likes: no timer, interval or animation frame is pending behind it, so none will ever
        // fire, nothing is asked and nothing counted. (jsdom's own 0-ms task as the primary takes focus, its selection's,
        // runs first: Selection-impl's _associateRange)
        await advance(0)
        expect(vi.getTimerCount()).toBe(0)
        expect(fetches).not.toHaveBeenCalled()
        expect(calls()).toEqual([])
        expect(screen.getByTestId('guide-start')).toBeInTheDocument()
        // the plates are the board's: each name where the board seats it, with its team. The board deals under real timers:
        // mounted under fake ones, motion's frame loop would wait on a frame the next test never runs
        vi.useRealTimers()
        click(button('Take a seat'))
        for (const [position, name] of plates) {
            const seat = document.querySelector<HTMLElement>(`[data-testid^="seat-"][data-position="${position}"]`)!
            expect(seat.querySelector('.board-seat__label'), position).toHaveTextContent(new RegExp(`^${name}$`))
            const team = cast.querySelector(`[data-position="${position}"] .board-seat__team`)!.className
            expect(seat.querySelector('.board-seat__team')!.className, position).toBe(team)
        }
        // the picture's D is true: the board deals hand 1 from my seat
        expect(document.querySelector('[data-testid^="seat-"][data-position="me"] [data-testid="dealer-chip"]')).not.toBeNull()
        expect(document.querySelectorAll('[data-testid="dealer-chip"]')).toHaveLength(1)
    })

    test('on a short landscape window (667×323) the start card is the tighter one, and the felt keeps no padding above or under it', () => {
        windowOf(667, 323)
        renderLearn()
        expect(screen.getByTestId('guide-start')).toHaveAttribute('data-compact', 'true')
        expect(screen.getByTestId('guide-start').parentElement).toHaveClass('px-2', 'py-0')
        cleanup()
        windowOf(375, 812)
        renderLearn()
        expect(screen.getByTestId('guide-start')).not.toHaveAttribute('data-compact')
        expect(screen.getByTestId('guide-start').parentElement).toHaveClass('p-4')
    })

    test('the opener: my plate says Stipe until his line, then Ti', async () => {
        fake()
        renderLearn()
        click(button('Take a seat'))
        // from the hand's first render, so nothing fades from Ti to Stipe
        expect(plate('ti')).toHaveTextContent(/^Stipe$/)
        await reach('dalje')
        // Ivo passes (his bid's own bubble), and Stipe says his line from my seat
        expect(bubbleOf('ivo')).toHaveLength(1)
        expect(bubbleOf('ivo')[0]).toHaveTextContent(`Ivo${en.guide.bid.pass}`)
        expect(bubbleOf('ti')).toHaveLength(1)
        expect(bubbleOf('ti')[0]).toHaveTextContent(`Stipe${en.guide.beat.dalje[0]}`)
        expect(plate('ti')).toHaveTextContent(/^Stipe$/)
        expect(said()).toHaveTextContent(`Ivo: ${en.guide.bid.pass}`)
        expect(said()).toHaveTextContent(`Stipe: ${en.guide.beat.dalje[0]}`)
        expect(screen.getAllByTestId('guide-beat').map((one) => one.dataset.lesson)).toEqual(['dalje'])

        // his line's hold ends: my plate turns into Ti ("You"), before my turn comes
        await advance(holdMs(en.guide.beat.dalje[0]))
        await advance(400)
        expect(plate('ti')).toHaveTextContent(/^You$/)
        expect(goal('mus')).toBeNull()
        // Mara and Ana pass, as bubbles, and the first puzzle is mine; no button pressed on the way
        await reach('mus')
        expect(bubbleOf('mara')[0]).toHaveTextContent(`Mara${en.guide.bid.pass}`)
        expect(bubbleOf('ana')[0]).toHaveTextContent(`Ana${en.guide.bid.pass}`)
        expect(said()).toHaveTextContent(`Mara: ${en.guide.bid.pass}`)
        expect(plate('ti')).toHaveTextContent(/^You$/)
    })

    test('S5: the cast\'s plates read Mara, Ivo and Ana for the whole hand, never the recording\'s ids', async () => {
        fake()
        renderLearn()
        click(button('Take a seat'))
        const cast = () => ['mara', 'ivo', 'ana'].map((id) => plate(id).textContent)
        expect(cast()).toEqual(['Mara', 'Ivo', 'Ana'])
        expect(plate('ti')).toHaveTextContent(/^Stipe$/)
        await reach('dalje')
        expect(cast()).toEqual(['Mara', 'Ivo', 'Ana'])
        // Stipe hands me the cards (my plate's cross-fade to Ti: the opener's test); the cast's names stay
        await reach('mus')
        expect(cast()).toEqual(['Mara', 'Ivo', 'Ana'])
        // through play to the hand's result
        await playHand1({ from: 'mus', until: 'challenge' })
        expect(cast()).toEqual(['Mara', 'Ivo', 'Ana'])
    })

    test('mus: the four suits ringed, the goal says Mus!', async () => {
        fake()
        renderLearn()
        await playHand1({ until: 'mus' })
        const bid = screen.getByRole('group', { name: 'Your bid' })
        const suits = ['Call Herc', 'Call Karo', 'Call Pik', 'Call Tref'].map((name) => within(bid).getByRole('button', { name }))
        suits.forEach((one) => expect(one).toHaveAttribute('data-marked', 'true'))
        // Dalje is the real rule's: the dealer must call
        expect(within(bid).getByRole('button', { name: 'Pass' })).toBeDisabled()
        const mus = goal('mus')!
        expect(within(mus).getByText(en.guide.goal.mus.goal)).toHaveClass('board-goal__title')
        expect(mus.querySelector('.board-goal__sub')).toBeNull()
        expect(within(mus).getByRole('button', { name: 'Why?' })).toHaveClass('board-goal__why')
        // on the board's goal room
        expect(screen.getByTestId('coach-goal')).toContainElement(mus)
        // said, and focus on the first ringed suit (it was on the board)
        expect(said()).toHaveTextContent(en.guide.goal.mus.goal)
        expect(suits[0]).toHaveFocus()

        // another suit: Mara says why Herc, and the bid isn't sent
        click(suits[1])
        expect(refusal()).toHaveTextContent(`Mara: ${en.guide.say.other.mus}`)
        expect(said()).toContainElement(refusal())
        expect(bubbleOf('mara')).toHaveLength(1)
        expect(bubbleOf('mara')[0]).toHaveTextContent(`Mara${en.guide.say.other.mus}`)
        await advance(2000)
        expect(goal('mus')).not.toBeNull()
        expect(screen.getByRole('group', { name: 'Your bid' })).toBeInTheDocument()
        expect(calls()).toEqual([['started']])
    })

    test('followSuit: four Tref lifted, the rest dimmed', async () => {
        fake()
        renderLearn()
        await playHand1({ until: 'followSuit' })
        const lifted = hand().filter((one) => one.hasAttribute('data-lifted'))
        expect(lifted.map((one) => one.dataset.card).sort()).toEqual(['TREF-BABA', 'TREF-DECKO', 'TREF-DESETKA', 'TREF-DEVETKA'])
        lifted.forEach((one) => expect(one).not.toHaveAttribute('data-dimmed'))
        const others = hand().filter((one) => !one.hasAttribute('data-lifted'))
        expect(others).toHaveLength(4)
        others.forEach((one) => expect(one).toHaveAttribute('data-dimmed', 'true'))
        // a lifted card says so; a dimmed one keeps its name and can be pressed (spec §6)
        expect(button('9 Tref, highlighted')).toBeEnabled()
        expect(button('10 Tref, highlighted')).toBeEnabled()
        expect(button('7 Herc')).toBeEnabled()
        // the goal: what to do and what makes the smart pick
        const line = goal('followSuit')!
        expect(within(line).getByText(en.guide.goal.followSuit.goal)).toHaveClass('board-goal__title')
        expect(within(line).getByText(en.guide.goal.followSuit.sub!)).toHaveClass('board-goal__sub')
        expect(said()).toHaveTextContent(`${en.guide.goal.followSuit.goal} ${en.guide.goal.followSuit.sub}`)
        // focus went to the first lifted card
        expect(document.activeElement).toHaveAttribute('data-lifted', 'true')
        expect(lifted).toContain(document.activeElement)
    })

    test('a dimmed card is refused by Ana, an allowed-not-best card by Mara, and nothing is sent', async () => {
        fake()
        renderLearn()
        await playHand1({ until: 'followSuit' })
        expect(tableCards()).toBe(3)
        click(button('7 Herc'))
        expect(refusal()).toHaveTextContent(`Ana: ${en.guide.say.illegal.followSuit}`)
        expect(bubbleOf('ana')).toHaveLength(1)
        expect(bubbleOf('ana')[0]).toHaveTextContent(`Ana${en.guide.say.illegal.followSuit}`)
        // the card starts toward the trick and comes back
        expect(button('7 Herc')).toHaveAttribute('data-slide', '1')
        // the same refusal again is said again: a new node, a new bubble
        const first = refusal()
        const bubble = bubbleOf('ana')[0]
        click(button('7 Herc'))
        expect(refusal()).not.toBe(first)
        expect(refusal()).toHaveTextContent(`Ana: ${en.guide.say.illegal.followSuit}`)
        expect(screen.getAllByTestId('guide-refusal')).toHaveLength(1)
        await advance(0)
        expect(bubbleOf('ana').at(-1)).not.toBe(bubble)

        click(button('10 Tref, highlighted'))
        expect(refusal()).toHaveTextContent(`Mara: ${en.guide.say.other.followSuit}`)
        expect(button('10 Tref, highlighted')).toHaveAttribute('data-slide', '1')
        // a challenge before the foul: the real rule, from Mara
        click(button('Challenge'))
        expect(refusal()).toHaveTextContent(`Mara: ${en.guide.say.challengeEarly}`)

        // nothing went: the trick, my hand, the step and the counts are as they were
        await advance(5000)
        expect(goal('followSuit')).not.toBeNull()
        expect(tableCards()).toBe(3)
        expect(hand()).toHaveLength(8)
        expect(calls()).toEqual([['started']])
    })

    test('bela: the Kralj without bela and the Baba each get their line; a challenge after the foul, and at padanje on time', async () => {
        fake()
        renderLearn()
        await playHand1({ until: 'bela' })
        expect(hand().filter((one) => one.hasAttribute('data-lifted')).map((one) => one.dataset.card).sort()).toEqual(['HERC-BABA', 'HERC-KRALJ'])
        click(button('Kralj Herc, highlighted'))
        click(button('Play'))
        expect(refusal()).toHaveTextContent(`Mara: ${en.guide.say.bela}`)
        // the prompt stays for the right answer
        expect(button('Play + Bela')).toBeInTheDocument()
        click(button('Baba Herc, highlighted'))
        expect(refusal()).toHaveTextContent(`Mara: ${en.guide.say.other.bela}`)
        click(button('Challenge'))
        expect(refusal()).toHaveTextContent(`Mara: ${en.guide.say.challengeFoul}`)
        expect(tableCards()).toBe(3)

        await playHand1({ from: 'bela', until: 'padanje' })
        await resultRises()
        click(within(handResult()).getByRole('button', { name: 'Challenge' }))
        // the hand is over: its 10 seconds are the real time to challenge (Ruling 70)
        expect(refusal()).toHaveTextContent(`Mara: ${en.guide.say.challengeNow}`)
        expect(within(handResult()).getByText('Fell! You fell.')).toBeInTheDocument()
    })

    test('a beat shows its bubbles and moves on by itself; a tap on the felt ends it, the menu pauses it', async () => {
        fake()
        renderLearn()
        await playHand1({ until: 'zvanja' })
        const [first, second] = en.guide.beat.zvanja
        expect(bubbleOf('mara')).toHaveLength(1)
        expect(bubbleOf('mara')[0]).toHaveTextContent(`Mara${first}`)
        // Ivo's line waits for Mara's
        expect(bubbleOf('ivo')).toHaveLength(0)
        const lines = screen.getAllByTestId('guide-beat')
        expect(lines.map((one) => [one.dataset.lesson, one.textContent])).toEqual([['zvanja', `Mara: ${first}`], ['zvanja', `Ivo: ${second}`]])
        lines.forEach((one) => expect(said()).toContainElement(one))
        // no goal, no lift at a beat
        expect(screen.queryByTestId('guide-goal')).toBeNull()
        await advance(holdMs(first))
        expect(bubbleOf('ivo')).toHaveLength(1)
        expect(bubbleOf('ivo')[0]).toHaveTextContent(`Ivo${second}`)
        // nothing to press: the table goes on to the first card by itself
        await reach('followSuit')
        expect(screen.queryAllByTestId('guide-beat')).toHaveLength(0)

        // the foul: a tap on the felt ends its hold at once, and the table goes on
        await playHand1({ from: 'followSuit', until: 'foul' })
        expect(tableCards()).toBe(2)
        await advance(1000)
        expect(tableCards()).toBe(2)
        click(document.querySelector<HTMLElement>('.board-area')!)
        await advance(1000)
        expect(tableCards()).toBe(3)

        // the foul seen: the game menu pauses the hold, and closing it lets it run out
        await playHand1({ from: 'bela', until: 'foulSeen' })
        expect(tableCards()).toBe(1)
        click(button('Game menu'))
        await advance(10_000)
        expect(tableCards()).toBe(1)
        expect(screen.getAllByTestId('guide-beat').map((one) => one.dataset.lesson)).toEqual(['foulSeen'])
        click(within(screen.getByRole('dialog', { name: 'Game menu' })).getByRole('button', { name: 'Close' }))
        await reach('followAfterCut')
        expect(tableCards()).toBe(3)
    })

    test.each([['Enter', 'Enter'], ['Space', ' ']])('final review M1 (§6, US-22): after mus the bid panel goes with focus on its suit, focus comes back to the board region, and %s there ends zvanja\'s hold', async (_, key) => {
        /** From zvanja's lines to the next move (followSuit), with `key` pressed where focus is as they show, or none. */
        const toFollowSuit = async (pressed: string | null) => {
            fake()
            renderLearn()
            await playHand1({ until: 'zvanja' })
            // not <body>: the board region, whose Enter or Space ends a hold
            expect(table()).toHaveFocus()
            const from = Date.now()
            if (pressed) fireEvent.keyDown(document.activeElement!, { key: pressed })
            await reach('followSuit')
            const ms = Date.now() - from
            cleanup()
            vi.useRealTimers()
            return ms
        }
        const held = await toFollowSuit(null)
        // the hold ends at once; the table then waits only for play to open (the declarations' window), so the first card
        // comes sooner, though not by the whole hold
        expect(await toFollowSuit(key)).toBeLessThan(held)
    })

    test('Zašto? opens the rule sheet and pauses the table', async () => {
        fake()
        renderLearn()
        await playHand1({ until: 'mustTrump' })
        // the first trick is in the deck
        expect(deck()).toHaveAttribute('data-count', '4')
        click(within(goal('mustTrump')!).getByRole('button', { name: 'Why?' }))
        const sheet = screen.getByRole('dialog', { name: en.guide.goal.mustTrump.goal })
        expect(within(sheet).getByText(en.guide.why.text.mustTrump)).toBeInTheDocument()
        const rules = within(sheet).getByRole('link', { name: 'More in the Rules ›' })
        expect(rules).toHaveAttribute('href', '/rules#rules-playing')
        expect(rules).toHaveAttribute('target', '_blank')
        // a 44-px target, as every standalone link
        expect(rules).toHaveClass('inline-flex', 'min-h-11', 'items-center')

        // the table waits while it is open: even the right card, pressed under it, goes nowhere yet
        expect(tableCards()).toBe(3)
        click(button('7 Herc, highlighted'))
        await advance(5000)
        expect(tableCards()).toBe(3)
        expect(goal('lead')).toBeNull()
        click(within(sheet).getByRole('button', { name: 'Close' }))
        await reach('lead')
        expect(tableCards()).toBe(4)
        expect(screen.queryByRole('dialog')).toBeNull()
    })

    test('the whole hand by DO reaches the finish with the deck at 32', async () => {
        fake()
        renderLearn()
        await playHand1({ until: 'padanje' })
        // the last trick is in: the deck is full before padanje's lines
        expect(deck()).toHaveAttribute('data-count', '32')
        expect(screen.getAllByTestId('guide-beat').map((one) => one.textContent)).toEqual([`Ivo: ${en.guide.beat.padanje[0]}`, `Mara: ${en.guide.beat.padanje[1]}`])
        await resultRises()
        expect(screen.getAllByTestId('guide-beat').map((one) => one.dataset.lesson)).toEqual(['padanje', 'padanje'])
        // the fall, as the hand result's tag; it says what is true here (spec §1.4 Padanje)
        expect(within(handResult()).getByText('Fell! You fell.')).toBeInTheDocument()
        expect(within(handResult()).getByText('Next hand shortly')).toBeInTheDocument()

        // the challenge: ringed on the hand result, the goal says so, and focus is on it
        await playHand1({ from: 'padanje', until: 'challenge' })
        const challenge = within(handResult()).getByRole('button', { name: 'Challenge' })
        expect(challenge).toHaveAttribute('data-marked', 'true')
        expect(goal('challenge')).toHaveTextContent(en.guide.goal.challenge.goal)
        expect(challenge).toHaveFocus()

        await playHand1({ from: 'challenge', until: 'foulFound' })
        // the right challenge's banner, then the hand result says it, while foulFound's lines still hold
        await advanceUntil(() => screen.queryByRole('heading', { name: 'Foul found: Team A takes the hand' }) !== null, 'the foul found')
        expect(screen.getAllByTestId('guide-beat').map((one) => one.dataset.lesson)).toEqual(['foulFound', 'foulFound'])
        expect(within(handResult()).queryByText('Fell! You fell.')).not.toBeInTheDocument()
        await playHand1({ from: 'foulFound' })
        expect(within(finish()).getByRole('heading', { level: 1, name: en.guide.finish.title })).toHaveFocus()
        expect(finish().querySelectorAll('[data-slot][data-got]')).toHaveLength(32)
        expect(within(finishDeck()).getAllByRole('button')).toHaveLength(32)
        expect(within(finish()).getByText(en.guide.finish.tap)).toBeInTheDocument()
        expect(table()).toBeNull()
    })

    test('the finish arrives with the trump Decko picked and its points shown (M3); tapping a card shows its points', async () => {
        fake()
        renderLearn()
        await playHand1()
        const slots = within(finishDeck()).getAllByRole('button')
        expect(slots).toHaveLength(32)
        // a face on every slot: the card art (spec §5.9), not a suit block
        slots.forEach((slot) => expect(slot.querySelector('.ui-card'), slot.getAttribute('aria-label')!).not.toBeNull())
        // hand 1's trump is Herc: its Decko, bela's most surprising number, before any tap
        const points = screen.getByTestId('guide-points')
        expect(points).toHaveTextContent(/^Decko Herc: 20 in trump, 2 otherwise$/)
        expect(points).toHaveAttribute('aria-live', 'polite')
        expect(within(finishDeck()).getByRole('button', { name: 'Decko Herc' })).toHaveAttribute('aria-pressed', 'true')
        // the trump row says so
        expect(finishDeck().querySelector('[data-trump-tag]')!.nextElementSibling).toHaveAttribute('data-row', 'HERC')
        click(within(finishDeck()).getByRole('button', { name: '9 Karo' }))
        expect(points).toHaveTextContent('9 Karo: 14 in trump, 0 otherwise')
        expect(within(finishDeck()).getAllByRole('button', { pressed: true })).toEqual([within(finishDeck()).getByRole('button', { name: '9 Karo' })])
    })

    test('on a short upright phone (360×640) the finish keeps only 8 px of felt above and under it (fix round 1, I1)', async () => {
        fake()
        renderLearn()
        await playHand1({ until: 'foulFound' })
        // the window as the finish shows: the board's own size is read at mount and on resize, so it plays on unchanged
        windowOf(360, 640)
        await playHand1({ from: 'foulFound' })
        expect(finish()).toHaveAttribute('data-layout', 'narrowShort')
        expect(finish().parentElement).toHaveClass('px-4', 'py-2')
        // the start card keeps its felt: only the finish needs the room
        click(button('Replay Bela school'))
        expect(screen.getByTestId('guide-start').parentElement).toHaveClass('p-4')
    })

    test('on a phone under 640 tall (375×553) the finish keeps no felt above and under it, so Exit stays whole on screen (11.7a, editor 10)', async () => {
        fake()
        renderLearn()
        await playHand1({ until: 'foulFound' })
        windowOf(375, 553)
        await playHand1({ from: 'foulFound' })
        expect(finish()).toHaveAttribute('data-layout', 'narrowLow')
        expect(finish().parentElement).toHaveClass('px-4', 'py-0')
        click(button('Replay Bela school'))
        expect(screen.getByTestId('guide-start').parentElement).toHaveClass('p-4')
    })

    test('the finish closes the story (C3, C8): the score as the recording ends it, and Stipe\'s coffee, said once', async () => {
        fake()
        renderLearn()
        await playHand1()
        // the recording's last view: its team scores, mine first (no fixed 232 here)
        const views = (hand1 as unknown as Recording).frames.filter((frame) => frame.channel === 'private').map((frame) => frame.body.publicPart!)
        const last = views.at(-1)!
        const mineA = last.teamA.some((seat) => seat.id === hand1.me)
        const [us, them] = mineA ? [last.teamAScore, last.teamBScore] : [last.teamBScore, last.teamAScore]
        expect(screen.getByTestId('guide-score')).toHaveTextContent(new RegExp(`^Mi${us}·Vi${them}$`))
        // Stipe back over the heading, for the eye; the live region says his line, once
        expect(screen.getByTestId('guide-coffee')).toHaveTextContent(`Stipe${en.guide.finish.coffee}`)
        const line = `Stipe: ${en.guide.finish.coffee}`
        const spokenOnce = within(said()).getByText(line)
        // the hand's lines are gone with the board: the region holds his line alone
        expect(said().children).toHaveLength(1)
        // a tap, and time, change nothing there: the same node, so nothing is said again
        click(within(finishDeck()).getByRole('button', { name: '9 Karo' }))
        await advance(10_000)
        expect(within(said()).getByText(line)).toBe(spokenOnce)
        expect(said().children).toHaveLength(1)
        // Replay: the line goes with the finish
        click(button('Replay Bela school'))
        expect(said().textContent).toBe('')
    })

    test('Ponovi goes back to the start card with an empty deck', async () => {
        fake()
        renderLearn()
        await playHand1()
        click(button('Replay Bela school'))
        expect(screen.getByTestId('guide-start')).toBeInTheDocument()
        expect(button('Take a seat')).toHaveFocus()
        click(button('Take a seat'))
        expect(deck()).toHaveAttribute('data-count', '0')
        expect(plate('ti')).toHaveTextContent(/^Stipe$/)
        await reach('dalje')
        expect(bubbleOf('ti')[0]).toHaveTextContent(en.guide.beat.dalje[0])
    })

    test('Exit goes Home for a member and to / for a visitor, with its line', async () => {
        for (const role of ROLES) {
            Object.assign(auth, { isAuthenticated: role.isAuthenticated, guest: role.guest })
            const user = userEvent.setup()

            renderLearn()
            expect(button('Exit'), role.name).toHaveAccessibleDescription(role.line)
            expect(screen.getByText(role.line)).toBeVisible()
            await user.click(button('Exit'))
            expect(screen.getByText(`at ${role.to}`), role.name).toBeInTheDocument()
            cleanup()

            // on the board, beside the deck; off a phone (jsdom lays out as a desktop) its destination shows in one short
            // row (M5), and Exit still says the whole way
            renderLearn()
            await user.click(button('Take a seat'))
            const exit = within(screen.getByTestId('coach-exit')).getByRole('button', { name: 'Exit' })
            expect(exit, role.name).toHaveAccessibleDescription(role.line)
            expect(within(screen.getByTestId('coach-exit')).getByText(role.line)).toHaveClass('sr-only')
            expect(screen.getByTestId('coach-exit').querySelector('.board-lesson__exit-line')!.textContent, role.name).toBe(role.short)
            await user.click(exit)
            expect(screen.getByText(`at ${role.to}`), role.name).toBeInTheDocument()
            cleanup()

            renderLearn()
            await user.click(button('Take a seat'))
            await user.click(button('Game menu'))
            const menu = screen.getByRole('dialog', { name: 'Game menu' })
            expect(within(menu).queryByRole('button', { name: 'Back to home' })).not.toBeInTheDocument()
            expect(within(menu).getByText(role.note)).toBeInTheDocument()
            await user.click(within(menu).getByRole('button', { name: 'Exit' }))
            expect(screen.getByText(`at ${role.to}`), role.name).toBeInTheDocument()
            cleanup()
        }
    })

    test('the finish goes on: hand 2, again, or out', async () => {
        // signed out: a guest first (as the landing's Botovi), then the bot game
        fake()
        renderLearn()
        await playHand1()
        expect(within(finish()).getByText(en.guide.finish.guest)).toBeInTheDocument()
        expect(button('Exit')).toHaveAccessibleDescription('Back to the start page')
        bots.startBotGame.mockResolvedValue({ gameId: 'g7' })
        click(button('Play hand 2'))
        await advance(0)
        expect(authService.startGuest).toHaveBeenCalledTimes(1)
        expect(authService.startGuest).toHaveBeenCalledWith('en')
        expect(bots.startBotGame).toHaveBeenCalledTimes(1)
        expect(screen.getByText('at /game/g7?guide=1')).toBeInTheDocument()
        cleanup()
        vi.useRealTimers()

        // a member: no guest; a refusal says what happened, the finish stays; Replay goes back to the start card
        Object.assign(auth, { isAuthenticated: true, guest: false })
        fake()
        renderLearn()
        await playHand1()
        expect(screen.queryByText(en.guide.finish.guest)).not.toBeInTheDocument()
        expect(button('Exit')).toHaveAccessibleDescription('Back to Home')
        // the finish keeps the whole sentence, shown (M5: only the board's is short)
        expect(within(finish()).getByText('Back to Home')).toBeVisible()
        bots.startBotGame.mockRejectedValue(new ApiError({ message: 'Service unavailable', status: 503 }))
        click(button('Play hand 2'))
        await advance(0)
        expect(authService.startGuest).toHaveBeenCalledTimes(1)
        expect(screen.getByRole('alert')).toHaveTextContent("Bots aren't available right now. Try again later.")
        expect(button('Play hand 2')).toBeEnabled()
        click(button('Replay Bela school'))
        expect(screen.getByRole('heading', { level: 1, name: en.guide.start.title })).toBeInTheDocument()
        expect(button('Take a seat')).toBeInTheDocument()
        cleanup()
        vi.useRealTimers()

        // a guest: the finish's Exit goes to the start page
        Object.assign(auth, { isAuthenticated: true, guest: true })
        fake()
        renderLearn()
        await playHand1()
        expect(screen.queryByText(en.guide.finish.guest)).not.toBeInTheDocument()
        click(button('Exit'))
        expect(screen.getByText('at /')).toBeInTheDocument()
    })

    test('Croatian: the start card, a goal, a beat, a refusal and the lifted label', async () => {
        setLang('hr')
        try {
            renderLearn()
            expect(screen.getByRole('heading', { level: 1, name: 'ŠKOLA BELE' })).toBeInTheDocument()
            expect(screen.getByText('Jedno dijeljenje. Oko tri minute.')).toBeInTheDocument()
            expect(button('Izađi')).toHaveAccessibleDescription('Natrag na početnu stranicu')
            fake()
            click(button('Sjedni za stol'))
            expect(plate('ti')).toHaveTextContent(/^Stipe$/)
            await reach('dalje')
            expect(said()).toHaveTextContent('Ivo: Dalje.')
            expect(said()).toHaveTextContent('Stipe: Idem po kavu. Igraj ti.')
            await reach('mus')
            expect(goal('mus')).toHaveTextContent('Mus! Moraš zvati adut.Zašto?')
            click(button('Zovi Herc'))
            await reach('zvanja')
            expect(said()).toHaveTextContent('Mara: Četiri Trefa zaredom: zvanje od 50!')
            await reach('followSuit')
            expect(goal('followSuit')).toHaveTextContent('Odgovori na boju.Ne daj im bodove.Zašto?')
            expect(said()).toHaveTextContent('Odgovori na boju. Ne daj im bodove.')
            expect(button('9 Tref, označeno')).toHaveAttribute('data-lifted', 'true')
            click(button('7 Herc'))
            expect(refusal()).toHaveTextContent('Ana: E, ne može! Imaš Tref.')
            cleanup()
        } finally {
            setLang('en')
        }
    })
})

describe("the guide's counts (open beta spec §9)", () => {
    test('the guide counts its start at Sjedni za stol and hand 1 when the finish shows, once each per run', async () => {
        fake()
        renderLearn()
        // opening the guide isn't starting it
        expect(calls()).toEqual([])
        click(button('Take a seat'))
        expect(calls()).toEqual([['started']])
        await playHand1({ from: LESSONS[0] })
        expect(finish()).toBeInTheDocument()
        expect(calls()).toEqual([['started'], ['hand1']])
        // Replay: the start card again, and nothing counted until the next deal starts a new run
        click(button('Replay Bela school'))
        expect(screen.getByTestId('guide-start')).toBeInTheDocument()
        expect(calls()).toHaveLength(2)
        click(button('Take a seat'))
        expect(calls()).toEqual([['started'], ['hand1'], ['started']])
        await advance(1000)
        click(within(screen.getByTestId('coach-exit')).getByRole('button', { name: 'Exit' }))
        expect(screen.getByText('at /')).toBeInTheDocument()
        expect(calls()).toHaveLength(3)
    })

    test('opening the guide, and leaving from the start card, counts nothing', async () => {
        const user = userEvent.setup()
        renderLearn()
        await user.click(button('Exit'))
        expect(screen.getByText('at /')).toBeInTheDocument()
        expect(calls()).toEqual([])
    })

    test('a count that never answers holds nothing up', async () => {
        counts.reportGuideEvent.mockImplementation(() => new Promise(() => {}))
        fake()
        renderLearn()
        await playHand1()
        expect(finish()).toBeInTheDocument()
        expect(calls()).toEqual([['started'], ['hand1']])
        // the finish's way on is the learner's own request: no count
        bots.startBotGame.mockResolvedValue({ gameId: 'g7', lobbyId: 'l7' })
        click(button('Play hand 2'))
        await advance(0)
        expect(screen.getByText('at /game/g7?guide=1')).toBeInTheDocument()
        expect(calls()).toHaveLength(2)
    })
})

describe('the finish starts hand 2 (open beta §7.3, §8; redesign §5.9)', () => {
    test('one primary, Play hand 2; Replay and Exit stay; the guest line for a visitor', async () => {
        fake()
        renderLearn()
        await playHand1()
        expect(button('Play hand 2')).toHaveClass('ui-btn--primary')
        expect(button('Replay Bela school')).toHaveClass('ui-btn--secondary')
        expect(button('Exit')).toBeInTheDocument()
        expect(screen.getAllByRole('button').filter((one) => one.classList.contains('ui-btn--primary'))).toEqual([button('Play hand 2')])
        expect(within(finish()).getByText(en.guide.finish.guest)).toBeInTheDocument()
    })

    test('Play hand 2 opens the game in guide mode', async () => {
        bots.startBotGame.mockResolvedValue({ gameId: 'g7', lobbyId: 'l7' })
        for (const member of [false, true]) {
            Object.assign(auth, { isAuthenticated: member, guest: false })
            vi.mocked(authService.startGuest).mockClear()
            bots.startBotGame.mockClear()
            fake()
            renderLearn()
            await playHand1()
            click(button('Play hand 2'))
            await advance(0)
            expect(authService.startGuest, member ? 'a member' : 'signed out').toHaveBeenCalledTimes(member ? 0 : 1)
            expect(bots.startBotGame).toHaveBeenCalledTimes(1)
            expect(screen.getByText('at /game/g7?guide=1')).toBeInTheDocument()
            cleanup()
            vi.useRealTimers()
        }
    })

    test('a failed start keeps a way on (spec §8): the limit, the bots away, a guest that can’t be made, and a game already running', async () => {
        const stillThere = (line: string) => {
            expect(screen.getByRole('alert'), line).toHaveTextContent(line)
            expect(button('Play hand 2'), line).toBeEnabled()
            expect(button('Replay Bela school'), line).toBeEnabled()
            expect(button('Exit'), line).toBeEnabled()
        }
        // signed out: each refusal says what happened, and Play hand 2 tries again
        fake()
        renderLearn()
        await playHand1()
        bots.startBotGame
            .mockRejectedValueOnce(new ApiError({ status: 429, message: 'Too many requests, try again later', code: 'RATE_LIMITED' }))
            .mockRejectedValueOnce(new ApiError({ status: 503, message: 'Service Unavailable' }))
        click(button('Play hand 2'))
        await advance(0)
        stillThere('Too many tries. Wait a little, then try again.')
        click(button('Play hand 2'))
        await advance(0)
        stillThere("Bots aren't available right now. Try again later.")
        // the guest can't be made: the same limit's line
        vi.mocked(authService.startGuest).mockRejectedValueOnce(new ApiError({ status: 429, message: 'Too many requests, try again later', code: 'RATE_LIMITED' }))
        click(button('Play hand 2'))
        await advance(0)
        stillThere('Too many tries. Wait a little, then try again.')
        expect(bots.startBotGame).toHaveBeenCalledTimes(2)
        // a retry starts the game
        bots.startBotGame.mockResolvedValueOnce({ gameId: 'g7', lobbyId: 'l7' })
        click(button('Play hand 2'))
        await advance(0)
        expect(screen.getByText('at /game/g7?guide=1')).toBeInTheDocument()
        cleanup()
        vi.useRealTimers()

        // a member with a game running: the way back to it, as a plain game; nothing is asked before the refusal
        Object.assign(auth, { isAuthenticated: true, guest: false })
        const active = vi.spyOn(userService, 'getActiveGame').mockResolvedValue('g-old')
        fake()
        renderLearn()
        await playHand1()
        expect(active).not.toHaveBeenCalled()
        expect(screen.queryByRole('button', { name: 'Return to your game' })).not.toBeInTheDocument()
        bots.startBotGame.mockRejectedValueOnce(new ApiError({ status: 409, message: 'You already have a game in progress', code: 'ALREADY_IN_GAME' }))
        click(button('Play hand 2'))
        await advance(0)
        stillThere('You already have a game in progress. Go back to it first.')
        expect(active).toHaveBeenCalledTimes(1)
        // the likely next step is the running game: it becomes the main button, and Play hand 2 a smaller one (spec §8)
        expect(button('Return to your game')).toHaveClass('ui-btn--primary')
        expect(button('Play hand 2')).toHaveClass('ui-btn--secondary')
        expect(screen.getAllByRole('button').filter((one) => one.classList.contains('ui-btn--primary'))).toEqual([button('Return to your game')])
        click(button('Return to your game'))
        expect(screen.getByText('at /game/g-old')).toBeInTheDocument()
    })

    test('hand 2 refused by the capacity gate (GUESTS_PAUSED, NEW_GAMES_PAUSED) keeps the bots-away line, and Play hand 2 tries again (capacity spec §8)', async () => {
        fake()
        renderLearn()
        await playHand1()
        for (const code of ['GUESTS_PAUSED', 'NEW_GAMES_PAUSED']) {
            bots.startBotGame.mockRejectedValueOnce(new ApiError({ status: 503, message: 'Refused', code }))
            click(button('Play hand 2'))
            await advance(0)
            expect(screen.getByRole('alert'), code).toHaveTextContent("Bots aren't available right now. Try again later.")
            expect(screen.queryByRole('region', { name: 'Lots of players right now' }), code).not.toBeInTheDocument()
            expect(screen.queryByRole('region', { name: 'New games are paused for a moment' }), code).not.toBeInTheDocument()
            expect(button('Play hand 2'), code).toBeEnabled()
        }
        // sent with the guide mark each time (capacity spec §4.4)
        expect(bots.startBotGame).toHaveBeenCalledTimes(2)
        expect(bots.startBotGame.mock.calls).toEqual([[{ guide: true }], [{ guide: true }]])
    })

    test('Croatian: the finish', async () => {
        fake()
        renderLearn()
        await playHand1()
        try {
            act(() => setLang('hr'))
            expect(screen.getByRole('heading', { level: 1, name: 'ŠPIL JE TVOJ.' })).toBeInTheDocument()
            expect(screen.getByText('Dirni kartu, vidi koliko nosi.')).toBeInTheDocument()
            expect(screen.queryByText('Sve 32 karte jednog dijeljenja su u tvom špilu.')).not.toBeInTheDocument()
            expect(screen.getByText('Igrat ćeš kao gost, račun ti ne treba.')).toBeInTheDocument()
            expect(button('Igraj drugo dijeljenje')).toBeInTheDocument()
            expect(button('Ponovi Školu bele')).toBeInTheDocument()
            expect(screen.getByTestId('guide-coffee')).toHaveTextContent('StipeEvo kave. Mjesto je tvoje.')
            expect(said()).toHaveTextContent('Stipe: Evo kave. Mjesto je tvoje.')
            expect(within(finish()).getByText('adut')).toBeInTheDocument()
            // the trump Decko, picked on arrival
            expect(screen.getByTestId('guide-points')).toHaveTextContent('Dečko Herc: u adutu 20, inače 2')
            click(within(finish()).getByRole('button', { name: '9 Karo' }))
            expect(screen.getByTestId('guide-points')).toHaveTextContent('9 Karo: u adutu 14, inače 0')
            cleanup()
        } finally {
            setLang('en')
        }
    })
})
