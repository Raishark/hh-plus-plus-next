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
    currencies?: Record<string, unknown>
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
    /** only on the teams page */
    teams_data?: object
    /** only on the season arena */
    opponents?: Record<string, import('../modules/DashboardModule/recommendations').SeasonOpponent>
    /** on the fight pages: your team as it fights */
    hero_data?: {team?: import('../modules/BattleSimulatorModule/compareTeams').Team}
    server_now_ts: number
    /** the highest level a girl can reach */
    GIRL_MAX_LEVEL?: number
    hhPlusPlusConfig: {mountSettings(container: HTMLElement): void}
    Hero?: GameHero
    shared?: {Hero: GameHero, timer: GameTimer}
}
