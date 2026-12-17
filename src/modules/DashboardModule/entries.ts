import type { ActivitiesSnapshot } from '../../collectors/ActivitiesCollector'
import type { HomeSnapshot } from '../../collectors/HomeCollector'
import { lsKeys } from '../../common/Constants'

export interface DashboardEntry {
    id: string
    /** server timestamp in seconds; 0 when it's already ready and the exact moment is unknown */
    endsAt: number
    /** `ready`: something can be done once the time is over. `deadline`: it's lost once the time is over */
    kind: 'ready' | 'deadline'
    /** seconds before `endsAt` to alert */
    lead: number
    href?: string
    /** the game's own name, for the events that only it knows */
    name?: string
}

export interface EnergyState {
    type: string
    fullIn: number
}

export type PendingAlerts = Record<string, number>

type Read = (key: string) => any

const HOUR = 60 * 60
const MAX_ALERT_DELAY = 10 * 60

export const ENERGY_LINKS: Record<string, string> = {
    kiss: '/season-arena.html',
    challenge: '/leagues.html',
    worship: '/pantheon.html',
    drill: '/penta-drill-arena.html',
    reply: '/messenger.html',
}

// the ids that the event pages already used, so that hidden ones stay hidden
const EVENT_IDS: Record<string, string> = {event: 'event', mythic_event: 'mythicEvent'}

const min = (values: number[]) => values.length ? Math.min(...values) : undefined

/** The activities of today, nothing once they have started again */
export const getActivities = (read: Read, now: number): ActivitiesSnapshot | undefined => {
    const activities: ActivitiesSnapshot | null = read(lsKeys.ACTIVITIES)
    return activities && activities.resetAt > now ? activities : undefined
}
/** The goals not finished yet, if their potions still give a chest */
export const goalsLeft = ({goals, potions, tiers}: ActivitiesSnapshot) =>
    potions !== undefined && tiers.length && potions >= Math.max(...tiers) ? [] : goals.filter(({current, max}) => current < max)

/** What is left of today's goals: how many, their potions and the best chest they reach (0 if none) */
export const goalsReach = (activities: ActivitiesSnapshot) => {
    const left = goalsLeft(activities)
    const potionsLeft = left.reduce((sum, {potions}) => sum + potions, 0)
    const total = (activities.potions ?? 0) + potionsLeft
    const reach = Math.max(0, ...activities.tiers.filter(tier => tier <= total))
    return {left: left.length, potionsLeft, reach}
}

export const alertAt =({endsAt, lead}: DashboardEntry) => endsAt - lead
export const isReady = ({kind, endsAt}: DashboardEntry, now: number) => kind === 'ready' && endsAt <= now

/** Builds the entries from what the collectors have stored, so only for pages the player has visited */
export const collectEntries = (read: Read, energies: EnergyState[], now: number): DashboardEntry[] => {
    const entries: DashboardEntry[] = []

    const ready = (id: string, endsAt: unknown, href?: string) => {
        if (typeof endsAt === 'number') {
            entries.push({id, endsAt, kind: 'ready', lead: 0, href})
        }
    }
    const deadline = (id: string, endsAt: unknown, lead: number, href?: string, name?: string) => {
        if (typeof endsAt === 'number' && endsAt > now && !entries.some(entry => entry.id === id)) {
            entries.push({id, endsAt, kind: 'deadline', lead, href, name})
        }
    }
    const home: HomeSnapshot | null = read(lsKeys.HOME_SNAPSHOT)

    energies.forEach(({type, fullIn}) => ready(`energy_${type}`, fullIn > 0 ? now + fullIn : 0, ENERGY_LINKS[type]))

    const times = read(lsKeys.TRACKED_TIMES)
    if (times?.pop) {
        ready('pop', times.pop, '/activities.html?tab=pop')
    }
    times?.pachinko?.forEach(({type, time}: {type: string, time: unknown}) => ready(`pachinko_${type}`, time, '/pachinko.html'))
    ready('champions', min(Object.values<any>(times?.champs ?? {}).map(({time}) => time ?? 0)), '/champions-map.html')
    if (times?.clubChamp) {
        ready('clubChampion', times.clubChamp, '/club-champion.html')
    }
    // the newest of the market page and the home screen, the other one may be from an earlier restock
    const marketTimes = [read(lsKeys.MARKET_INFO)?.refreshTime, home?.marketAt].filter(time => typeof time === 'number')
    ready('market', marketTimes.length ? Math.max(...marketTimes) : undefined, '/shop.html')

    const boosters: {endAt: number}[] = read(lsKeys.BOOSTER_STATUS)?.normal ?? []
    deadline('booster', min(boosters.map(({endAt}) => endAt).filter(endAt => endAt > now)), 10 * 60, '/shop.html?type=player-stats&subtab=booster')

    const raids: {start: number, end: number}[] = read(lsKeys.RAIDS) ?? []
    deadline('raid', min(raids.filter(({start, end}) => start <= now && end > now).map(({end}) => end)), HOUR, '/love-raids.html')
    // the home screen has every event with its name; first, so that the older times of the event pages don't repeat them
    home?.events.forEach(({tab, type, name, endsAt}) => deadline(EVENT_IDS[type] ?? `event_${type}`, endsAt, HOUR, `/event.html?tab=${tab}`, name || undefined))
    deadline('event', read(lsKeys.EVENT_TIME), HOUR, '/event.html?tab=event')
    deadline('mythicEvent', read(lsKeys.MYTHIC_EVENT_TIME), HOUR, '/event.html?tab=mythic_event')
    deadline('season', read(lsKeys.SEASON_END_TIME), HOUR, '/season.html')
    deadline('league', read(lsKeys.LEAGUE_TIME), HOUR, '/leagues.html')
    deadline('pathOfValor', read(lsKeys.PATH_TIME_POV), HOUR, '/path-of-valor.html')
    deadline('pathOfGlory', read(lsKeys.PATH_TIME_POG), HOUR, '/path-of-glory.html')

    const stars: {count: number, first?: string} | null = read(lsKeys.STARS_READY)
    if (stars?.count) {
        ready('starsReady', 0, stars.first ? `/characters/${stars.first}` : '/characters.html')
    }

    const activities = getActivities(read, now)
    if (activities) {
        ready('missions', min(activities.missions.endsAt), '/activities.html?tab=missions')
        if (activities.contests.finished) {
            ready('contests', 0, '/activities.html?tab=contests')
        }
        if (goalsLeft(activities).length) {
            deadline('dailyGoals', activities.resetAt, 2 * HOUR, '/activities.html?tab=daily_goals')
        }
    }

    return entries.sort((a, b) => a.endsAt - b.endsAt)
}

// the home screen changes with every event, after this it's no longer trusted
const HOME_FRESH_FOR = 12 * HOUR

/** What the panel doesn't know, and the page that has it: the collectors only read the pages that are visited */
export const findMissingData = (read: Read, now: number) => {
    const times = read(lsKeys.TRACKED_TIMES)
    const home: HomeSnapshot | null = read(lsKeys.HOME_SNAPSHOT)
    const league = read(lsKeys.LEAGUE_TIPS)
    const checks: [string, string, boolean][] = [
        ['missing_home', '/home.html', !home || now - home.updatedAt > HOME_FRESH_FOR],
        ['missing_league', '/leagues.html', !league || league.endsAt <= now || league.fightsLeft === undefined],
        ['missing_season', '/season.html', !(Number(read(lsKeys.SEASON_END_TIME)) > now)],
        ['missing_activities', '/activities.html?tab=daily_goals', !getActivities(read, now)],
        ['missing_raids', '/love-raids.html', !(read(lsKeys.RAIDS) ?? []).some(({end}: {end: number}) => end > now)],
        ['missing_pop', '/activities.html?tab=pop', !times?.pop],
        ['missing_pachinko', '/pachinko.html', !times?.pachinko?.length],
        ['missing_champions', '/champions-map.html', !Object.keys(times?.champs ?? {}).length],
        ['missing_market', '/shop.html', !read(lsKeys.MARKET_INFO)?.refreshTime && !home?.marketAt],
    ]
    return checks.filter(([, , missing]) => missing).map(([id, href]) => ({id, href}))
}

/**
 * Alerts only for entries that were seen waiting before. `pending` survives page loads, alerts that
 * are overdue by more than MAX_ALERT_DELAY (the game was closed) are dropped.
 */
export const checkAlerts = (entries: DashboardEntry[], pending: PendingAlerts, now: number) => {
    const due: DashboardEntry[] = []
    const nextPending: PendingAlerts = {}

    entries.forEach(entry => {
        const previous = pending[entry.id]
        if (alertAt(entry) > now) {
            nextPending[entry.id] = alertAt(entry)
        } else if (previous !== undefined && now - previous <= MAX_ALERT_DELAY) {
            due.push(entry)
        }
    })

    return {due, pending: nextPending}
}
