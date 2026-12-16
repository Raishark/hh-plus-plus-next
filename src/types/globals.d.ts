declare module '*.lazy.scss' {
    const styles: import('../common/lazyStyle').LazyStyle
    export default styles
}

interface GameEnergy {
    amount: number
    max_regen_amount: number
    max_amount: number
    seconds_per_point: number
}

interface GameHero {
    energies: Record<string, GameEnergy | undefined>
}

interface GameTimer {
    format_time_short(seconds: number): string
}

declare const GM_info: {script: {version: string}}

interface Window {
    $: any
    /** only on the league page; `season_end_at` is the seconds left */
    opponents_list?: (import('../modules/DashboardModule/recommendations').LeagueOpponent & {player_league_points?: number})[]
    season_end_at?: number | string
    opponents?: object
    server_now_ts: number
    Hero?: GameHero
    shared?: {Hero: GameHero, timer: GameTimer}
}
