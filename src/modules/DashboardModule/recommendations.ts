import { RARITIES } from '../../data/Rarities'

const CHALLENGES_PER_PLAYER = 3

/** An entry of the game's `opponents_list`; `power` and `sim` are set by the battle simulator */
export interface LeagueOpponent {
    player: {id_fighter: number | string, nickname: string}
    match_history: Record<string, unknown[] | false>
    boosters?: {expiration: number}[]
    power?: number
    sim?: {win: number}
}

export interface OpponentTip {
    id: string
    name: string
    /** expected points per fight */
    expected: number
    win: number
    remaining: number
    /** when the opponent's last booster runs out, if that's before the league ends */
    waitUntil?: number
}

/** Best expected points first; opponents that get easier before the league ends go last */
export const rankOpponents = (opponents: LeagueOpponent[], now: number, leagueEnd: number): OpponentTip[] =>
    opponents.flatMap(({player, match_history, boosters, power, sim}) => {
        const history = Object.values(match_history)[0]
        // the player's own row has no history
        if (!Array.isArray(history) || power === undefined || !sim || Number.isNaN(sim.win)) {return []}

        const remaining = CHALLENGES_PER_PLAYER - history.filter(match => match != null).length
        if (remaining <= 0) {return []}

        const boostedFor = Math.max(0, ...(boosters ?? []).map(({expiration}) => expiration))
        const waitUntil = boostedFor > 0 && now + boostedFor < leagueEnd ? now + boostedFor : undefined
        return [{id: `${player.id_fighter}`, name: player.nickname, expected: power, win: sim.win, remaining, waitUntil}]
    }).sort((a, b) => Number(!!a.waitUntil) - Number(!!b.waitUntil) || b.expected - a.expected)

/** Fights left against everyone, simulated or not */
export const countFightsLeft = (opponents: LeagueOpponent[]) => opponents.reduce((sum, {match_history}) => {
    const history = Object.values(match_history)[0]
    return Array.isArray(history) ? sum + Math.max(0, CHALLENGES_PER_PLAYER - history.filter(match => match != null).length) : sum
}, 0)

/** One of the three opponents of the season arena; `expected` (mojo) and `sim` are set by the battle simulator */
export interface SeasonOpponent {
    player: {nickname: string, id_fighter: number | string}
    expected?: number
    sim?: {win: number}
}

export const rankSeasonOpponents = (opponents: SeasonOpponent[]) =>
    opponents.flatMap(({player, expected, sim}) =>
        expected === undefined || Number.isNaN(expected) || !sim ? [] : [{name: player.nickname, expected, win: sim.win}]
    ).sort((a, b) => b.expected - a.expected)

export interface Villain {
    key?: string
    world: number
    opponent?: number
    adventure?: number
    girls: Record<string, string[]>
}

export interface KnownGirl {
    name?: string
    rarity?: string
    shards?: number
}

export interface VillainTip {
    id: string
    key?: string
    world: number
    /** it has characters that are only available for a limited time */
    limited: boolean
    missing: {id: string, name?: string, rarity?: string, shards: number}[]
}

/** Limited time drops first, then the best missing rarity, then the one closest to being completed */
export const rankVillains = (
    villains: Villain[],
    reachedWorld: (adventure: number) => number,
    limitedGirls: {troll: string, id: string}[],
    girls: Map<string, KnownGirl>
): VillainTip[] =>
    villains.flatMap(({key, world, opponent, adventure = 1, girls: tiers}) => {
        if (world > reachedWorld(adventure)) {return []}

        const id = `${opponent ?? world - 1}`
        const isMissing = (girlId: string) => (girls.get(girlId)?.shards ?? 0) < 100
        const limitedMissing = limitedGirls.filter(({troll}) => troll === id).map(limited => limited.id).filter(isMissing)
        const missingIds = limitedMissing.length ? limitedMissing : Object.values(tiers).flat().filter(isMissing)
        if (!missingIds.length) {return []}

        const missing = [...new Set(missingIds)].map(girlId => {
            const {name, rarity, shards} = girls.get(girlId) ?? {}
            return {id: girlId, name, rarity, shards: shards || 0, rank: RARITIES.indexOf(rarity ?? '')}
        }).sort((a, b) => b.rank - a.rank || b.shards - a.shards)

        return [{id, key, world, limited: limitedMissing.length > 0, missing}]
    })
        .sort((a, b) => Number(b.limited) - Number(a.limited)
            || b.missing[0]!.rank - a.missing[0]!.rank
            || b.missing[0]!.shards - a.missing[0]!.shards)
        .map(tip => ({...tip, missing: tip.missing.map(({id, name, rarity, shards}) => ({id, name, rarity, shards}))}))

export interface HistoryDay {
    day: string
    points: number
}

export const MAX_DAYS = 14

/** Keeps the last value seen each day */
export const recordDay = (history: HistoryDay[], day: string, points: number): HistoryDay[] =>
    [...history.filter(entry => entry.day !== day), {day, points}].slice(-MAX_DAYS)

const SPENDABLE = ['challenge', 'kiss', 'fight', 'worship', 'drill']

/** Energies that can be spent, the fullest first because it's the next one to be wasted. `done`: the ones with nothing left to do */
export const nextSteps = (amounts: {type: string, amount: number, max: number}[], done: Record<string, boolean>) =>
    amounts
        .filter(({type, amount}) => SPENDABLE.includes(type) && amount > 0 && !done[type])
        .sort((a, b) => b.amount / b.max - a.amount / a.max)
        .map(({type, amount, max}) => ({type, amount, full: amount >= max}))
