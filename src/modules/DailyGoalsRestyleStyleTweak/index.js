import STModule from '../STModule'
import Helpers from '../../common/Helpers'
import I18n from '../../i18n'
import { lsKeys } from '../../common/Constants'
import { goalsReach } from '../DashboardModule/entries'

import styles from './styles.lazy.scss'

const MODULE_KEY = 'dailyGoals'

class DailyGoalsRestyleStyleTweak extends STModule {
    constructor () {
        const configSchema = ({
            baseKey: MODULE_KEY,
            label: I18n.getModuleLabel('stConfig', MODULE_KEY),
            default: true
        })
        super({
            configSchema,
            styles
        })
    }

    shouldRun () {
        return Helpers.isCurrentPage('activities')
    }

    // under the potions bar: what the goals left still give, with what the activities collector stored
    runExtra () {
        const show = (tries = 10) => {
            const stored = Helpers.lsGet(lsKeys.ACTIVITIES)
            // the one of this visit, not of an earlier one
            const activities = stored && stored.updatedAt >= (window.server_now_ts ?? 0) - 60 ? stored : null
            const $section = $('#daily_goals .progress-section')
            // the game draws the potions counter late, the collector stores it then
            if ((!activities || activities.potions === undefined || !$section.length) && tries > 0) {
                setTimeout(() => show(tries - 1), 500)
                return
            }
            if (!activities || !$section.length) {return}

            const {left, potionsLeft, reach} = goalsReach(activities)
            const label = (key, values) => I18n.getModuleLabel('dashboard', key, values)
            const text = !left ? label('goalsDone')
                : reach > (activities.potions ?? 0) ? label('goalsReach', {left, potions: potionsLeft, reach})
                    : label('goalsNoChest', {left, potions: potionsLeft})
            $section.find('.script-goals-reach').remove()
            $section.append($('<p class="script-goals-reach"></p>').text(text))
        }
        Helpers.defer(() => show())
    }

    tearDown () {
        $('.script-goals-reach').remove()
        super.tearDown()
    }
}

export default DailyGoalsRestyleStyleTweak