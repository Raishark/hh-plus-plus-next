import {
    ActivitiesCollector,
    BlessingsCollector,
    BoosterStatusCollector,
    ClubStatusCollector,
    EventVillainsCollector,
    GirlDictionaryCollector,
    HaremFilterCollector,
    HomeCollector,
    LabyrinthInfoCollector,
    LeagueInfoCollector,
    MarketInfoCollector,
    PathEventCollector,
    QuestStatusCollector,
    RewardFlagsCollector,
    SeasonStatsCollector,
    SidequestStatusCollector,
    TeamsCollector,
    TimerCollector
} from './collectors'
import { reportError } from './common/diagnostics'
import Helpers from './common/Helpers'
import TableAnnotation from './common/TableAnnotation'
import Config from './config'
import * as modules from './modules'
import LeaderboardSupportersIndicatorsModule from './modules/LeaderboardSupportersIndicatorsModule'

const runScript = () => {
    const config = new Config()

    // base modules
    const collectors = [
        GirlDictionaryCollector,
        BlessingsCollector,
        HaremFilterCollector,
        TeamsCollector,
        EventVillainsCollector,
        SeasonStatsCollector,
        MarketInfoCollector,
        LabyrinthInfoCollector,
        LeagueInfoCollector,
        TimerCollector,
        BoosterStatusCollector,
        ClubStatusCollector,
        QuestStatusCollector,
        SidequestStatusCollector,
        PathEventCollector,
        HomeCollector,
        RewardFlagsCollector,
        ActivitiesCollector
    ]
    collectors.forEach((collector, i) => {
        try {
            collector.collect()
        } catch (e) {
            reportError(`collector ${i}`, e)
        }
    })

    TableAnnotation.run()

    new LeaderboardSupportersIndicatorsModule().run()

    // configurable modules

    // core
    config.registerGroup({
        key: 'core',
        name: `${Helpers.getGameKey()}++ Core`
    })

    // style tweaks
    config.registerGroup({
        key: 'st',
        name: 'Style Tweaks',
        iconEl: '<div></div>'
    })

    Object.values(modules).forEach(module => {
        config.registerModule(new module())
    })

    // expose config for other scripts to register their own modules
    window.hhPlusPlusConfig = {
        registerGroup: config.registerGroup.bind(config),
        registerModule: config.registerModule.bind(config),
        runModules: config.runModules.bind(config),
        loadConfig: config.loadConfig.bind(config),
        mountSettings: config.mountSettings.bind(config),
    }

    config.loadConfig()

    config.runModules()

    Helpers.runDeferred()

    $(document).trigger('hh++-bdsm:loaded')
}

if (!window.$) {
    console.log('HH++ WARNING: No jQuery found. Probably an error page. Ending the script here')
} else if (window.hhPlusPlusConfig) {
    console.warn('HH++ WARNING: another HH++ version is already running. Disable it in Tampermonkey to use this one')
} else if (location.pathname === '/' && (location.hostname.includes('www') || location.hostname.includes('test'))) {
    // iframe container, do nothing.
} else if (['/integrations/', '/index.php'].some(path => path === location.pathname) && location.hostname.includes('nutaku')) {
    // nutaku post-login home screen, redirect.
    $(document).ready(() => {
        const {navigate} = window.shared ? window.shared.general : window
        navigate('/home.html')
    })
} else if (document.getElementById('loading-overlay')) {
    // loading page, do nothing.
} else {
    runScript()
}
