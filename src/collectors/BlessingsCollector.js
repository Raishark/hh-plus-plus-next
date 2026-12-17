import { lsKeys } from '../common/Constants'
import Helpers from '../common/Helpers'
import { ELEMENTS } from '../data/Elements'
import { RARITIES } from '../data/Rarities'

const CATEGORY_KEYS = {
    'eye_colors': 'haremdex_eye_color',
    'hair_colors': 'haremdex_hair_color',
    'zodiac': 'haremdex_zodiac_sign',
    'rarity': 'selectors_Rarity',
    'element': 'element',
    'role': 'girl_role'
}
const GIRL_FAV_POS = ['Favorite position', 'Lieblingsstellung', 'Posición favorita', 'Position préférée', 'Posizione preferita', 'お気に入りの体位', 'Favoriete positie', 'Любимая поза', 'Favorite competence']
// the game's texts can carry line breaks ("Color de Ojos\r\n Lila")
const clean = text => `${text || ''}`.replace(/\s+/g, ' ').trim()

// "Elemento Voyeur" -> ['element', 'Voyeur']: the condition line is "<category> <value>" in every language,
// unlike the title ("Semana de la Voyeur"), whose wording changes per language
export const splitCondition = (condition, labels) => {
    const text = clean(condition)
    const lower = text.toLowerCase()
    for (const [key, label] of labels) {
        const name = clean(label).toLowerCase()
        if (name && lower.startsWith(`${name} `)) {
            return [key, text.slice(name.length + 1)]
        }
    }
    return []
}

const collectWeekInfo = (week, time) => {
    if (!week?.length) {return {}}
    const {GT} = window
    const blessings = []
    const ends_at = Math.round((time + week[0].remaining_time) / 60) * 60
    const labels = [
        ...Object.entries(CATEGORY_KEYS).map(([key, design]) => [key, GT.design[design]]),
        ...GIRL_FAV_POS.map(label => ['figure', label])
    ]

    week.forEach(({description}) => {
        const $description = $(`<p>${description}</p>`)
        const [key, value_raw] = splitCondition($description.find('.blessing-condition').text(), labels)
        let value
        switch (key) {
        case 'eye_colors':
        case 'hair_colors':
            value = Object.entries(GT.colors).find(color => clean(color[1]) === value_raw)?.at(0)
            break
        case 'zodiac':
            value = Object.entries(GT.zodiac).find(zodiac => clean(zodiac[1]) === value_raw)?.at(0)
            break
        case 'figure': {
            const fig_index = GT.figures.findIndex(figure => clean(figure) === value_raw)
            if (fig_index > -1) {
                value = fig_index
            }
            break
        }
        case 'rarity':
            value = RARITIES.find(rarity => clean(`${GT.design[`girls_rarity_${rarity}`]}`.split('<')[0]) === value_raw)
            break
        case 'element':
            value = ELEMENTS.find(element => clean(GT.design[`${element}_flavor_element`]) === value_raw)
            break
        case 'role': {
            const role = Object.keys(GT.design).find(design => /^girl_role_\d+_name$/.test(design) && clean(GT.design[design]) === value_raw)
            if (role) {
                value = parseInt(role.match(/\d+/)[0], 10)
            }
            break
        }
        }
        const bonus = parseInt($description.find('.blessing-bonus').text().match(/\d+/)?.at(0))

        if (key && value != null && bonus) {
            blessings.push({
                key,
                value,
                bonus
            })
        }
    })

    return {
        blessings,
        ends_at
    }
}

class BlessingsCollector {
    static collect() {
        const start = performance.now()

        Helpers.defer(() => {
            const blessings = Helpers.lsGet(lsKeys.BLESSINGS) || {}
            const {server_now_ts} = window
            // handle rollover
            if (server_now_ts > blessings?.next?.ends_at) {
                blessings.next = {}

                Helpers.lsSet(lsKeys.BLESSINGS, blessings)
            }
            if (server_now_ts > blessings?.current?.ends_at) {
                blessings.current = blessings?.next || {}
                blessings.next = {}

                Helpers.lsSet(lsKeys.BLESSINGS, blessings)
            }

            Helpers.onAjaxResponse(/action=get_girls_blessings/i, (response) => {
                const delay = server_now_ts + Math.round((performance.now() - start)/1000)
                const {active, upcoming} = response
                blessings.current = collectWeekInfo(active, delay)
                blessings.next = collectWeekInfo(upcoming, delay)

                Helpers.lsSet(lsKeys.BLESSINGS, blessings)
            })
        })
    }
}

export default BlessingsCollector
