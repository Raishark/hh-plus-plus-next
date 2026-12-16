import { lsKeys } from '../../common/Constants'
import Helpers from '../../common/Helpers'
import I18n from '../../i18n'
import CoreModule from '../CoreModule'
import { checkAlerts, collectEntries, isReady, type DashboardEntry, type EnergyState, type PendingAlerts } from './entries'

import styles from './styles.lazy.scss'

const MODULE_KEY = 'dashboard'
const REFRESH_SECONDS = 15

interface DashboardState {
    open?: boolean
    hidden?: string[]
    pending?: PendingAlerts
}

const label = (key: string, data?: Record<string, unknown>): string => I18n.getModuleLabel(MODULE_KEY, key, data)

const loadState = (): DashboardState => Helpers.lsGet(lsKeys.DASHBOARD) ?? {}
const updateState = (changes: DashboardState) => Helpers.lsSet(lsKeys.DASHBOARD, {...loadState(), ...changes})

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
    const element = document.createElement(tag)
    element.className = className
    element.textContent = text
    return element
}

const getEnergies = (): EnergyState[] => {
    const {Hero} = window.shared ?? window
    return Object.keys(Hero?.energies ?? {}).flatMap(type => {
        try {
            return [{type, fullIn: Helpers.getEnergyFullIn(type)}]
        } catch {
            return [] // no running timer for this energy on this page
        }
    })
}

class DashboardModule extends CoreModule {
    private clockOffset = 0
    private notifications = true
    private timer?: number
    private entries: DashboardEntry[] = []
    private signature = ''
    private timeElements = new Map<string, HTMLElement>()
    private root?: HTMLElement
    private button?: HTMLButtonElement
    private panel?: HTMLElement
    private content?: HTMLElement
    private toasts?: HTMLElement

    constructor () {
        super({
            baseKey: MODULE_KEY,
            label: I18n.getModuleLabel('config', MODULE_KEY),
            default: true,
            subSettings: [
                {
                    key: 'notifications',
                    label: I18n.getModuleLabel('config', `${MODULE_KEY}_notifications`),
                    default: true
                }
            ]
        })
    }

    shouldRun () {
        return !Helpers.isCurrentPage('messenger')
    }

    run ({notifications}: {notifications: boolean}) {
        if (this.hasRun || !this.shouldRun()) {return}

        this.notifications = notifications
        styles.use()

        Helpers.defer(() => {
            this.clockOffset = window.server_now_ts - Date.now() / 1000
            this.build()
            this.refresh()

            let ticks = 0
            this.timer = window.setInterval(() => {
                if (++ticks % REFRESH_SECONDS === 0) {
                    this.refresh()
                } else {
                    this.updateTimes()
                }
            }, 1000)
        })

        this.hasRun = true
    }

    tearDown () {
        if (!this.hasRun) {return}
        window.clearInterval(this.timer)
        this.root?.remove()
        styles.unuse()
        this.hasRun = false
    }

    updateSubSetting (key: string, value: boolean) {
        if (key === 'notifications') {
            this.notifications = value
        }
    }

    private now () {
        return Math.floor(Date.now() / 1000 + this.clockOffset)
    }

    private build () {
        this.root = el('div', 'script-dashboard')
        this.toasts = el('div', 'script-dashboard-toasts')
        this.toasts.setAttribute('role', 'status')

        this.panel = el('section', 'script-dashboard-panel')
        this.panel.id = 'script-dashboard-panel'
        this.panel.setAttribute('aria-label', label('title'))
        this.content = el('div')
        this.panel.append(el('h3', '', label('title')), this.content)

        if ('Notification' in window && Notification.permission === 'default') {
            const allow = el('button', 'script-dashboard-allow', label('allowNotifications'))
            allow.type = 'button'
            allow.addEventListener('click', async () => {
                if (await Notification.requestPermission() !== 'default') {
                    allow.remove()
                }
            })
            this.panel.append(allow)
        }

        this.button = el('button', 'script-dashboard-toggle')
        this.button.type = 'button'
        this.button.setAttribute('aria-controls', this.panel.id)
        this.button.addEventListener('click', () => this.setOpen(!!this.panel!.hidden))

        this.root.append(this.toasts, this.panel, this.button)
        document.body.append(this.root)

        this.signature = ''
        this.setOpen(!!loadState().open)
    }

    private setOpen (open: boolean) {
        this.panel!.hidden = !open
        this.button!.setAttribute('aria-expanded', `${open}`)
        updateState({open})
        this.updateTimes()
    }

    private refresh () {
        const now = this.now()
        const {hidden = [], pending = {}} = loadState()
        this.entries = collectEntries(Helpers.lsGet, getEnergies(), now)

        const visible = this.entries.filter(({id}) => !hidden.includes(id))
        const alerts = checkAlerts(visible, pending, now)
        updateState({pending: alerts.pending})
        if (this.notifications) {
            alerts.due.forEach(entry => this.notify(entry))
        }

        const readyCount = visible.filter(entry => isReady(entry, now)).length
        this.button!.textContent = readyCount ? `⏱ ${readyCount}` : '⏱'
        this.button!.setAttribute('aria-label', `${label('title')}: ${label('readyCount', {count: readyCount})}`)

        // rebuild only when the layout changes, so that focus and clicks aren't lost
        const signature = JSON.stringify([hidden, this.entries.map(entry => [entry.id, isReady(entry, now)]), this.getStats()])
        if (signature !== this.signature) {
            this.signature = signature
            this.render(visible, now)
        }
        this.updateTimes()
    }

    private render (visible: DashboardEntry[], now: number) {
        const customiseOpen = this.content!.querySelector('details')?.open ?? false
        this.timeElements.clear()

        const buildSection = (title: string, entries: DashboardEntry[]) => {
            if (!entries.length) {return []}
            const list = el('ul')
            entries.forEach(({id, href}) => {
                const name = href ? el('a', '', label(id)) : el('span', '', label(id))
                if (href) {
                    (name as HTMLAnchorElement).href = Helpers.getHref(href)
                }
                const time = el('span', 'script-dashboard-time')
                this.timeElements.set(id, time)
                const row = el('li')
                row.append(name, time)
                list.append(row)
            })
            return [el('h4', '', label(title)), list]
        }

        this.content!.replaceChildren(
            ...buildSection('ready', visible.filter(entry => isReady(entry, now))),
            ...buildSection('waiting', visible.filter(entry => entry.kind === 'ready' && !isReady(entry, now))),
            ...buildSection('ending', visible.filter(({kind}) => kind === 'deadline')),
            ...this.buildStats(),
            this.buildCustomise(customiseOpen)
        )
    }

    private updateTimes () {
        if (this.panel!.hidden) {return}
        const now = this.now()
        const {format_time_short} = window.shared ? window.shared.timer : window as unknown as GameTimer
        this.entries.forEach(entry => {
            const element = this.timeElements.get(entry.id)
            if (element) {
                element.textContent = entry.endsAt > now ? format_time_short(entry.endsAt - now) : '✓'
            }
        })
    }

    private getStats (): [string, string][] {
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

    private buildStats () {
        const stats = this.getStats()
        if (!stats.length) {return []}
        const list = el('ul')
        stats.forEach(([key, value]) => {
            const row = el('li')
            row.append(el('span', '', label(key)), el('span', 'script-dashboard-time', value))
            list.append(row)
        })
        return [el('h4', '', label('stats')), list]
    }

    private buildCustomise (open: boolean) {
        const details = el('details')
        details.open = open
        details.append(el('summary', '', label('customise')))
        const {hidden = []} = loadState()

        this.entries.forEach(({id}) => {
            const checkbox = el('input')
            checkbox.type = 'checkbox'
            checkbox.checked = !hidden.includes(id)
            checkbox.addEventListener('change', () => {
                const others = (loadState().hidden ?? []).filter(hiddenId => hiddenId !== id)
                updateState({hidden: checkbox.checked ? others : [...others, id]})
                this.refresh()
            })
            const row = el('label')
            row.append(checkbox, ` ${label(id)}`)
            details.append(row)
        })
        return details
    }

    private notify ({id, kind, href}: DashboardEntry) {
        const text = label(kind === 'ready' ? 'alertReady' : 'alertEnding', {name: label(id)})

        if ('Notification' in window && Notification.permission === 'granted' && !document.hasFocus()) {
            try {
                // the tag collapses the same alert coming from several tabs
                const notification = new Notification('HH++ Next', {body: text, tag: `hh-plus-plus-${id}`})
                notification.onclick = () => window.focus()
                return
            } catch {
                // not supported on this platform, show it on the page instead
            }
        }

        const toast = el('div', 'script-dashboard-toast')
        const message = href ? el('a', '', text) : el('span', '', text)
        if (href) {
            (message as HTMLAnchorElement).href = Helpers.getHref(href)
        }
        const close = el('button', '', '×')
        close.type = 'button'
        close.setAttribute('aria-label', label('close'))
        close.addEventListener('click', () => toast.remove())
        toast.append(message, close)
        this.toasts!.append(toast)
    }
}

export default DashboardModule
