import { splitRaids, type StoredRaid } from './economy'
import type { DashboardEntry } from './entries'

const HOUR = 60 * 60
const DAY = 24 * HOUR
/** from here on an item is urgent: it's shown first and, for plans, alerted */
export const URGENT = 80

export interface EnergyAmount {
    type: string
    amount: number
    max: number
    /** seconds until it's full; 0 when it already is */
    fullIn: number
    secondsPerPoint: number
}

export interface FocusInput {
    now: number
    energies: EnergyAmount[]
    league?: {endsAt: number, fightsLeft: number, updatedAt: number}
    seasonEndsAt?: number
    /** the entries that aren't hidden */
    entries: DashboardEntry[]
    /** what the game marks on its menu, from the last visit to the home screen */
    flags?: {updatedAt: number, values: Record<string, string>}
    /** today's daily goals: the potions earned, the next chest and the goals not finished */
    goals?: {resetAt: number, potions: number, nextTier: number, left: number}
    raids?: StoredRaid[]
    /** the game's marks seen on any page, see RewardFlagsCollector */
    rewards?: Record<string, {state: string, at: number}>
}

export interface FocusItem {
    id: string
    score: number
    /** label and its data */
    key: string
    data: Record<string, string | number>
    /** when it stops mattering or becomes ready */
    at?: number
    href?: string
    /** the game's own name, see DashboardEntry */
    name?: string
    /** worth a notification the first time it shows up */
    alert?: boolean
}

// energies that are only spent in one place; the league and the season have their own plans
const ENERGY_PAGES: Record<string, string> = {
    quest: '/adventures.html',
    fight: '/map.html',
    worship: '/pantheon.html',
    drill: '/penta-drill-arena.html',
    reply: '/messenger.html',
    challenge: '/leagues.html',
    kiss: '/season-arena.html',
}
// the menu marks that mean there's something to do, and where
const FLAG_PAGES: Record<string, string> = {
    'pvp-arena': '/pvp-arena.html',
    'god-path': '/god-path.html',
}
const FLAGS_FRESH_FOR = 2 * HOUR
// the buttons whose `reward` mark means a reward waiting to be claimed there (seen in the game's menus)
export const REWARD_PAGES: Record<string, string> = {
    leaderboard: '/leagues.html',
    season: '/season.html',
    penta_drill: '/penta-drill.html',
    'pvp-arena': '/pvp-arena.html',
    activities: '/activities.html',
    clubs: '/clubs.html',
    'god-path': '/god-path.html',
    'path-of-valor': '/path-of-valor.html',
    'path-of-glory': '/path-of-glory.html',
}
// a mark is only as good as the last visit: after this long it may already be claimed
const REWARDS_FRESH_FOR = 12 * HOUR
const GOALS_WARNING = 6 * HOUR

/** How many fights the energy gives until `endsAt`: what there is now plus what regenerates */
export const fightsUntil = ({amount, secondsPerPoint}: EnergyAmount, now: number, endsAt: number) =>
    // it stops at the maximum only if it isn't spent, and this is a plan to spend it
    amount + (secondsPerPoint > 0 ? Math.floor(Math.max(0, endsAt - now) / secondsPerPoint) : 0)

const deadlineScore = (left: number) => left <= 3 * HOUR ? 95 : left <= 12 * HOUR ? 75 : 55

/** What deserves attention now, the most urgent first: energies being wasted, competitions about to end with fights left, timers that are ready */
export const buildFocus = ({now, energies, league, seasonEndsAt, entries, flags, goals, raids = [], rewards = {}}: FocusInput): FocusItem[] => {
    const items: FocusItem[] = []

    // a raid of a girl not owned yet: its first shards go fast
    splitRaids(raids, now).upcoming.filter(({start}) => start - now <= HOUR).forEach(({id_raid, start, name}) => {
        items.push({id: `raidStart_${id_raid}`, score: 45, key: 'focusRaidStart', data: {}, at: start, href: '/love-raids.html', name, alert: start - now <= 15 * 60})
    })
    const energy = (type: string) => energies.find(candidate => candidate.type === type)

    const challenge = energy('challenge')
    const leagueLeft = league ? league.endsAt - now : 0
    const leaguePlan = !!league && leagueLeft > 0 && leagueLeft <= DAY && league.fightsLeft > 0 && !!challenge
    if (leaguePlan) {
        const possible = Math.min(league!.fightsLeft, fightsUntil(challenge!, now, league!.endsAt))
        items.push({
            id: 'leaguePlan',
            score: deadlineScore(leagueLeft),
            key: possible < league!.fightsLeft ? 'focusLeagueShort' : 'focusLeague',
            data: {fights: league!.fightsLeft, energy: challenge!.amount, regen: possible - Math.min(possible, challenge!.amount), possible, updatedAt: league!.updatedAt},
            at: league!.endsAt,
            href: '/leagues.html',
            alert: leagueLeft <= 3 * HOUR && challenge!.amount > 0
        })
    }

    const kiss = energy('kiss')
    const seasonLeft = seasonEndsAt ? seasonEndsAt - now : 0
    const seasonPlan = seasonLeft > 0 && seasonLeft <= DAY && !!kiss && kiss.amount > 0
    if (seasonPlan) {
        items.push({
            id: 'seasonPlan',
            score: deadlineScore(seasonLeft),
            key: 'focusSeason',
            data: {energy: kiss!.amount, possible: fightsUntil(kiss!, now, seasonEndsAt!)},
            at: seasonEndsAt,
            href: '/season-arena.html',
            alert: seasonLeft <= 3 * HOUR
        })
    }

    // the potions of the goals are lost at the reset; worth it only while a chest is still missing
    const goalsLeftTime = goals ? goals.resetAt - now : 0
    const goalsPlan = goalsLeftTime > 0 && goalsLeftTime <= GOALS_WARNING && goals!.left > 0 && goals!.nextTier > goals!.potions
    if (goalsPlan) {
        items.push({
            id: 'goalsPlan',
            score: goalsLeftTime <= 3 * HOUR ? 75 : 50,
            key: 'focusGoals',
            data: {potions: goals!.potions, missing: goals!.nextTier - goals!.potions, count: goals!.left},
            at: goals!.resetAt,
            href: '/activities.html?tab=daily_goals',
            alert: goalsLeftTime <= 2 * HOUR
        })
    }

    energies.forEach(current => {
        const {type, amount, max, fullIn} = current
        if (!ENERGY_PAGES[type] || (type === 'challenge' && leaguePlan) || (type === 'kiss' && seasonPlan)) {return}
        if (amount >= max) {
            items.push({id: `energy_${type}`, score: 90, key: 'focusFull', data: {}, href: ENERGY_PAGES[type]})
        } else if (fullIn > 0 && fullIn <= HOUR) {
            items.push({id: `energy_${type}`, score: 60, key: 'focusFillsSoon', data: {}, at: now + fullIn, href: ENERGY_PAGES[type]})
        }
    })

    entries.forEach(entry => {
        const {id, kind, endsAt, href, name} = entry
        if (id.startsWith('energy_')) {return}
        if (kind === 'ready' && endsAt <= now) {
            items.push({id, score: 50, key: 'focusReady', data: {}, href, name})
        } else if (kind === 'deadline' && !(id === 'league' && leaguePlan) && !(id === 'season' && seasonPlan) && !(id === 'dailyGoals' && goalsPlan)) {
            const left = endsAt - now
            if (left <= DAY) {
                items.push({id, score: left <= 3 * HOUR ? 70 : 35, key: 'focusEnding', data: {}, at: endsAt, href, name})
            }
        }
    })

    if (flags && now - flags.updatedAt <= FLAGS_FRESH_FOR) {
        Object.entries(flags.values).forEach(([page, state]) => {
            if (state === 'action' && FLAG_PAGES[page]) {
                items.push({id: `flag_${page}`, score: 40, key: 'focusFlag', data: {}, href: FLAG_PAGES[page]})
            }
        })
    }

    Object.entries(rewards).forEach(([page, {state, at}]) => {
        if (state === 'reward' && REWARD_PAGES[page] && now - at <= REWARDS_FRESH_FOR) {
            items.push({id: `reward_${page}`, score: 60, key: `focusReward_${page}`, data: {}, href: REWARD_PAGES[page], alert: true})
        }
    })

    return items.sort((a, b) => b.score - a.score || (a.at ?? now) - (b.at ?? now))
}

export type Notified = Record<string, number>

/** The items to alert now, once each until they stop mattering; `notified` keeps when each one stops */
export const focusAlerts = (items: FocusItem[], notified: Notified, now: number) => {
    const kept: Notified = Object.fromEntries(Object.entries(notified).filter(([, until]) => until > now))
    const due = items.filter(({id, alert}) => alert && kept[id] === undefined)
    due.forEach(({id, at}) => {kept[id] = at ?? now + HOUR})
    return {due, notified: kept}
}
