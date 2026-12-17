import Helpers from '../../common/Helpers'
import I18n from '../../i18n'

export const label = (key: string, data?: Record<string, unknown>): string => I18n.getModuleLabel('dashboard', key, data)
export const entryName = ({id, name}: {id: string, name?: string}) => name ?? label(id)

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
    const element = document.createElement(tag)
    element.className = className
    element.textContent = text
    return element
}

export const buildButton = (className: string, text: string, onClick: () => void) => {
    const button = el('button', className, text)
    button.type = 'button'
    button.addEventListener('click', onClick)
    return button
}

export const buildLink = (text: string, href?: string) => {
    if (!href) {return el('span', '', text)}
    const link = el('a', '', text)
    link.href = Helpers.getHref(href)
    return link
}

export const buildRow = (name: HTMLElement, value: HTMLElement | string, detail = '') => {
    const row = el('li')
    const main = el('div', 'script-dashboard-main')
    main.append(name)
    if (detail) {
        main.append(el('small', '', detail))
    }
    row.append(main, typeof value === 'string' ? el('span', 'script-dashboard-value', value) : value)
    return row
}

export const buildList = (rows: HTMLElement[]) => {
    const list = el('ul')
    list.append(...rows)
    return list
}

/** The value is always written next to it, so it's only decoration */
export const buildMeter = (percentage: number, level = '') => {
    const meter = el('div', `script-dashboard-meter ${level}`)
    const fill = el('span')
    fill.style.width = `${Math.min(100, Math.max(0, percentage))}%`
    meter.append(fill)
    return meter
}

export const buildScore = (value: string, unit: string) => {
    const score = el('div', 'script-dashboard-score')
    score.append(el('b', '', value), el('small', '', unit))
    return score
}

export const buildHint = (text: string, href?: string) => {
    const hint = el('p')
    hint.append(buildLink(text, href))
    return hint
}

export const buildOpponent = (index: number, name: HTMLElement, score: HTMLElement, win: number, details: string[] = []) => {
    const row = buildRow(name, score, [label('winChance', {chance: I18n.nRounding(100 * win, 0, -1)}), ...details].join(' · '))
    name.classList.add('script-dashboard-name')
    row.querySelector('.script-dashboard-main')!.append(buildMeter(100 * win, win >= 0.9 ? 'good' : win >= 0.5 ? 'close' : 'bad'))
    row.prepend(el('span', 'script-dashboard-rank', `${index + 1}`))
    return row
}

export const formatTime = (timestamp: number) =>
    new Date(timestamp * 1000).toLocaleString(I18n.getLang(), {weekday: 'short', hour: '2-digit', minute: '2-digit'})
