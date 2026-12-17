import { lsKeys } from '../common/Constants'
import Helpers from '../common/Helpers'

export interface HomeEvent {
    /** the tab of event.html, such as `event_560` */
    tab: string
    /** the tab without its number, such as `sm_event`: the same for every edition */
    type: string
    /** in the language of the game */
    name: string
    endsAt: number
}

export interface HomeSnapshot {
    updatedAt: number
    events: HomeEvent[]
    /** what the game marks on its menu: `action`, `new` or `expired`, by page */
    flags: Record<string, string>
    marketAt?: number
}

/** The home screen already has the end of every event and what the game marks as pending: read it, without requests */
class HomeCollector {
    static collect () {
        if (!Helpers.isCurrentPage('home')) {return}
        Helpers.defer(() => {
            const {server_now_ts: now, notificationData, dom_element_timers} = window as unknown as {
                server_now_ts: number, notificationData?: Record<string, string>, dom_element_timers?: {dom_element: unknown, time_remaining: number | null}[]
            }
            const events = [...document.querySelectorAll<HTMLElement>('.timer-box[data-time]')].flatMap(box => {
                const link = box.closest<HTMLAnchorElement>('a[href]')
                const tab = link && new URL(link.href).searchParams.get('tab')
                const seconds = Number(box.dataset.time)
                if (!tab || !link.pathname.endsWith('/event.html') || !(seconds > 0)) {return []}
                // the first text of the tile is its name, the timer comes after
                const name = [...link.querySelectorAll('*')].find(element => !element.children.length && element.textContent!.trim())?.textContent!.trim() ?? ''
                return [{tab, type: tab.replace(/_\d+$/, ''), name, endsAt: now + seconds}]
            })
            const market = dom_element_timers?.find(({dom_element}) => dom_element === 'market')?.time_remaining
            Helpers.lsSet(lsKeys.HOME_SNAPSHOT, {
                updatedAt: now,
                events: events.filter(({tab}, i) => events.findIndex(other => other.tab === tab) === i),
                flags: {...notificationData},
                marketAt: market ? now + market : undefined
            } satisfies HomeSnapshot)
        })
    }
}

export default HomeCollector
