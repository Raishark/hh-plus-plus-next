import { getCardOrder, loadState, TABS, updateState } from './data'
import type { DashboardEntry } from './entries'
import { buildButton, buildList, buildRow, el, entryName, label } from './ui'

/** Order and visibility of the cards of a tab, and which timers are followed */
export const buildEditor = (tab: string, entries: DashboardEntry[], onChange: () => void, onMove: (id: string) => void) => {
    const hidden = loadState().hidden ?? []
    const editor = el('div', 'script-dashboard-editor')

    const buildToggle = (id: string, text: string) => {
        const checkbox = el('input')
        checkbox.type = 'checkbox'
        checkbox.checked = !hidden.includes(id)
        checkbox.addEventListener('change', () => {
            const others = (loadState().hidden ?? []).filter(hiddenId => hiddenId !== id)
            updateState({hidden: checkbox.checked ? others : [...others, id]})
            onChange()
        })
        const row = el('label')
        row.append(checkbox, ` ${text}`)
        return row
    }

    const order = getCardOrder()
    const ids = order.filter(id => TABS[tab]!.includes(id))
    const move = (index: number, by: number) => {
        const [id] = ids.splice(index, 1)
        ids.splice(index + by, 0, id!)
        updateState({order: [...ids, ...order.filter(other => !ids.includes(other))]})
        onMove(id!)
    }
    const cards = ids.map((id, index) => {
        const controls = el('span')
        ;[{by: -1, icon: '↑', key: 'moveUp'}, {by: 1, icon: '↓', key: 'moveDown'}].forEach(({by, icon, key}) => {
            const button = buildButton('', icon, () => move(index, by))
            button.disabled = index + by < 0 || index + by >= ids.length
            button.setAttribute('aria-label', `${label(key)}: ${label(`card_${id}`)}`)
            controls.append(button)
        })
        const row = buildRow(buildToggle(`card_${id}`, label(`card_${id}`)), controls)
        row.dataset.card = id
        return row
    })

    const timers = el('div', 'script-dashboard-toggles')
    timers.append(...entries.map(entry => buildToggle(entry.id, entryName(entry))))
    ;[['cards', buildList(cards)], ...(tab === 'home' ? [['timers', timers]] : [])].forEach(([key, content]) => {
        const card = el('div', 'script-dashboard-card')
        card.append(el('h4', '', label(key as string)), content as HTMLElement)
        editor.append(card)
    })
    return editor
}
