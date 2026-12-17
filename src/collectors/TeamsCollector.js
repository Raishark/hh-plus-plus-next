import { lsKeys } from '../common/Constants'
import { reportError } from '../common/diagnostics'
import Helpers from '../common/Helpers'
import { RARITIES } from '../data/Rarities'
import { extractTeams } from '../modules/BattleSimulatorModule/compareTeams'

const ID_FROM_URL_REGEX = /(?<id>[0-9]+)\/ico(?<level>[0-9])(-[0-9]+x)?\.[a-z]+(\?v=[0-9]+)?$/i
const ELEMENT_FROM_URL_REGEX = /(?<element>[A-Z][a-z]+)\.[a-z]+(\?v=[0-9]+)?$/i

const extractIdFromUrl = (url) => {
    const matches = url.match(ID_FROM_URL_REGEX)
    if (!matches || !matches.groups) {
        return {}
    }

    const {groups: {id, level}} = matches
    return {id, level}
}
const extractElementFromUrl = (url) => {
    const matches = url.match(ELEMENT_FROM_URL_REGEX)
    if (!matches || !matches.groups) {
        return
    }

    const {groups: {element}} = matches
    return element
}

class TeamsCollector {
    static collect() {
        if (Helpers.isCurrentPage('teams')) {
            Helpers.defer(() => {
                const {teams_data} = window
                try {
                    Helpers.lsSet(lsKeys.TEAM_STATS, {updatedAt: window.server_now_ts, teams: extractTeams(teams_data)})
                } catch (e) {
                    reportError('team stats', e)
                }

                const team_list = Object.keys(teams_data).map((key) => teams_data[key])
                // for the team planner: how the game counts synergies, and the saved teams with the game's own power
                const saved = team_list.filter(({id_team, girls_ids}) => id_team && girls_ids?.length)
                // gems for the next awakening, as the game gives them for the girls in teams: by rarity and awakening level
                const costs = {...Helpers.lsGet(lsKeys.AWAKEN_COSTS)}
                saved.flatMap(({girls}) => girls || []).forEach(({girl, awakening_level, awakening_costs}) => {
                    if (girl?.rarity && awakening_level != null && +awakening_costs > 0) {costs[`${girl.rarity}:${awakening_level}`] = +awakening_costs}
                })
                Helpers.lsSet(lsKeys.AWAKEN_COSTS, costs)
                const synergies = saved.find(({synergies}) => synergies?.length)?.synergies
                if (synergies) {
                    Helpers.lsSet(lsKeys.TEAM_PLAN, {
                        at: window.server_now_ts,
                        size: saved[0].max_team_size || 7,
                        elements: synergies.map(({element: {type}, bonus_identifier, team_bonus_per_girl, team_bonus_max_amount, harem_bonus_multiplier}) =>
                            ({type, name: `${bonus_identifier || ''}`.trim(), perGirl: +team_bonus_per_girl, max: +team_bonus_max_amount, harem: +harem_bonus_multiplier})),
                        teams: saved.map(({id_team, girls_ids, total_power, selected_for_battle_type, caracs, synergies: teamSynergies}) =>
                            ({id: id_team, girls: girls_ids.map(String), power: +total_power, modes: selected_for_battle_type || [],
                                // the game's fight stats of the team, to calibrate the estimates of other teams
                                caracs, synergies: Object.fromEntries((teamSynergies || []).map(({element: {type}, bonus_multiplier}) => [type, +bonus_multiplier]))})),
                        hero: window.shared?.Hero?.infos?.caracs,
                    })
                }
                const teamsDict = {}
                const teamIds = []

                $('.team-slot-container[data-is-empty!="1"]').each((i, slot) => {
                    const teamId = $(slot).data('id-team')
                    const icon = $(slot).find('img').attr('girl-ico-src')
                    const {id: iconId, level: iconLevel} = extractIdFromUrl(icon)

                    const themeIcons = $(slot).find('.team-slot-themes-container img').map((i,el)=>$(el).attr('src')).toArray()
                    const themeElements = themeIcons.map(extractElementFromUrl)

                    const classes = $(slot).attr('class').replace(/\s+/g, ' ').split(' ')
                    const iconRarity = RARITIES.find(rarity => classes.includes(rarity))

                    teamsDict[teamId] = {
                        teamId,
                        iconId,
                        iconLevel,
                        iconRarity,
                        themeElements,
                    }
                    teamIds.push(teamId)
                })

                teamIds.forEach(teamId => {
                    teamsDict[teamId].girls = team_list.find((team) => team.id_team == teamId).girls_ids
                })

                const teams = {
                    teamsDict,
                    teamIds
                }
                Helpers.setTeamsDictionary(teams)
            })
        }
    }
}

export default TeamsCollector
