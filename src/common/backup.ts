import { lsKeys } from './Constants'
import Helpers from './Helpers'
import { MAX_DAYS, type HistoryDay } from '../modules/DashboardModule/recommendations'
import { MAX_RESOURCE_DAYS, type ResourceDay } from '../modules/DashboardModule/economy'

const FORMAT = 'hh-plus-plus-next'

/** What the player chose: the backup replaces it */
const SETTINGS = [
    lsKeys.CONFIG, lsKeys.DASHBOARD, lsKeys.WAIFU_INFO, lsKeys.EQUIP_FAVORITES, lsKeys.HAREM_FILTER_IDS, lsKeys.HAREM_FILTER_COLORS,
    lsKeys.MARKET_GIRLS_FILTER, lsKeys.SELL_BUTTON_HIDDEN, lsKeys.OPPONENT_FILTER, lsKeys.LEAGUE_PIN_PLAYER, lsKeys.HAREM_LIST
]
/** Restored only when there's nothing, what's stored is newer */
// the club's past days, the last season and the last league can't be read again from the game
const IF_MISSING = [lsKeys.TEAM_STATS, lsKeys.TEAMS_DICTIONARY, lsKeys.SIM_ACCURACY, lsKeys.TEAM_PLAN, lsKeys.CLUB_HISTORY, lsKeys.AWAKEN_COSTS,
    lsKeys.OLD_SEASON_STATS, lsKeys.LEAGUE_SCORE_OLD, lsKeys.DROP_LOG]
// the rest is read again from the game, and an old copy would replace current times and results
const KEYS = [...SETTINGS, ...IF_MISSING, lsKeys.LEAGUE_HISTORY, lsKeys.RESOURCE_HISTORY, lsKeys.SEASON_STATS, lsKeys.SEASON_END_TIME]

interface Backup {
    format: typeof FORMAT
    version: string
    game: string | null
    /** seconds */
    createdAt: number
    /** as they're stored; null for a setting that had its default value */
    data: Record<string, string | null>
}

export const buildBackup = (version: string, now: number): Backup => ({
    format: FORMAT,
    version,
    game: Helpers.getGameKey() ?? null,
    createdAt: now,
    data: Object.fromEntries(KEYS.flatMap(key => {
        const value = Helpers.lsGetRaw(key)
        return value === null && !SETTINGS.includes(key) ? [] : [[key, value]]
    }))
})

/** Throws the key of the message to show */
export const parseBackup = (text: string): Backup => {
    let backup: Partial<Backup> | null
    try {
        backup = JSON.parse(text)
    } catch {
        throw new Error('backupInvalid')
    }
    if (backup?.format !== FORMAT || !backup.data || typeof backup.data !== 'object' || !Number.isFinite(backup.createdAt)
        || !Object.values(backup.data).every(value => value === null || typeof value === 'string')) {
        throw new Error('backupInvalid')
    }
    if (backup.game !== (Helpers.getGameKey() ?? null)) {throw new Error('backupOtherGame')}
    return backup as Backup
}

const parse = (text: string | null | undefined) => {
    try {
        return JSON.parse(text ?? 'null')
    } catch {
        return null
    }
}

export const restoreBackup = ({data}: Backup, now: number) => {
    const changes: Record<string, string | null> = {}
    SETTINGS.filter(key => key in data).forEach(key => {changes[key] = data[key]!})
    IF_MISSING.filter(key => key in data && Helpers.lsGetRaw(key) === null).forEach(key => {changes[key] = data[key]!})

    // the days of the copy that aren't here yet; the ones here are newer
    const mergeDays = <T extends {day: string}>(key: string, valid: (entry: Partial<T>) => boolean, max: number) => {
        const history = parse(data[key])
        if (!Array.isArray(history)) {return}
        const current: T[] = Helpers.lsGet(key) ?? []
        const missing = history.filter((entry: Partial<T> | null) => typeof entry?.day === 'string' && valid(entry) && !current.some(({day}) => day === entry.day))
        changes[key] = JSON.stringify([...missing, ...current].sort((a, b) => a.day < b.day ? -1 : 1).slice(-max))
    }
    mergeDays<HistoryDay>(lsKeys.LEAGUE_HISTORY, entry => Number.isFinite(entry.points), MAX_DAYS)
    mergeDays<ResourceDay>(lsKeys.RESOURCE_HISTORY, entry => !!entry.values && typeof entry.values === 'object', MAX_RESOURCE_DAYS)

    // the fights of a season are counted one by one, so the copy with more of them is the complete one
    const season = parse(data[lsKeys.SEASON_STATS])
    const fights = Helpers.lsGet(lsKeys.SEASON_STATS)?.fights ?? 0
    if (Number(parse(data[lsKeys.SEASON_END_TIME])) > now && season?.fights > fights) {
        changes[lsKeys.SEASON_STATS] = data[lsKeys.SEASON_STATS]!
        changes[lsKeys.SEASON_END_TIME] = data[lsKeys.SEASON_END_TIME]!
    }

    // all or nothing: the storage can be full
    const previous = Object.keys(changes).map(key => [key, Helpers.lsGetRaw(key)] as const)
    const store = (key: string, value: string | null) => value === null ? Helpers.lsRm(key) : Helpers.lsSetRaw(key, value)
    try {
        Object.entries(changes).forEach(([key, value]) => store(key, value))
    } catch {
        previous.forEach(([key]) => Helpers.lsRm(key))
        previous.forEach(([key, value]) => store(key, value))
        throw new Error('backupFailed')
    }
}
