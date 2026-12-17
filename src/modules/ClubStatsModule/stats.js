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
