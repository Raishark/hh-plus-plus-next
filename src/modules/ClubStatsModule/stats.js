// how the club's contributions are shared out, and where you stand
export const clubSummary = (members, heroId) => {
    const points = members.map(({contribution_points}) => +contribution_points || 0)
    const sorted = [...points].sort((a, b) => b - a)
    const total = sorted.reduce((sum, value) => sum + value, 0)
    const middle = Math.floor(sorted.length / 2)
    const median = !sorted.length ? 0 : sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
    const hero = members.find(({id_member}) => `${id_member}` === `${heroId}`)
    const heroPoints = hero ? +hero.contribution_points || 0 : 0
    return {
        members: members.length,
        total,
        average: members.length ? Math.round(total / members.length) : 0,
        median,
        top3Share: total ? sorted.slice(0, 3).reduce((sum, value) => sum + value, 0) / total : 0,
        idle: points.filter(value => !value).length,
        averageLevel: members.length ? Math.round(members.reduce((sum, {level}) => sum + (+level || 0), 0) / members.length) : 0,
        heroRank: hero ? sorted.filter(value => value > heroPoints).length + 1 : 0,
        heroShare: hero && total ? heroPoints / total : 0,
    }
}

const KEEP_DAYS = 30

// one entry a day with everyone's contribution points, the last 30 days
export const recordClub = (history, day, members) => {
    const points = Object.fromEntries(members.map(({id_member, contribution_points}) => [`${id_member}`, +contribution_points || 0]))
    return [...history.filter(entry => entry.day !== day), {day, points}]
        .sort((a, b) => a.day.localeCompare(b.day))
        .slice(-KEEP_DAYS)
}

// what each member has given since the last day recorded before today
export const changesSince = (history, today, members) => {
    const before = [...history].reverse().find(({day}) => day < today)
    if (!before) {return null}
    const byId = {}
    let total = 0
    members.forEach(({id_member, contribution_points}) => {
        const was = before.points[`${id_member}`]
        if (was === undefined) {return}
        byId[`${id_member}`] = (+contribution_points || 0) - was
        total += byId[`${id_member}`]
    })
    return {since: before.day, byId, total}
}

// the club's upgrades: what each next rank costs (the game's figure, in kobans) and what is still missing.
// The member cap can hold more kobans than its cost without going up: with the club at its size limit it looks maxed
// (an interpretation: the game does not say so)
export const upgradesSummary = upgrades => {
    const list = Object.entries(upgrades || {}).map(([key, {level, contribution, bonus, next_level_bonus, next_level_contribution_amount, next_level_contribution_type}]) => {
        const cost = +next_level_contribution_amount || 0
        const contributed = +contribution || 0
        return {key, level: +level, bonus: +bonus, nextBonus: +next_level_bonus, contributed, cost, currency: next_level_contribution_type,
            missing: Math.max(cost - contributed, 0), stuck: cost > 0 && contributed >= cost}
    })
    const open = list.filter(({stuck, missing}) => !stuck && missing > 0)
    return {
        list,
        missing: open.reduce((total, {missing}) => total + missing, 0),
        cheapest: [...open].sort((a, b) => a.missing - b.missing || a.key.localeCompare(b.key))[0] || null,
        stuck: list.filter(({stuck}) => stuck),
    }
}
// points gained between two recorded days, by the whole club and by you (members who were there both days)
export const clubEvolution = (history, heroId) => {
    const days = []
    for (let index = 1; index < history.length; index++) {
        const before = history[index - 1].points
        const now = history[index].points
        const shared = Object.keys(now).filter(id => before[id] !== undefined)
        days.push({
            day: history[index].day,
            club: shared.reduce((total, id) => total + Math.max(now[id] - before[id], 0), 0),
            hero: now[`${heroId}`] !== undefined && before[`${heroId}`] !== undefined ? Math.max(now[`${heroId}`] - before[`${heroId}`], 0) : null,
        })
    }
    // the last day you gave something, among the recorded ones
    const lastGiven = [...days].reverse().find(({hero}) => hero > 0)?.day ?? null
    return {days, lastGiven}
}