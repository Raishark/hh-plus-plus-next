import Affection from '../../data/Affection'
import GirlXP from '../../data/GirlXP'
import { RARITIES } from '../../data/Rarities'
import { SALARY_TIMES } from '../../data/Salary'
import { blessingMultiplier } from '../../common/blessings'

const multiplier = bonuses => (bonuses || []).reduce((total, bonus) => total * (1 + bonus / 100), 1)
const sum = values => values.reduce((total, value) => total + value, 0)

// one row per owned girl HH++ has seen, with what is left to upgrade her
// awakenCosts: gems for the next awakening by 'rarity:awakening level', as the game gave them (unknown ones stay null)
// nextBlessings: next week's blessings as BlessingsCollector stores them, to weigh upgrades for when they change
export const toRows = (dictionary, maxLevel, awakenCosts = {}, nextBlessings = null) => [...dictionary]
    .filter(([, girl]) => girl.shards === 100 && girl.level && RARITIES.includes(girl.rarity))
    .map(([id, girl]) => {
        const {name, rarity, element, class: carac, role, figure, level, xp = 0, affection = 0, salary = 0} = girl
        const levelCap = girl.level_cap || 250
        const grade = girl.grade || 0
        const graded = girl.graded || 0
        // the stats the game shows for her now (level, stars and what she wears)
        const raw = Object.values(girl.caracs || {}).map(value => +value || 0)
        const stats = raw.map(Math.round)
        // checked on 295 girls: shown stats = (level x stars + equipment + skills) x this week's classic blessings
        const blessing = multiplier(girl.blessings?.classic)
        // unrounded: a level 1 girl has stats like 5.07, and growth multiplies them by hundreds
        const permanentRaw = sum(raw) / blessing
        const permanent = blessing > 1 ? Math.round(permanentRaw) : sum(stats)
        const equipment = sum((girl.equips || []).map(equip => sum([1, 2, 3].map(index => +equip.caracs?.[`carac${index}`] || 0))))
        const ownRaw = Math.max(permanentRaw - equipment, 0)
        const own = Math.round(ownRaw)
        // estimate: her own part grows in step with level x (1 + 0.3 x stars); skills are a small flat part of it
        const growth = (toLevel, toStars) => Math.round(ownRaw * ((toLevel / level) * (1 + 0.3 * toStars) / (1 + 0.3 * graded) - 1))
        const xpToCap = Math.max((GirlXP[rarity][levelCap - 2] || 0) - xp, 0)
        const affToMax = graded < grade ? Math.max(Affection[rarity].totalAff(grade) - affection, 0) : 0
        // awakening raises the level cap by 50: the power comes from levelling up to the new cap, which also costs XP
        const canAwaken = level >= levelCap && levelCap < maxLevel
        const pending = []
        if (level < levelCap) {pending.push('level')}
        if (level >= levelCap && levelCap < maxLevel) {pending.push('awaken')}
        if (graded < grade) {pending.push('stars')}
        // her affection already pays the next star: only the game's gold is missing
        if (graded < grade && affection >= Affection[rarity].totalAff(graded + 1)) {pending.push('starReady')}
        return {
            id: `${id}`, name, rarity, element, carac, role, figure, level, levelCap, grade, graded,
            rarityRank: RARITIES.indexOf(rarity),
            // the game's own figure (Waifu page), else from her payment time, else the usual time for her stars
            perHour: girl.salary_per_hour > 0 ? Math.round(girl.salary_per_hour) : girl.pay_time > 0 ? Math.round(salary / girl.pay_time * 3600) : SALARY_TIMES[graded] ? Math.round(salary / (SALARY_TIMES[graded] / 60)) : 0,
            stats,
            power: sum(stats),
            permanent, equipment, own,
            blessed: sum(stats) - permanent,
            rolesPower: Math.round(permanent * multiplier(girl.blessings?.roles)),
            // this week: the game's own bonuses; next week: worked out with the rule checked on 295 girls (null when unknown)
            bless: {now: blessing, rolesNow: multiplier(girl.blessings?.roles),
                next: nextBlessings ? blessingMultiplier(girl, nextBlessings, false) : null, rolesNext: nextBlessings ? blessingMultiplier(girl, nextBlessings) : null},
            levelGain: level < levelCap ? growth(levelCap, graded) : 0,
            starsGain: graded < grade ? growth(level, grade) : 0,
            nextStarGold: graded < grade ? Affection[rarity].totalSC(graded + 1) - (graded > 0 ? Affection[rarity].totalSC(graded) : 0) : 0,
            goldToStars: graded < grade ? Affection[rarity].totalSC(grade) - (graded > 0 ? Affection[rarity].totalSC(graded) : 0) : 0,
            mainStat: stats[carac - 1] || 0,
            xpToCap, affToMax, pending,
            awakenGain: canAwaken ? growth(levelCap + 50, graded) : 0,
            awakenXp: canAwaken ? Math.max((GirlXP[rarity][levelCap + 48] || 0) - xp, 0) : 0,
            awakenGems: canAwaken ? awakenCosts[`${rarity}:${(levelCap - 250) / 50}`] ?? null : 0,
        }
    })

const SORT_KEYS = {rarity: 'rarityRank', stars: 'graded'}

export const filterRows = (rows, {search = '', rarity = '', element = '', carac = '', role = '', pending = ''} = {}) => {
    const needle = search.trim().toLowerCase()
    return rows.filter(row => (!needle || row.name.toLowerCase().includes(needle))
        && (!rarity || row.rarity === rarity)
        && (!element || row.element === element)
        && (!carac || `${row.carac}` === `${carac}`)
        && (!role || `${row.role}` === `${role}`)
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
    power: rows.reduce((total, row) => total + row.power, 0),
    permanent: rows.reduce((total, row) => total + row.permanent, 0),
    equipment: rows.reduce((total, row) => total + row.equipment, 0),
    blessed: rows.reduce((total, row) => total + row.blessed, 0),
    averageLevel: rows.length ? Math.round(rows.reduce((sum, row) => sum + row.level, 0) / rows.length) : 0,
    xpToCap: rows.reduce((sum, row) => sum + row.xpToCap, 0),
    affToMax: rows.reduce((sum, row) => sum + row.affToMax, 0),
    goldToStars: rows.reduce((sum, row) => sum + row.goldToStars, 0),
    // gems for the next awakening of each girl, by her element; girls whose cost HH++ has not seen yet are counted apart
    awakenGems: rows.reduce((gems, row) => row.awakenGems ? {...gems, [row.element]: (gems[row.element] || 0) + row.awakenGems} : gems, {}),
    awakenUnknown: rows.filter(row => row.awakenGems === null).length,
    canLevel: rows.filter(row => row.pending.includes('level')).length,
    toAwaken: rows.filter(row => row.pending.includes('awaken')).length,
    missingStars: rows.filter(row => row.pending.includes('stars')).length,
    maxed: rows.filter(row => !row.pending.length).length,
})

// best upgrades for a goal: estimated power gained per resource spent
const GOALS = {
    xp: {gain: 'levelGain', cost: 'xpToCap', per: 1000},
    affection: {gain: 'starsGain', cost: 'affToMax', per: 1000},
    gold: {gain: 'starsGain', cost: 'goldToStars', per: 1000000},
    gems: {gain: 'awakenGain', cost: 'awakenGems', per: 100},
}
export const recommend = (rows, goal, count = 5) => {
    const {gain, cost, per} = GOALS[goal]
    return rows.filter(row => row[gain] > 0 && row[cost] > 0)
        .map(row => ({row, gain: row[gain], cost: row[cost], ratio: row[gain] / row[cost] * per}))
        .sort((a, b) => b.ratio - a.ratio || a.row.name.localeCompare(b.row.name))
        .slice(0, count)
}