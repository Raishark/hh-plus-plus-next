import { emptyLog, type AccuracyLog } from './accuracy'
import { lsKeys } from '../../common/Constants'
import Helpers from '../../common/Helpers'
import I18n from '../../i18n'
import { adjustRival, type Rival, type Team } from '../BattleSimulatorModule/compareTeams'
import type { HomeSnapshot } from '../../collectors/HomeCollector'
import { getActivities, goalsLeft, type DashboardEntry, type EnergyState, type PendingAlerts } from './entries'
import { buildFocus, type Notified } from './focus'
import { rankOpponents, rankSeasonOpponents, type OpponentTip } from './recommendations'

/** The cards of each tab. The settings aren't cards, see Config.mountSettings */
export const TABS: Record<string, string[]> = {
    home: ['focus', 'plan', 'energies', 'next', 'ready', 'waiting', 'ending', 'missing'],
    day: ['goals', 'events', 'activities', 'raids'],
    combat: ['season', 'league', 'villains'],
    economy: ['reserve', 'drops', 'resources', 'resourceHistory'],
    teams: ['lineups', 'teams'],
    stats: ['stats', 'club', 'accuracy'],
    settings: []
}
const CARDS = Object.values(TABS).flat()
const ENERGIES = ['quest', 'fight', 'kiss', 'challenge', 'worship', 'drill', 'reply']

export interface DashboardState {
    open?: boolean
    /** ids of entries and `card_<id>` of cards */
    hidden?: string[]
    order?: string[]
    tab?: string
    pending?: PendingAlerts
    /** the plans already alerted, until when */
    notified?: Notified
    /** where the button was dragged, in fractions of the window */
    button?: {x: number, y: number}
}

export interface StoredTips {
    updatedAt: number
    endsAt: number
    tips: OpponentTip[]
    /** against every opponent, not only the tips; missing before 3.3.0 */
    fightsLeft?: number
}

export interface TeamStats {
    updatedAt: number
    teams: Team[]
}

export interface TeamComparison {
    updatedAt: number
    endsAt: number
    fights: number
    /** the team in use when comparing, if it was one of the saved ones */
    current?: number
    results: {id: number, points: number}[]
}

export const loadState = (): DashboardState => Helpers.lsGet(lsKeys.DASHBOARD) ?? {}
export const updateState = (changes: DashboardState) => Helpers.lsSet(lsKeys.DASHBOARD, {...loadState(), ...changes})
export const getCardOrder = () => {
    const order = (loadState().order ?? []).filter(id => CARDS.includes(id))
    // the ones added by an update go where they are by default
    CARDS.forEach((id, i) => {
        if (!order.includes(id)) {
            order.splice(i ? order.indexOf(CARDS[i - 1]!) + 1 : 0, 0, id)
        }
    })
    return order
}

export const getEnergies = (): EnergyState[] => {
    const {Hero} = window.shared ?? window
    return Object.keys(Hero?.energies ?? {}).flatMap(type => {
        try {
            return [{type, fullIn: Helpers.getEnergyFullIn(type)}]
        } catch {
            return [] // no running timer for this energy on this page
        }
    })
}

export const getLeagueTips = (now: number): StoredTips | undefined => {
    const stored: StoredTips | null = Helpers.lsGet(lsKeys.LEAGUE_TIPS)
    return stored && stored.endsAt > now ? stored : undefined
}

// not stored: the opponents change after each fight
export const getSeasonTips = () => {
    return Helpers.isCurrentPage('season-arena') ? rankSeasonOpponents(Object.values(window.opponents ?? {})) : []
}

export const getAmounts = () => {
    const {Hero} = window.shared ?? window
    return ENERGIES.flatMap(type => {
        const energy = Hero?.energies?.[type]
        return energy ? [{type, amount: Number(energy.amount), max: Number(energy.max_regen_amount), secondsPerPoint: Number(energy.seconds_per_point) || 0}] : []
    })
}

/** The amounts of the game's currencies on this page */
export const getCurrencies = (): Record<string, number> => {
    const {Hero} = window.shared ?? window
    return Object.fromEntries(Object.entries(Hero?.currencies ?? {}).flatMap(([key, value]) => Number.isFinite(Number(value)) && value !== null ? [[key, Number(value)]] : []))
}

export const getFocus = (now: number, entries: DashboardEntry[]) => {
    const fullIn = Object.fromEntries(getEnergies().map(({type, fullIn}) => [type, fullIn]))
    const league = getLeagueTips(now)
    const home: HomeSnapshot | null = Helpers.lsGet(lsKeys.HOME_SNAPSHOT)
    const activities = getActivities(Helpers.lsGet, now)
    const nextTier = activities?.tiers.find(tier => tier > (activities.potions ?? Infinity))
    return buildFocus({
        raids: Helpers.lsGet(lsKeys.RAIDS) ?? [],
        goals: activities && nextTier !== undefined ? {resetAt: activities.resetAt, potions: activities.potions!, nextTier, left: goalsLeft(activities).length} : undefined,
        now,
        energies: getAmounts().map(amount => ({...amount, fullIn: fullIn[amount.type] ?? 0})),
        league: league?.fightsLeft === undefined ? undefined : {endsAt: league.endsAt, fightsLeft: league.fightsLeft, updatedAt: league.updatedAt},
        seasonEndsAt: Number(Helpers.lsGet(lsKeys.SEASON_END_TIME)) || undefined,
        entries,
        flags: home ? {updatedAt: home.updatedAt, values: home.flags} : undefined,
        rewards: Helpers.lsGet(lsKeys.REWARD_FLAGS) ?? {}
    })
}

export const getTeamStats = (): TeamStats | null => {
    return Helpers.lsGet(lsKeys.TEAM_STATS)
}

export const getComparison = (now: number): TeamComparison | undefined => {
    const stored: TeamComparison | null = Helpers.lsGet(lsKeys.TEAM_COMPARISON)
    return stored && stored.endsAt > now ? stored : undefined
}

/** Opponents with fights left, only on the league page and once they have been simulated */
export const getRivals = (now: number): Rival[] => {
    const opponents = window.opponents_list ?? []
    return rankOpponents(opponents, now, 0).map(({id, remaining}) => ({
        player: opponents.find(({player}) => `${player.id_fighter}` === id)!.player as unknown as Rival['player'],
        remaining
    }))
}

/** the opponents the lineups can be simulated against, on the page that has loaded them, and your team as they are shown against it */
export const getSimRivals = (mode: 'leagues' | 'seasons', now: number): {player: {team: Team, hasAME?: boolean}, rivals: Rival[]} | null => {
    if (mode === 'leagues') {
        const player = Helpers.lsGet(lsKeys.PLAYER_DATA)
        const rivals = getRivals(now)
        return player?.team?.caracs && rivals.length ? {player, rivals} : null
    }
    const team = window.hero_data?.team
    // each season opponent is one fight; they change after it
    const rivals = Object.values(window.opponents ?? {}).map(({player}) => ({player: player as unknown as Rival['player'], remaining: 1}))
    return Helpers.isCurrentPage('season-arena') && team?.caracs && rivals.length ? {player: {team}, rivals} : null
}

export const getAccuracyLog =(): AccuracyLog => ({...emptyLog(), ...Helpers.lsGet(lsKeys.SIM_ACCURACY)})

export const getStats = (): [string, string][] => {
    const stats: [string, string][] = []
    const league = Helpers.lsGet(lsKeys.LEAGUE_SCORE)
    if (league?.points) {
        stats.push(['leaguePoints', I18n.nThousand(league.points)], ['leagueAverage', I18n.nThousand(league.avg)])
    }
    const season = Helpers.lsGet(lsKeys.SEASON_STATS)
    if (season?.fights) {
        stats.push(
            ['seasonWinRate', `${I18n.nRounding(100 * season.victories / season.fights, 1, 0)}% (${season.victories}/${season.fights})`],
            ['seasonMojo', I18n.nThousand(season.won_mojo - season.lost_mojo)]
        )
    }
    return stats
}

/** The current team must get the same points in the comparison as in the league; undoing what the game changes in the opponents must give the stats of their teams (only 1 in the lists) */
export const diagnoseComparison = (now: number) => {
    const comparison = getComparison(now)
    const current: Team | undefined = Helpers.lsGet(lsKeys.PLAYER_DATA)?.team
    const neutral = current && {...current, theme_elements: [], synergies: current.synergies.map(synergy => ({...synergy, bonus_multiplier: 0}))}
    const ratios: Record<'damage' | 'defense', Set<number>> = {damage: new Set(), defense: new Set()}
    let dominating = 0
    getRivals(now).filter(({player}) => current && player.team?.caracs).forEach(({player}) => {
        const original = adjustRival(player, current!, neutral!)
        if (original.damage !== player.damage) {
            dominating++
            ratios.damage.add(Math.round(100 * original.damage / player.team.caracs.damage) / 100)
        }
        ratios.defense.add(Math.round(100 * original.defense / player.team.caracs.defense) / 100)
    })
    return {
        savedTeams: getTeamStats()?.teams.length,
        fights: comparison?.fights,
        points: comparison?.results.map(({id, points}) => [Math.round(points), id === comparison.current]),
        leaguePoints: Math.round(rankOpponents(window.opponents_list ?? [], now, 0).reduce((sum, {expected, remaining}) => sum + expected * remaining, 0)),
        dominating,
        attackRatios: [...ratios.damage].slice(0, 8),
        defenceRatios: [...ratios.defense].slice(0, 8)
    }
}
