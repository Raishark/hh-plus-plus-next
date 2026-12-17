// Which of a week's blessings a girl gets (BlessingsCollector stores them as {key, value, bonus}).
// Checked on 295 girls against the game's own figures: the classic modes get every blessing but the role one,
// the modes with roles get all of them.
export const blessingBonuses = (girl, blessings, roles = true) => (blessings || [])
    .filter(({key}) => roles || key !== 'role')
    .map(({key, value, bonus}) => (key.includes('colors') ? girl?.[key]?.includes(value) : girl?.[key] === value)
        || (key === 'rarity' && value === 'common' && girl?.[key] === 'starting') ? bonus : 0)

export const blessingMultiplier = (girl, blessings, roles = true) =>
    blessingBonuses(girl, blessings, roles).reduce((total, bonus) => total * (1 + bonus / 100), 1)
