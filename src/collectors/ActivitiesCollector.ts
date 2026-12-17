import { lsKeys } from '../common/Constants'
import Helpers from '../common/Helpers'

export interface DailyGoal {
    /** in the language of the game */
    name: string
    current: number
    max: number
    potions: number
    href: string
}

export interface ActivitiesSnapshot {
    updatedAt: number
    /** when the daily goals, the missions and the contests start again; the snapshot is from an earlier day after it */
    resetAt: number
    /** potions earned today, missing if the page didn't show them */
    potions?: number
    /** potions needed for each chest */
    tiers: number[]
    goals: DailyGoal[]
    missions: {total: number, notStarted: number, endsAt: number[]}
    /** contests that ended, with their reward still to claim */
    contests: {finished: number, nextAt?: number}
    pop: {ready: number, total: number}
}

type GameActivities = {
    server_now_ts: number
    next_update?: number
    daily_goals_list?: {objective_name: string, potions_reward: number, progress_data: {current: number, max: number}, anchor: string}[]
    daily_goals_tiers?: Record<string, {potions_required: number}>
    player_missions?: {state: string, remaining_time: number | null}[]
    contests?: {finished?: unknown[]}
    contests_timer?: {next_contest?: number}
    pop_data?: {status: string, locked: boolean}[]
}

/** The activities page has the daily goals, the missions, the contests and the places of power all at once, whatever its tab */
class ActivitiesCollector {
    static collect () {
        if (!Helpers.isCurrentPage('activities')) {return}
        Helpers.defer(() => {
            const game = window as unknown as GameActivities
            const now = game.server_now_ts
            if (!game.next_update) {return}
            const potions = readPotions()
            if (Number.isNaN(potions)) {
                ActivitiesCollector.waitForPotions(now)
            }
            // the rewards claimed while on the page: the game removes their buttons
            window.addEventListener('pagehide', () => {
                const stored: ActivitiesSnapshot | null = Helpers.lsGet(lsKeys.ACTIVITIES)
                if (stored?.updatedAt === now && document.querySelector('.contest')) {
                    Helpers.lsSet(lsKeys.ACTIVITIES, {...stored, contests: {...stored.contests, finished: document.querySelectorAll('.contest .purple_button_L').length}})
                }
            })
            const missions = game.player_missions ?? []
            const pop = (game.pop_data ?? []).filter(({locked}) => !locked)
            Helpers.lsSet(lsKeys.ACTIVITIES, {
                updatedAt: now,
                resetAt: now + game.next_update,
                potions: Number.isNaN(potions) ? undefined : potions,
                tiers: Object.values(game.daily_goals_tiers ?? {}).map(({potions_required}) => Number(potions_required)),
                goals: (game.daily_goals_list ?? []).map(({objective_name, potions_reward, progress_data, anchor}) => ({
                    name: objective_name.trim(), current: Number(progress_data.current), max: Number(progress_data.max), potions: Number(potions_reward), href: anchor
                })),
                missions: {
                    total: missions.length,
                    notStarted: missions.filter(({state}) => state === 'not_started').length,
                    endsAt: missions.filter(({remaining_time}) => Number(remaining_time) > 0).map(({remaining_time}) => now + Number(remaining_time))
                },
                contests: {
                    finished: game.contests?.finished?.length ?? 0,
                    nextAt: game.contests_timer?.next_contest ? now + game.contests_timer.next_contest : undefined
                },
                pop: {ready: pop.filter(({status}) => status !== 'in_progress').length, total: pop.length}
            } satisfies ActivitiesSnapshot)
        })
    }

    /** The game draws the potions counter after the page is ready */
    static waitForPotions (updatedAt: number, tries = 10) {
        setTimeout(() => {
            const potions = readPotions()
            const stored: ActivitiesSnapshot | null = Helpers.lsGet(lsKeys.ACTIVITIES)
            if (!stored || stored.updatedAt !== updatedAt) {return}
            if (!Number.isNaN(potions)) {
                Helpers.lsSet(lsKeys.ACTIVITIES, {...stored, potions})
            } else if (tries > 1) {
                ActivitiesCollector.waitForPotions(updatedAt, tries - 1)
            }
        }, 500)
    }
}

const readPotions = () => parseInt(document.querySelector('#daily_goals .potions-total p')?.textContent ?? '')

export default ActivitiesCollector
