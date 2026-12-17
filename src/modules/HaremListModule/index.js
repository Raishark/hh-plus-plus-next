import CoreModule from '../CoreModule'
import Helpers from '../../common/Helpers'
import I18n from '../../i18n'
import { lsKeys } from '../../common/Constants'
import { ELEMENTS } from '../../data/Elements'
import { RARITIES } from '../../data/Rarities'
import { toRows, filterRows, sortRows, summarize, recommend } from './rows'
import { planTeams, savedTeam, difference, calibrate, estimateStats } from './teams'

import styles from './styles.lazy.scss'

const {$} = Helpers

const MODULE_KEY = 'haremList'
const COMPARE_MAX = 3
const STATE_KEY = lsKeys.HAREM_LIST

const esc = text => `${text}`.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)

// the table's columns: sort key, how a cell reads
const COLUMNS = [
    {key: 'name'},
    {key: 'rarity'},
    {key: 'element'},
    {key: 'carac'},
    {key: 'role'},
    {key: 'level'},
    {key: 'stars'},
    {key: 'figure'},
    {key: 'perHour'},
    {key: 'mainStat'},
    {key: 'power'},
    {key: 'xpToCap'},
]

// what the comparison shows, and whether more or less is better
const COMPARED = [
    ['level', 1], ['graded', 1], ['perHour', 1], ['mainStat', 1], ['power', 1], ['permanent', 1], ['equipment', 1], ['blessed', 1],
    ['levelGain', 1], ['starsGain', 1], ['xpToCap', -1], ['affToMax', -1],
]

class HaremListModule extends CoreModule {
    constructor () {
        super({
            baseKey: MODULE_KEY,
            label: I18n.getModuleLabel('config', MODULE_KEY),
            default: true
        })
        this.label = I18n.getModuleLabel.bind(this, MODULE_KEY)
    }

    shouldRun () {
        return (Helpers.isCurrentPage('characters') || Helpers.isCurrentPage('harem')) && !Helpers.isCurrentPage('hero')
    }

    run () {
        if (this.hasRun || !this.shouldRun()) {return}

        styles.use()
        Helpers.defer(() => this.attach())

        this.hasRun = true
    }

    loadState () {
        return {search: '', rarity: '', element: '', carac: '', role: '', pending: '', sort: 'level', direction: 'desc', compare: [], ...(Helpers.lsGet(STATE_KEY) || {})}
    }

    // the game's own names for rarities, classes, elements and roles
    names () {
        const design = window.GT?.design || {}
        const plain = text => `${text || ''}`.split('<')[0].trim()
        return {
            rarity: rarity => plain(design[`girls_rarity_${rarity}`]) || rarity,
            carac: carac => plain(design[`class_${['hardcore', 'charm', 'knowhow'][carac - 1]}`]) || carac,
            element: element => plain(design[`${element}_flavor_element`]) || element,
            // the game leaves some roles untranslated ("!!HH_design:...!!"): those have no name
            role: role => {
                const name = plain(design[`girl_role_${role}_name`])
                return name && !name.startsWith('!!') ? name : ''
            },
        }
    }

    attach () {
        const label = this.label
        const $button = $(`<button type="button" class="harem-list-toggle" tooltip="${label('open')}" aria-label="${label('open')}" aria-haspopup="dialog"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg></button>`)
        const $panel = $(`<div class="harem-list-panel" role="dialog" aria-modal="true" aria-label="${label('title')}" hidden></div>`)
        const $overlay = $('<div class="harem-list-overlay" hidden></div>')
        // the game redraws the harem's left column from its HTML once its girls load: the button may be a copy, so clicks are delegated and it is put back if missing
        const placeButton = () => {
            if (!$('#harem_left .harem-list-toggle').length) {$('#harem_left').append($button)}
        }
        placeButton()
        $(document).on('girl-dictionary:updated', placeButton)
        Helpers.onAjaxResponse(/action=get_girls_list/i, placeButton)
        $('body').append($overlay).append($panel)

        let state = this.loadState()
        const save = () => Helpers.lsSet(STATE_KEY, state)
        let rows = []

        const open = async () => {
            const {GIRL_MAX_LEVEL} = window
            rows = toRows(await Helpers.getGirlDictionary(), GIRL_MAX_LEVEL || 750, Helpers.lsGet(lsKeys.AWAKEN_COSTS) || {})
            render()
            $panel.prop('hidden', false)
            $overlay.prop('hidden', false)
            $panel.find('.harem-list-search').trigger('focus')
        }
        const close = () => {
            $panel.prop('hidden', true)
            $overlay.prop('hidden', true)
            $('.harem-list-toggle').trigger('focus')
        }

        const render = () => {
            const names = this.names()
            const shown = sortRows(filterRows(rows, state), state.sort, state.direction)
            const sum = summarize(shown)
            const owned = Helpers.lsGet(lsKeys.HOME_SNAPSHOT)?.girls
            const sync = Helpers.lsGet(lsKeys.GIRLS_SYNC)
            const waifu = `<a href="${Helpers.getHref('/waifu.html')}">${label('waifu')}</a>`
            const option = (value, text, current) => `<option value="${value}"${`${value}` === `${current}` ? ' selected' : ''}>${esc(text)}</option>`
            const select = (name, all, values, text) => `<select class="harem-list-filter" name="${name}" aria-label="${label(`filter_${name}`)}">${option('', all, state[name])}${values.map(value => option(value, text(value), state[name])).join('')}</select>`
            const pendingText = row => row.pending.length
                ? row.pending.map(flag => flag === 'level' ? label('needLevel', {xp: I18n.nRounding(row.xpToCap, 1, 1)})
                    : flag === 'stars' ? label('needStars', {stars: row.grade - row.graded, aff: I18n.nRounding(row.affToMax, 1, 1)})
                        : row.awakenGems ? label('needAwakenGems', {gems: I18n.nThousand(row.awakenGems)}) : label('needAwaken')).join(' · ')
                : label('maxed')
            const cell = (row, key) => {
                switch (key) {
                case 'name': return `<a href="${Helpers.getHref(`/characters/${row.id}`)}">${esc(row.name)}</a>`
                case 'rarity': return `<span class="harem-list-rarity ${row.rarity}">${esc(names.rarity(row.rarity))}</span>`
                case 'element': return `<span class="${row.element}_element_icn" tooltip="${esc(names.element(row.element))}" aria-label="${esc(names.element(row.element))}"></span>`
                case 'carac': return esc(names.carac(row.carac))
                case 'role': return esc(names.role(row.role)) || '—'
                case 'level': return `${row.level}<small>/${row.levelCap}</small>`
                case 'stars': return `${row.graded}<small>/${row.grade}</small>`
                case 'figure': return row.figure || '—'
                case 'perHour': return I18n.nRounding(row.perHour, 1, 0)
                case 'mainStat': return row.mainStat ? I18n.nThousand(row.mainStat) : '—'
                case 'power': return row.power ? `<span tooltip="${esc(label('powerSplit', {own: I18n.nThousand(row.own), equipment: I18n.nThousand(row.equipment), blessed: I18n.nThousand(row.blessed)}))}">${I18n.nThousand(row.power)}${row.blessed ? `<small class="harem-list-blessed" aria-label="${label('blessedMark')}">✦</small>` : ''}</span>` : '—'
                case 'xpToCap': return `<span class="harem-list-pending${row.pending.length ? '' : ' done'}">${pendingText(row)}</span>`
                }
            }
            const head = COLUMNS.map(({key}) => {
                const sorted = state.sort === key
                const aria = sorted ? (state.direction === 'asc' ? 'ascending' : 'descending') : 'none'
                return `<th scope="col" aria-sort="${aria}"><button type="button" class="harem-list-sort" data-key="${key}">${label(`col_${key}`)}${sorted ? (state.direction === 'asc' ? ' ▲' : ' ▼') : ''}</button></th>`
            }).join('')
            const body = shown.map(row => {
                const checked = state.compare.includes(row.id)
                return `<tr${checked ? ' class="compared"' : ''}><td><input type="checkbox" class="harem-list-compare-box" data-id="${row.id}" aria-label="${label('compareOne', {name: esc(row.name)})}"${checked ? ' checked' : ''}></td>${COLUMNS.map(({key}) => `<td class="col-${key}">${cell(row, key)}</td>`).join('')}</tr>`
            }).join('')

            const compared = state.compare.map(id => rows.find(row => row.id === id)).filter(Boolean)
            const best = (key, better) => Math[better > 0 ? 'max' : 'min'](...compared.map(row => row[key]))
            const compare = compared.length > 1 ? `
                <table class="harem-list-compare-table">
                    <caption>${label('compareTitle')}</caption>
                    <thead><tr><td></td>${COMPARED.map(([key]) => `<th scope="col">${label(`cmp_${key}`)}</th>`).join('')}<td></td></tr></thead>
                    <tbody>${compared.map(row => `<tr><th scope="row">${esc(row.name)}</th>${COMPARED.map(([key, better]) => `<td${row[key] === best(key, better) ? ' class="best"' : ''}>${I18n.nThousand(row[key])}</td>`).join('')}<td><button type="button" class="harem-list-uncompare" data-id="${row.id}" aria-label="${label('uncompare', {name: esc(row.name)})}">×</button></td></tr>`).join('')}</tbody>
                </table>` : `<p class="harem-list-hint">${label('compareHint', {max: COMPARE_MAX})}</p>`

            // estimates, from the girls the filters show: power gained for what it costs
            const advice = `
                <details class="harem-list-advice"${state.advice ? ' open' : ''}>
                    <summary>${label('adviceTitle')}</summary>
                    <p class="harem-list-hint">${label('adviceNote')}</p>
                    <div class="harem-list-advice-grid">${['xp', 'affection', 'gold', 'gems'].map(goal => {
        const picks = recommend(shown, goal)
        return `<section><h2>${label(`advice_${goal}`)}</h2>${picks.length ? `<ol>${picks.map(({row, gain, cost, ratio}) => `<li><strong>${esc(row.name)}</strong> ≈ +${I18n.nThousand(gain)} <small>${label(`adviceCost_${goal}`, {cost: I18n.nRounding(cost, 1, 1), ratio: I18n.nRounding(ratio, 1, 0), element: names.element(row.element), xp: I18n.nRounding(row.awakenXp, 1, 1)})}</small></li>`).join('')}</ol>` : `<p class="harem-list-hint">${label('adviceNone')}</p>`}</section>`
    }).join('')}</div>
                </details>`
            const gold = +window.shared?.Hero?.currencies?.soft_currency || 0
            const hours = value => value <= 0 ? label('now') : value < 48 ? label('inHours', {count: Math.ceil(value)}) : label('inDays', {count: Math.ceil(value / 24)})
            const plan = Helpers.lsGet(lsKeys.TEAM_PLAN)
            const teamsLink = `<a href="${Helpers.getHref('/teams.html?battle_type=leagues')}">${label('teamsPage')}</a>`
            const percent = value => `${value > 0 ? '+' : ''}${I18n.nRounding(value * 100, 1, 0)} %`
            const teamsBlock = () => {
                if (!plan?.elements?.length) {return `<p class="harem-list-hint">${label('teamsNoData', {teams: teamsLink})}</p>`}
                const mode = state.teamMode === 'roles' ? 'roles' : 'classic'
                const saved = plan.teams.map(team => savedTeam(team, rows, plan, mode))
                const current = saved.find(team => team.modes.includes('leagues')) || saved[0]
                const {best, byElement} = planTeams(rows, plan, mode)
                const options = [{title: label('teamBest'), ...best}, ...byElement.map(team => ({title: label('teamElement', {element: names.element(team.element)}), ...team}))]
                    .sort((a, b) => b.power - a.power).slice(0, 6)
                // fight stats: the game's own for a saved team, an estimate (≈) for the others, in the classic modes only
                const calibration = mode === 'classic' ? calibrate(plan) : null
                const currentStats = current?.caracs || (calibration && current && estimateStats(current, plan, calibration))
                const statsCell = team => {
                    // the same girls as your team: the game's own stats, not an estimate
                    const same = current && team.girls.length === current.girls.length && team.girls.every(girl => current.girls.includes(girl))
                    const official = same && current.caracs
                    const stats = official ? current.caracs : estimateStats(team, plan, calibration)
                    if (!stats) {return '—'}
                    return ['ego', 'damage', 'defense', 'chance'].map(stat => {
                        const change = !official && currentStats ? stats[stat] / currentStats[stat] - 1 : 0
                        return `<span class="${change > 0.0005 ? 'up' : change < -0.0005 ? 'down' : ''}">${label(`stat_${stat}`)} ${official ? '' : '≈'}${I18n.nRounding(stats[stat], 1, 0)}${Math.abs(change) > 0.0005 ? ` <small>${percent(change)}</small>` : ''}</span>`
                    }).join(' ')
                }
                const synergyText = list => list.filter(({count}) => count).map(({type, name, count, value}) => `<span tooltip="${esc(names.element(type))}">${esc(name)} ${percent(value)}<small>×${count}</small></span>`).join(' ')
                const row = (team, title, against) => {
                    const diff = against && difference(team, against)
                    return `<tr><th scope="row">${title}</th>
                        <td>${team.girls.map(girl => esc(girl.name)).join(', ')}</td>
                        <td>${I18n.nThousand(team.power)}${diff ? `<small class="${diff.power >= 0 ? 'up' : 'down'}">${diff.power >= 0 ? '+' : ''}${I18n.nThousand(diff.power)}</small>` : ''}</td>
                        <td>${diff ? diff.synergies.map(({name, change}) => `<span class="${change > 0 ? 'up' : 'down'}">${esc(name)} ${percent(change)}</span>`).join(' ') || label('teamSame') : synergyText(team.synergies)}</td>
                        <td class="harem-list-team-stats">${statsCell(team)}</td></tr>`
                }
                return `
                    <div class="harem-list-controls harem-list-team-controls">
                        <select class="harem-list-filter" name="teamMode" aria-label="${label('teamMode')}">
                            <option value="classic"${mode === 'classic' ? ' selected' : ''}>${label('teamMode_classic')}</option>
                            <option value="roles"${mode === 'roles' ? ' selected' : ''}>${label('teamMode_roles')}</option>
                        </select>
                        <span class="harem-list-hint">${label('teamsNote', {date: new Date(plan.at * 1000).toLocaleDateString(I18n.getLang(), {day: 'numeric', month: 'short'}), teams: teamsLink})}</span>
                    </div>
                    <div class="harem-list-scroll"><table class="harem-list-teams">
                        <thead><tr><th scope="col">${label('teamCol_team')}</th><th scope="col">${label('teamCol_girls')}</th><th scope="col">${label('teamCol_power')}</th><th scope="col">${label('teamCol_synergies')}</th><th scope="col">${label('teamCol_stats')}</th></tr></thead>
                        <tbody>
                            ${current ? row(current, `${label('teamCurrent')}${current.missing ? ` <small>${label('teamMissing', {count: current.missing})}</small>` : ''}`) : ''}
                            ${options.map(team => row(team, team.title, current)).join('')}
                        </tbody>
                    </table></div>
                    ${calibration ? `<p class="harem-list-hint">${label('teamStatsNote', {count: plan.teams.filter(team => team.caracs).length, errors: Object.entries(calibration).filter(([, {error}]) => error != null).map(([stat, {error}]) => `${label(`stat_${stat}`)} ±${I18n.nRounding(100 * error, 2, 0)} %`).join(', ') || '—'})}</p>` : ''}`
            }
            const teams = `
                <details class="harem-list-advice harem-list-team-plan"${state.teamsOpen ? ' open' : ''}>
                    <summary>${label('teamsTitle')}</summary>
                    ${teamsBlock()}
                </details>`
            const staleBlessings =sync && Helpers.lsGet(lsKeys.BLESSINGS)?.current?.ends_at - 7 * 24 * 3600 > sync.at

            $panel.html(`
                <header>
                    <h1>${label('title')}</h1>
                    <button type="button" class="harem-list-close" aria-label="${I18n.getModuleLabel('dashboard', 'close')}">×</button>
                </header>
                <p class="harem-list-coverage">${owned && rows.length < owned ? label('coverage', {known: rows.length, owned, waifu}) : sync ? label('coverageSynced', {known: rows.length, date: new Date(sync.at * 1000).toLocaleString(I18n.getLang(), {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}), waifu}) : label('coverageAll', {known: rows.length, waifu})}${staleBlessings ? ` ${label('staleBlessings', {waifu})}` : ''}</p>
                <div class="harem-list-controls">
                    <input type="search" class="harem-list-search" placeholder="${label('search')}" aria-label="${label('search')}" value="${esc(state.search)}">
                    ${select('rarity', label('allRarities'), RARITIES, names.rarity)}
                    ${select('element', label('allElements'), ELEMENTS, names.element)}
                    ${select('carac', label('allClasses'), [1, 2, 3], names.carac)}
                    ${select('role', label('allRoles'), [...new Set(rows.map(row => row.role))].filter(role => names.role(role)).sort((a, b) => a - b), names.role)}
                    ${select('pending', label('allStates'), ['level', 'awaken', 'stars', 'starReady', 'max'], value => label(`state_${value}`))}
                    <button type="button" class="harem-list-reset">${label('reset')}</button>
                </div>
                <ul class="harem-list-summary">
                    <li><strong>${sum.count}</strong> ${label('sumGirls')}</li>
                    <li><strong>${sum.averageLevel}</strong> ${label('sumLevel')}</li>
                    <li tooltip="${esc(label('sumPowerSplit', {own: I18n.nRounding(sum.permanent - sum.equipment, 1, 0), equipment: I18n.nRounding(sum.equipment, 1, 0), blessed: I18n.nRounding(sum.blessed, 1, 0)}))}"><strong>${I18n.nRounding(sum.power, 1, 0)}</strong> ${label('sumPower', {permanent: I18n.nRounding(sum.permanent, 1, 0)})}</li>
                    <li><strong>${I18n.nRounding(sum.perHour, 1, 0)}</strong> ${label('sumIncome')}</li>
                    <li><strong>${sum.canLevel}</strong> ${label('sumCanLevel', {xp: I18n.nRounding(sum.xpToCap, 1, 1)})}</li>
                    <li tooltip="${esc(Object.keys(sum.awakenGems).length || sum.awakenUnknown ? label('sumAwakenTip', {
        gems: Object.entries(sum.awakenGems).map(([element, gems]) => `${names.element(element)} ${I18n.nThousand(gems)}`).join(' · ') || '—',
        unknown: sum.awakenUnknown, teams: label('teamsPage')}) : '')}"><strong>${sum.toAwaken}</strong> ${label('sumAwaken')}</li>
                    <li><strong>${sum.missingStars}</strong> ${label('sumStars', {aff: I18n.nRounding(sum.affToMax, 1, 1)})}</li>
                    <li><strong>${sum.maxed}</strong> ${label('sumMaxed')}</li>
                    ${sum.goldToStars ? `<li tooltip="${esc(label('sumGoldTip'))}"><strong>${I18n.nRounding(sum.goldToStars, 1, 1)}</strong> ${label('sumGold', {
        time: sum.perHour ? hours(Math.max(sum.goldToStars - gold, 0) / sum.perHour) : '—',
        gold: I18n.nRounding(gold, 1, 1)})}</li>` : ''}
                </ul>
                <div class="harem-list-compare">${compare}</div>
                ${advice}
                ${teams}
                <div class="harem-list-scroll">
                    <table class="harem-list-table">
                        <thead><tr><th scope="col"><span class="sr-only">${label('compareTitle')}</span></th>${head}</tr></thead>
                        <tbody>${body || `<tr><td colspan="${COLUMNS.length + 1}" class="harem-list-empty">${label('empty')}</td></tr>`}</tbody>
                    </table>
                </div>
            `)
        }

        $(document).on('click', '.harem-list-toggle', open)
        $overlay.on('click', close)
        $panel.on('click', '.harem-list-close', close)
        $(document).on('keydown', event => {
            if (event.key === 'Escape' && !$panel.prop('hidden')) {close()}
        })
        $panel.on('input', '.harem-list-search', event => {
            state.search = event.target.value
            save()
            // keep the cursor in the search box while the table follows the typing
            const position = event.target.selectionStart
            render()
            const $search = $panel.find('.harem-list-search')
            $search.trigger('focus')
            $search[0].setSelectionRange(position, position)
        })
        $panel.on('change', '.harem-list-filter', event => {
            state[event.target.name] = event.target.value
            save()
            render()
            $panel.find(`.harem-list-filter[name=${event.target.name}]`).trigger('focus')
        })
        $panel.on('toggle', '.harem-list-advice', event => {
            state[$(event.target).hasClass('harem-list-team-plan') ? 'teamsOpen' : 'advice'] = event.target.open
            save()
        })
        $panel.on('click', '.harem-list-reset', () => {
            state = {...state, search: '', rarity: '', element: '', carac: '', role: '', pending: ''}
            save()
            render()
        })
        $panel.on('click', '.harem-list-sort', event => {
            const {key} = event.currentTarget.dataset
            state.direction = state.sort === key && state.direction === 'desc' ? 'asc' : 'desc'
            state.sort = key
            save()
            render()
            $panel.find(`.harem-list-sort[data-key=${key}]`).trigger('focus')
        })
        // a compared girl can be dropped even when the filters hide her row
        $panel.on('click', '.harem-list-uncompare', event => {
            state.compare = state.compare.filter(id => id !== event.currentTarget.dataset.id)
            save()
            render()
        })
        $panel.on('change', '.harem-list-compare-box', event => {
            const {id} = event.target.dataset
            state.compare = event.target.checked
                ? [...state.compare.filter(other => other !== id), id].slice(-COMPARE_MAX)
                : state.compare.filter(other => other !== id)
            save()
            render()
        })
    }
}

export default HaremListModule
