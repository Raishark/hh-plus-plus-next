import CoreModule from '../CoreModule'
import Helpers from '../../common/Helpers'
import I18n from '../../i18n'
import { lsKeys } from '../../common/Constants'
import { clubSummary, recordClub, changesSince, upgradesSummary } from './stats'

import styles from './styles.lazy.scss'

const {$} = Helpers

const MODULE_KEY = 'clubStats'

// a tiny share would read as «0 %»
const percent = share => share > 0 && share < 0.001 ? '< 0,1 %' : `${I18n.nRounding(100 * share, 1, 0)} %`
const signed = value => `${value > 0 ? '+' : value < 0 ? '−' : ''}${I18n.nRounding(Math.abs(value), 1, 0)}`

class ClubStatsModule extends CoreModule {
    constructor () {
        super({
            baseKey: MODULE_KEY,
            label: I18n.getModuleLabel('config', MODULE_KEY),
            default: true
        })
        this.label = I18n.getModuleLabel.bind(this, MODULE_KEY)
    }

    shouldRun () {
        return Helpers.isCurrentPage('clubs')
    }

    run () {
        if (this.hasRun || !this.shouldRun()) {return}

        styles.use()
        Helpers.defer(() => {
            const {members_list, server_now_ts} = window
            if (!Array.isArray(members_list) || !members_list.length) {return}

            // the history stays in this browser only: it is never sent anywhere
            const day = new Date((server_now_ts || Date.now() / 1000) * 1000).toLocaleDateString('sv')
            const before = Helpers.lsGet(lsKeys.CLUB_HISTORY) || []
            const changes = changesSince(before, day, members_list)
            Helpers.lsSet(lsKeys.CLUB_HISTORY, recordClub(before, day, members_list))

            const upgrades = window.upgrades_information?.upgrades
            if (upgrades) {
                const show = () => this.showUpgrades(upgradesSummary(upgrades), window.hero_club_info?.max_members)
                Helpers.doWhenSelectorAvailable('#upgrades', () => {
                    show()
                    // the game redraws this tab when it is opened
                    new MutationObserver(() => {
                        if (!$('#upgrades .script-club-upgrades').length) {show()}
                    }).observe($('#upgrades')[0], {childList: true})
                })
            }

            const summary = clubSummary(members_list, window.shared?.Hero?.infos?.id)
            // for the dashboard's club card, on any page; stays in this browser
            const {missing, cheapest} = upgradesSummary(upgrades)
            Helpers.lsSet(lsKeys.CLUB_SNAPSHOT, {at: server_now_ts, day, summary, heroId: `${window.shared?.Hero?.infos?.id ?? ''}`,
                upgrades: upgrades ? {missing, cheapest: cheapest && {key: cheapest.key, missing: cheapest.missing}} : null})
            Helpers.doWhenSelectorAvailable('#members .data-list', () => {
                this.showSummary(summary, changes)
                this.annotateRows(members_list, summary.total, changes)
                // the game redraws the rows when it sorts them
                new MutationObserver(() => this.annotateRows(members_list, summary.total, changes))
                    .observe($('#members .data-list')[0], {childList: true})
            })
        })

        this.hasRun = true
    }

    showSummary (summary, changes) {
        const label = this.label
        const pill = (value, text, tooltip) => `<li${tooltip ? ` tooltip="${tooltip}"` : ''}><strong>${value}</strong> ${text}</li>`
        const items = [
            pill(I18n.nRounding(summary.total, 1, 0), label('total')),
            pill(I18n.nRounding(summary.average, 1, 0), label('average'), label('medianTip', {median: I18n.nRounding(summary.median, 1, 0)})),
            pill(percent(summary.top3Share), label('top3')),
            pill(summary.idle, label('idle')),
            pill(summary.averageLevel, label('level')),
        ]
        if (summary.heroRank) {
            items.push(pill(`${summary.heroRank}.º`, label('you', {share: percent(summary.heroShare)})))
        }
        if (changes) {
            items.push(pill(signed(changes.total), label('since', {day: new Date(`${changes.since}T12:00`).toLocaleDateString(I18n.getLang(), {day: 'numeric', month: 'short'})})))
        }
        $('#club_members .script-club-summary').remove()
        $('#club_members > .tabs-switcher').append(`<ul class="script-club-summary" aria-label="${label('title')}">${items.join('')}</ul>`)
    }

    showUpgrades ({missing, cheapest, stuck}, maxMembers) {
        const label = this.label
        const bonus = ({key, bonus: value}) => key === 'member_cap' ? `+${value}` : `${I18n.nRounding(100 * value, 1, 0)} %`
        const items = [`<li><strong>${I18n.nThousand(missing)}</strong> ${label('upgradesMissing')}</li>`]
        if (cheapest) {
            items.push(`<li tooltip="${label('upgradesCheapestTip', {name: label(`upgrade_${cheapest.key}`), from: bonus(cheapest), to: bonus({...cheapest, bonus: cheapest.nextBonus})})}">${label('upgradesCheapest', {name: label(`upgrade_${cheapest.key}`), missing: I18n.nThousand(cheapest.missing), from: bonus(cheapest), to: bonus({...cheapest, bonus: cheapest.nextBonus})})}</li>`)
        }
        stuck.forEach(upgrade => {
            items.push(`<li class="script-club-stuck"${upgrade.key === 'member_cap' ? ` tooltip="${label('upgradesMemberCapTip', {max: maxMembers || '?'})}"` : ''}>${label(upgrade.key === 'member_cap' ? 'upgradesMemberCap' : 'upgradesStuck', {name: label(`upgrade_${upgrade.key}`), contributed: I18n.nThousand(upgrade.contributed), cost: I18n.nThousand(upgrade.cost), max: maxMembers || '?'})}</li>`)
        })
        $('#upgrades .script-club-upgrades').remove()
        $('#upgrades').prepend(`<ul class="script-club-summary script-club-upgrades" aria-label="${label('upgradesTitle')}">${items.join('')}</ul>`)
    }

    annotateRows (members, total, changes) {
        const byName = new Map(members.map(member => [`${member.nickname}`.trim(), member]))
        $('#members .data-list .data-row.body-row').each((_, row) => {
            const $row = $(row)
            const member = byName.get($row.find('[column=nickname]').text().trim())
            const $points = $row.find('[column=contribution_points]')
            if (!member || !$points.length || $points.find('.script-club-share').length) {return}
            const parts = [total ? percent((+member.contribution_points || 0) / total) : '']
            const change = changes?.byId[`${member.id_member}`]
            if (change) {parts.push(signed(change))}
            const $number = $points.find('p').first()
            const $target = $number.length ? $number : $points
            $target.append(`<span class="script-club-share${change > 0 ? ' up' : ''}">${parts.filter(Boolean).join(' · ')}</span>`)
        })
    }
}

export default ClubStatsModule
