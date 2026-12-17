import { SALARY_TIMES } from '../../data/Salary'

/** The game's currencies, in the order they are shown */
export const RESOURCES = [
    'soft_currency', 'hard_currency', 'ticket', 'frames', 'sultry_coins', 'laby_coin',
    'scrolls_common', 'scrolls_rare', 'scrolls_epic', 'scrolls_legendary', 'scrolls_mythic'
]
export const MAX_RESOURCE_DAYS = 60

export interface ResourceDay {
    day: string
    values: Record<string, number>
}

/** Keeps the last amounts seen each day, only of the known currencies */
export const recordResources = (history: ResourceDay[], day: string, currencies: Record<string, unknown>): ResourceDay[] => {
    const values = Object.fromEntries(RESOURCES.flatMap(key => Number.isFinite(Number(currencies[key])) && currencies[key] !== null ? [[key, Number(currencies[key])]] : []))
    if (!Object.keys(values).length) {return history}
    return [...history.filter(entry => entry.day !== day), {day, values}].sort((a, b) => a.day < b.day ? -1 : 1).slice(-MAX_RESOURCE_DAYS)
}

/** How much an amount changed since an earlier day of the history, `undefined` if it isn't known */
export const changeSince = (history: ResourceDay[], key: string, current: number, daysAgo: number, today: string) => {
    const earlier = history.filter(({day, values}) => day < today && values[key] !== undefined)
    const base = earlier[earlier.length - daysAgo]
    return base ? current - base.values[key]! : undefined
}

export interface SalaryGirl {
    shards?: number
    salary?: number
    graded?: number
}

/** Money per hour of the owned girls whose salary is known, as the harem info does it, and how many they are */
export const incomePerHour = (girls: Iterable<SalaryGirl>) => {
    let perHour = 0
    let count = 0
    for (const {shards, salary, graded} of girls) {
        if (shards === 100 && salary) {
            perHour += salary / (SALARY_TIMES[graded ?? 0]! / 60)
            count++
        }
    }
    return {perHour: Math.round(perHour), girls: count}
}

export interface StoredRaid {
    id_raid: number
    id_girl: number
    start: number
    end: number
    type: string
    subtype: number
    /** missing before 3.6.0 */
    name?: string
    event?: string
    mega?: boolean
    owned?: boolean
    shards?: number
    shardsLeft?: number
    shardsTotal?: number
}

/** The raids of girls not owned yet: the ongoing ones by end, then the next ones by start */
export const splitRaids = (raids: StoredRaid[], now: number) => {
    const wanted = raids.filter(({owned, end}) => !owned && end > now)
    return {
        ongoing: wanted.filter(({start}) => start <= now).sort((a, b) => a.end - b.end),
        upcoming: wanted.filter(({start}) => start > now).sort((a, b) => a.start - b.start),
        owned: raids.filter(({owned, end}) => owned && end > now).length
    }
}

export interface EventProgress {
    name?: string
    end: number
    total: number
    owned: number
    shards: number
    blocked?: string
}

/** The events still on, the first to end first, with the progress read on their page if it was opened */
export const listEvents = (events: {tab: string, name: string, endsAt: number}[], progress: Record<string, EventProgress>, now: number) => {
    const known = new Map(events.filter(({endsAt}) => endsAt > now).map(({tab, name, endsAt}) => [tab, {tab, name, end: endsAt, progress: progress[tab]}]))
    Object.entries(progress).forEach(([tab, event]) => {
        if (!known.has(tab) && event.end > now) {known.set(tab, {tab, name: event.name ?? tab, end: event.end, progress: event})}
    })
    return [...known.values()].sort((a, b) => a.end - b.end)
}
export interface HaremNeeds {
    gold: number
    gems: Record<string, number>
    gemsUnknown: number
}

export interface ResourcePlan {
    key: string
    name?: string
    have: number
    need: number
    /** what is left after keeping what the harem needs; below 0, what is missing */
    free: number
}

/** What to keep for the harem's pending stars and next awakenings, and what is free to spend */
export const planResources = (gold: number | undefined, gems: Record<string, {amount: number, name?: string}>, needs: HaremNeeds): ResourcePlan[] => [
    ...gold !== undefined && needs.gold > 0 ? [{key: 'gold', have: gold, need: needs.gold, free: gold - needs.gold}] : [],
    ...Object.entries(needs.gems).filter(([, need]) => need > 0).map(([element, need]) => {
        const have = gems[element]?.amount ?? 0
        return {key: element, name: gems[element]?.name, have, need, free: have - need}
    }).sort((a, b) => a.free - b.free),
]
/** what one of your fights gave, as the game's answer to it says */
export interface Drop {
    at: number
    /** troll, pantheon, leagues or seasons */
    source: string
    opponent?: string
    battles: number
    /** amounts by the game's reward type */
    rewards: Record<string, number>
    /** shards gained by girl id, with her name when the game gave it */
    shards: {id: string, name?: string, gained: number}[]
}

export const MAX_DROPS = 500

type GameRewards = {data?: {rewards?: {type: string, value: unknown}[], shards?: {id_girl: number | string, name?: string, value: number, previous_value?: number}[]}}

/** One entry per answer to a fight; a reward without a number (an item) counts as 1 */
export const toDrop = (rewards: GameRewards | undefined, source: string, opponent: string | null, battles: number, at: number): Drop | null => {
    const data = rewards?.data
    if (!data) {return null}
    const amounts: Record<string, number> = {}
    data.rewards?.forEach(({type, value}) => {
        const amount = typeof value === 'number' || typeof value === 'string' ? Number(`${value}`.replace(/[^\d]/g, '')) : NaN
        amounts[type] = (amounts[type] ?? 0) + (Number.isFinite(amount) && `${value}`.trim() !== '' ? amount : 1)
    })
    const shards = (data.shards ?? []).map(({id_girl, name, value, previous_value}) => ({id: `${id_girl}`, ...name ? {name} : {}, gained: Math.max((+value || 0) - (+(previous_value ?? value) || 0), 0)}))
        .filter(({gained}) => gained > 0)
    if (!Object.keys(amounts).length && !shards.length) {return null}
    return {at, source, ...opponent ? {opponent} : {}, battles: battles > 0 ? battles : 1, rewards: amounts, shards}
}

export const recordDrop = (log: Drop[], drop: Drop | null) => drop ? [...log, drop].slice(-MAX_DROPS) : log

/** What the fights since `from` gave: fights, totals by reward type and shards by girl */
export const summarizeDrops = (log: Drop[], from: number) => {
    const recent = log.filter(({at}) => at >= from)
    const rewards: Record<string, number> = {}
    const shards: Record<string, {name?: string, gained: number}> = {}
    const bySource: Record<string, number> = {}
    recent.forEach(drop => {
        bySource[drop.source] = (bySource[drop.source] ?? 0) + drop.battles
        Object.entries(drop.rewards).forEach(([type, amount]) => {rewards[type] = (rewards[type] ?? 0) + amount})
        drop.shards.forEach(({id, name, gained}) => {shards[id] = {name: name ?? shards[id]?.name, gained: (shards[id]?.gained ?? 0) + gained}})
    })
    return {
        fights: recent.reduce((total, {battles}) => total + battles, 0),
        bySource,
        rewards: Object.entries(rewards).sort((a, b) => b[1] - a[1]),
        shards: Object.entries(shards).map(([id, value]) => ({id, ...value})).sort((a, b) => b.gained - a.gained),
    }
}