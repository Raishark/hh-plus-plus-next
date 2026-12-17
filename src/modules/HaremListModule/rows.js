import Affection from '../../data/Affection'
import GirlXP from '../../data/GirlXP'
import { RARITIES } from '../../data/Rarities'
import { SALARY_TIMES } from '../../data/Salary'

// one row per owned girl HH++ has seen, with what is left to upgrade her
export const toRows = (dictionary, maxLevel) => [...dictionary]
    .filter(([, girl]) => girl.shards === 100 && girl.level && RARITIES.includes(girl.rarity))
    .map(([id, girl]) => {
        const {name, rarity, element, class: carac, role, figure, level, xp = 0, affection = 0, salary = 0} = girl
        const levelCap = girl.level_cap || 250
        const grade = girl.grade || 0
        const graded = girl.graded || 0
        const base = girl.base_caracs || []
        // the stats the game shows for her now (level, stars and what she wears)
        const stats = Object.values(girl.caracs || {}).map(value => Math.round(+value || 0))
        const xpToCap = Math.max((GirlXP[rarity][levelCap - 2] || 0) - xp, 0)
        const affToMax = graded < grade ? Math.max(Affection[rarity].totalAff(grade) - affection, 0) : 0
        const pending = []
        if (level < levelCap) {pending.push('level')}
        if (level >= levelCap && levelCap < maxLevel) {pending.push('awaken')}
        if (graded < grade) {pending.push('stars')}
        return {
            id: `${id}`, name, rarity, element, carac, role, figure, level, levelCap, grade, graded,
            rarityRank: RARITIES.indexOf(rarity),
            // the game's own payment time when HH++ has seen it, else the usual one for her stars
            perHour: girl.pay_time > 0 ? Math.round(salary / girl.pay_time * 3600) : SALARY_TIMES[graded] ? Math.round(salary / (SALARY_TIMES[graded] / 60)) : 0,
            stats,
            power: stats.reduce((sum, value) => sum + value, 0),
            mainStat: stats[carac - 1] || 0,
            baseSum: base.reduce((sum, value) => sum + value, 0),
            xpToCap, affToMax, pending,
        }
    })

const SORT_KEYS = {rarity: 'rarityRank', stars: 'graded'}

export const filterRows = (rows, {search = '', rarity = '', element = '', carac = '', pending = ''} = {}) => {
    const needle = search.trim().toLowerCase()
    return rows.filter(row => (!needle || row.name.toLowerCase().includes(needle))
        && (!rarity || row.rarity === rarity)
        && (!element || row.element === element)
        && (!carac || `${row.carac}` === `${carac}`)
        && (!pending || (pending === 'max' ? !row.pending.length : row.pending.includes(pending))))
}

export const sortRows = (rows, key, direction = 'desc') => {
    const field = SORT_KEYS[key] || key
    const sign = direction === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
        const x = a[field]
        const y = b[field]
        const order = typeof x === 'string' ? x.localeCompare(y) : x - y
        // ties keep a stable, readable order: by name
        return sign * order || a.name.localeCompare(b.name)
    })
}

export const summarize = rows => ({
    count: rows.length,
    perHour: rows.reduce((sum, row) => sum + row.perHour, 0),
    power: rows.reduce((sum, row) => sum + row.power, 0),
    averageLevel: rows.length ? Math.round(rows.reduce((sum, row) => sum + row.level, 0) / rows.length) : 0,
    xpToCap: rows.reduce((sum, row) => sum + row.xpToCap, 0),
    affToMax: rows.reduce((sum, row) => sum + row.affToMax, 0),
    canLevel: rows.filter(row => row.pending.includes('level')).length,
    toAwaken: rows.filter(row => row.pending.includes('awaken')).length,
    missingStars: rows.filter(row => row.pending.includes('stars')).length,
    maxed: rows.filter(row => !row.pending.length).length,
})
