import { buildBackup, parseBackup, restoreBackup } from '../common/backup'
import { reportError } from '../common/diagnostics'
import Helpers from '../common/Helpers'
import { colors, lsKeys } from '../common/Constants'
import Sheet from '../common/Sheet'
import Supporters from '../data/Supporters'
import I18n from '../i18n'
import tierIconGold from '../assets/hh-plus-plus-gold.svg'
import tierIconSilver from '../assets/hh-plus-plus-silver.svg'
import styles from './styles.lazy.scss'
const {$} = Helpers

const CONFIG_SEP = '_'

const TIER_ICONS = {
    gold: tierIconGold,
    silver: tierIconSilver,
}

const supportTiers = {
    'gold': 1,
    'silver': 2,
    'bronze': 3
}

const supporterToString = ({name, tier}) => `${supportTiers[tier]}_${name}`

const sortSupporters = (a,b) => {
    const aStr = supporterToString(a)
    const bStr = supporterToString(b)
    if (aStr < bStr) {
        return -1
    } else if (aStr > bStr) {
        return 1
    }
    return 0
}

const label = I18n.getModuleLabel.bind(I18n, 'configPane')

// the settings of the core group are too many for a single list. The ones that aren't here go to the general tab
const CATEGORIES = {
    general: [],
    combat: ['villain', 'simFight', 'league', 'leagueQuickNav', 'seasonStats', 'battleEndstate', 'champions', 'labyrinth', 'raid', 'villainBreadcrumbs', 'teamsFilter'],
    harem: ['harem', 'haremList', 'haremTeamsFilter', 'upgradeInfo', 'upgradeQuickNav', 'rewardShards', 'blessingSpreadsheetLink', 'gemStock'],
    shop: ['market', 'marketEquipsFilter', 'disableDragDrop', 'pachinkoNames', 'overridePachinkoConfirm'],
    home: ['homeScreen', 'homeScreenIcons', 'homeScreenOrder', 'homeScreenOldish', 'improvedWaifu', 'eventEndIndicators', 'refresh'],
    activities: ['popSort', 'sortDailyMissions', 'contestSummary', 'hideClaimedRewards', 'staticBackground', 'sidequestCompletionMarkers'],
}
const getTab = ({group, configSchema: {baseKey}}) =>
    group === 'core' ? Object.keys(CATEGORIES).find(key => CATEGORIES[key].includes(baseKey)) || 'general' : group

const getHelp = (group, baseKey) => {
    const help = group === 'core' ? I18n.getModuleLabel('configHelp', baseKey) : baseKey
    return help === baseKey ? '' : `<p class="setting-help">${help}</p>`
}

// without accents, so that "informacion" finds "información"
const searchable = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

class Config {
    constructor() {
        this.groups = []
        this.modules = []
        this.config = {}
        this.supporters = []
        // settings whose change needs the page to be loaded again
        this.pendingReload = new Set()
        this.hasRendered = false
        this.$configButton = null
        this.$configPane = null
        this.configPaneOpen = false
        this.colors = colors[Helpers.getGameKey()]

        if (Helpers.isCurrentPage('home')) {
            styles.use()
            Helpers.defer(() => {
                this.init()
                this.renderInteractables()
            })
        }
    }

    init() {
        this.gameIcon = $('.hh_logo>img').attr('src')
        this.gameTitle = $('.hh_logo').attr('title')
    }

    loadConfig () {
        const config = Helpers.lsGet(lsKeys.CONFIG)
        if (config) {
            Object.assign(this.config, (config))
        }
    }

    saveConfig () {
        Helpers.lsSet(lsKeys.CONFIG, this.config)
    }

    updateConfig (key, value) {
        this.config[key] = value
        this.saveConfig()

        const {module, subKey} = this.getModuleForKey(key)
        if (module) {
            // only some modules can be changed once they have run; changing it back leaves it as it was
            const canChange = typeof (subKey ? module.updateSubSetting : module.tearDown) === 'function'
            if (module.hasRun && !canChange && !this.pendingReload.delete(key)) {
                this.pendingReload.add(key)
            }
            this.$configPane.find('.config-reload').prop('hidden', !this.pendingReload.size)

            if (subKey) {
                if (typeof module.updateSubSetting === 'function') {
                    module.updateSubSetting(subKey, value)
                }
            } else {
                const $setting = this.$configPane.find(`.config-setting[rel=${key}]`)
                const $subSettings = $setting.find('.sub-settings input')
                if (value) {
                    this.runModule(module)
                    Helpers.runDeferred()
                    $setting.addClass('enabled')
                    $subSettings.prop('disabled', false)
                } else {
                    if (typeof module.tearDown === 'function') {
                        module.tearDown()
                    }
                    $setting.removeClass('enabled')
                    $subSettings.prop('disabled', true)
                    // the dashboard was turned off with the settings in it
                    if (!this.$configPane[0].isConnected) {
                        this.openConfigPane()
                    }
                }
                this.updateCounts()
            }
        }
    }

    registerGroup(group) {
        const {name, key} = group
        if (!name || !key) {
            throw new Error('cannot register invalid group, need both "key" and "name"', group)
        }

        if (this.groups.find(group => group.key === key)) {
            console.warn('hh++ config: merging duplicate group', key)
            return
        }
        this.groups.push(group)
    }

    registerModule(module) {
        const {group, configSchema} = module

        if (!group || !this.groups.find(({key}) => key === group)) {
            throw new Error(`cannot register module with unknown group ${group}`)
        }

        if (configSchema && configSchema.restriction) {
            const {restriction: {whitelist, blacklist}} = configSchema
            const gameKey = Helpers.getGameKey()
            if (blacklist) {
                if (blacklist.includes(gameKey)) {
                    return
                }
            } else if (whitelist) {
                if (!whitelist.includes(gameKey)) {
                    return
                }
            }
        }

        this.modules.push(module)

        this.config[this.getConfigKey(group, configSchema.baseKey)] = configSchema.default
        if (configSchema.subSettings) {
            configSchema.subSettings.forEach(setting => {
                this.config[this.getConfigKey(group, configSchema.baseKey, setting.key)] = setting.default
            })
        }
    }

    runModules () {
        this.modules.forEach(module => {
            const moduleEnabled = this.config[this.getConfigKey(module.group, module.configSchema.baseKey)]
            if (moduleEnabled) {
                // a module broken by a game update must not take the others down
                try {
                    this.runModule(module)
                } catch (e) {
                    reportError(`module ${module.configSchema.baseKey}`, e)
                }
            }
        })
    }

    runModule(module) {
        const subSettings = Object.keys(this.config)
            .filter(key => key.startsWith(`${this.getConfigKey(module.group, module.configSchema.baseKey)}${CONFIG_SEP}`))
            .map(key => ({ [key.replace(`${this.getConfigKey(module.group, module.configSchema.baseKey)}${CONFIG_SEP}`, '')]: this.config[key] }))
            .reduce((a, b) => Object.assign(a, b), {})
        module.run(subSettings)
    }

    getConfigKey (group, baseKey, subKey) {
        return [group, baseKey, subKey].filter(k=>k).join(CONFIG_SEP)
    }

    getModuleForKey (key) {
        const [kGroup, baseKey, subKey] = key.split(CONFIG_SEP)
        const module = this.modules.find(({group, configSchema}) => configSchema.baseKey === baseKey && group === kGroup)

        return {
            module,
            subKey
        }
    }

    renderInteractables () {
        if (this.hasRendered) {
            return
        }

        this.injectCSSVars()

        // $(document).ready
        this.renderConfigButton()
        // this.renderConfigPane()
        // this.setupEvents()

        this.hasRendered = true
    }

    renderConfigButton () {
        this.$configButton = $(`<div class="hh-plus-plus-config-button" hh_title="${this.gameTitle} ++" tooltip></div>`)
        this.$configButton.click(this.openConfigPane.bind(this))
        $('#contains_all').append(this.$configButton)
    }

    buildConfigPaneContent () {
        const tabs = [
            ...Object.keys(CATEGORIES).map(key => ({key, name: label(key)})),
            ...this.groups.filter(({key}) => key !== 'core').map(({key, name}) => ({key, name: key === 'st' ? label('st') : name}))
        ]

        return `
            <div class="config-header">
                <h3>${label('title')}</h3>
                <input type="search" class="config-search" placeholder="${label('search')}" aria-label="${label('search')}" />
                <button type="button" class="toggle-backup">${label('backup')}</button>
                <button type="button" class="toggle-credits">${label('credits')}</button>
                <button type="button" class="close-config-panel" aria-label="${label('close')}">×</button>
            </div>
            <div class="config-body">
                <div class="config-tabs">
                    ${tabs.map(({key, name}) => `<button type="button" class="config-tab" rel="${key}"><span>${name}</span><small></small></button>`).join('')}
                </div>
                <div class="config-content">
                    <p class="no-results" role="status"></p>
                    <div class="config-list">
                        ${this.modules.map(module => this.buildSetting(module)).join('')}
                    </div>
                    <div class="backup-panel">
                        <p>${label('backupHelp')}</p>
                        <button type="button" class="backup-save">${label('backupSave')}</button>
                        <button type="button" class="backup-choose">${label('backupChoose')}</button>
                        <input type="file" accept=".json,application/json" hidden />
                        <p class="backup-message" role="status"></p>
                        <button type="button" class="backup-restore" hidden>${label('backupRestore')}</button>
                    </div>
                    <div class="credits-panel">${this.buildCreditsPane()}</div>
                </div>
            </div>
            <div class="config-reload" role="status" hidden>
                <span>${label('needsReload')}</span>
                <button type="button">${label('reload')}</button>
            </div>`
    }

    buildSetting (module) {
        const {group, configSchema} = module
        const baseKey = this.getConfigKey(group, configSchema.baseKey)
        const baseVal = this.config[baseKey]
        return `
            <div class="config-setting ${baseVal ? 'enabled' : ''}" rel="${baseKey}" data-tab="${getTab(module)}">
                <label class="base-setting">
                    <span>${configSchema.label}</span>
                    <input type="checkbox" name="${baseKey}" ${baseVal ? 'checked="checked"' : ''} />
                </label>
                ${getHelp(group, configSchema.baseKey)}
                ${configSchema.subSettings ? `
                <div class="sub-settings">
                    ${configSchema.subSettings.map(subSetting => {
        const subKey = this.getConfigKey(group, configSchema.baseKey, subSetting.key)
        return `
                    <label>
                        <span>${subSetting.label}</span>
                        <input type="checkbox" name="${subKey}" ${this.config[subKey] ? 'checked="checked"' : ''} ${baseVal ? '' : 'disabled="disabled"'} />
                    </label>`
    }).join('')}
                </div>` : ''}
            </div>`
    }

    buildCreditsPane () {
        const {CHANGELOG, SPECIAL_THANKS, PATREON, DISCORD} = window.HHPlusPlus
        const {script: scriptInfo} = GM_info
        const {CODE_CONTRIBUTIONS, TRANSLATIONS} = SPECIAL_THANKS
        const {name, author, version} = scriptInfo

        return `
        <div class="credits-contents hh-scroll">
            <p>${label('creditsRunning', {name, author, version: `<a class="changelog" tooltip="${label('creditsChangelog')}" href="${CHANGELOG}" target="_blank">v${version}</a>`})}</p>
            <p>${label('creditsSupport', {link: `<a href="${PATREON}" target="_blank">`, end: '</a>'})}</p>
            <p>${label('creditsDiscord', {link: `<a href="${DISCORD}" target="_blank">`, end: '</a>'})}</p>
            <h2>${label('specialThanks')}</h2>
            <div class="thanks-container">
                <div class="thanks-supporters">
                    <h3>${label('patrons')}</h3>
                    <ul class="script-supporters">${this.supporters.sort(sortSupporters).map(({name, tier}) => `<li class="script-supporter-${tier}">${name}${['gold', 'silver'].includes(tier) ? `<img class="tier-icon" src="${TIER_ICONS[tier]}" tooltip="${label(`supporter_${tier}`)}"/>` : '' }</li>`).join('')}</ul>
                </div>
                <div class="thanks-code">
                    <h3>${label('codeContributions')}</h3>
                    <ul>${CODE_CONTRIBUTIONS.map(credit => `<li>${credit}</li>`).join('')}</ul>
                </div>
                <div class="thanks-translations">
                    <h3>${label('translations')}</h3>
                    <ul>${Object.entries(TRANSLATIONS).map(([credit, langs]) => `<li>${credit} ${langs.map(lang => `<span class="country country-${lang}"></span>`).join('')}</li>`).join('')}</ul>
                </div>
            </div>
        </div>
        `
    }

    renderConfigPane () {
        this.$configPane = $('<div class="hh-plus-plus-config-panel"></div>').append(this.buildConfigPaneContent())
        Supporters.getSupporters().then(supporters => {
            this.supporters = supporters
            this.$configPane.find('.credits-panel').html(this.buildCreditsPane())
        })

        this.setupEvents()
        this.updateCounts()
        this.selectConfigTab('general')
    }

    closeConfigPane () {
        if (!this.$configPane.hasClass('shown')) {
            return
        }
        this.$configPane.removeClass('shown')
        this.configPaneOpen = false
    }

    openConfigPane () {
        const dashboard = this.modules.find(({configSchema: {baseKey}}) => baseKey === 'dashboard')
        if (dashboard?.hasRun) {
            dashboard.openSettings()
        } else {
            this.mountSettings(document.getElementById('contains_all'), false)
            this.configPaneOpen = true
        }
    }

    /** Shows the settings inside of another window, or as their own one */
    mountSettings (container, embedded = true) {
        if (!this.$configPane) {
            // rendering lazily here so that all modules should have been registered at this point
            if (!Helpers.isCurrentPage('home')) {
                styles.use()
            }
            this.renderConfigPane()
        }
        this.$configPane.addClass('shown').toggleClass('embedded', embedded).appendTo(container)
    }

    selectConfigTab (key) {
        this.currentKey = key
        this.panel = null
        this.$configPane.find('.config-search').val('')
        this.showSettings()
    }

    /** The credits or the backup, instead of the settings */
    togglePanel (name) {
        this.panel = this.panel === name ? null : name
        this.$configPane.find('.config-search').val('')
        this.showSettings()
    }

    /** The credits or the backup, the results of the search in every tab, or the current tab */
    showSettings () {
        const words = searchable(this.$configPane.find('.config-search').val()).split(/\s+/).filter(Boolean)

        let results = 0
        this.$configPane.find('.config-setting').each((i, setting) => {
            const content = searchable(setting.textContent)
            const matches = !this.panel && (words.length ? words.every(word => content.includes(word)) : setting.dataset.tab === this.currentKey)
            setting.hidden = !matches
            results += matches
        })
        this.$configPane.find('.no-results').text(results || this.panel ? '' : label('noResults'))
        ;['credits', 'backup'].forEach(name => {
            this.$configPane.find(`.${name}-panel`).toggleClass('shown', this.panel === name)
            this.$configPane.find(`.toggle-${name}`).toggleClass('selected', this.panel === name)
        })
        this.$configPane.find('.config-tab').each((i, tab) => {
            $(tab).toggleClass('selected', !this.panel && !words.length && $(tab).attr('rel') === this.currentKey)
        })
        this.$configPane.find('.config-content').scrollTop(0)
    }

    updateCounts () {
        this.$configPane.find('.config-tab').each((i, tab) => {
            const $settings = this.$configPane.find('.config-setting').filter((i, setting) => setting.dataset.tab === $(tab).attr('rel'))
            $(tab).find('small').text(label('enabled', {count: $settings.filter('.enabled').length, total: $settings.length}))
        })
    }

    setupEvents () {
        this.$configPane.find('.config-tab').on('click', e => this.selectConfigTab($(e.currentTarget).attr('rel')))
        this.$configPane.find('.toggle-credits').on('click', () => this.togglePanel('credits'))
        this.$configPane.find('.toggle-backup').on('click', () => this.togglePanel('backup'))
        this.setupBackup()
        this.$configPane.find('.config-reload button').on('click', () => location.reload())
        this.$configPane.find('.close-config-panel').on('click', () => this.closeConfigPane())
        this.$configPane.find('.config-search').on('input', () => {
            this.panel = null
            this.showSettings()
        })
        Object.keys(this.config).forEach(key => {
            this.$configPane.find(`input[name=${key}]`).change((e) => {
                this.updateConfig(key, $(e.target).prop('checked'))
            })
        })
    }

    setupBackup () {
        const $panel = this.$configPane.find('.backup-panel')
        const $file = $panel.find('input')
        const $restore = $panel.find('.backup-restore')
        const now = () => Math.floor(Date.now() / 1000)
        let backup

        const show = (key, data) => {
            $panel.find('.backup-message').text(label(key, data))
            $restore.prop('hidden', !backup)
        }

        $panel.find('.backup-save').on('click', () => {
            const url = URL.createObjectURL(new Blob([JSON.stringify(buildBackup(GM_info.script.version, now()))], {type: 'application/json'}))
            const link = document.createElement('a')
            link.href = url
            link.download = `hh-plus-plus-${Helpers.getGameKey()}-${new Date().toLocaleDateString('sv')}.json`
            link.click()
            setTimeout(() => URL.revokeObjectURL(url), 10000)
            show('backupSaved', {file: link.download})
        })
        $panel.find('.backup-choose').on('click', () => $file.trigger('click'))
        $file.on('change', async () => {
            const [file] = $file[0].files
            if (!file) {return}
            backup = undefined
            try {
                backup = parseBackup(await file.text())
                show('backupReady', {date: new Date(backup.createdAt * 1000).toLocaleString(I18n.getLang()), version: backup.version})
            } catch (e) {
                show(e.message === 'backupOtherGame' ? e.message : 'backupInvalid')
            }
            $file.val('') // so that the same file can be chosen again
        })
        $restore.on('click', () => {
            try {
                restoreBackup(backup, now())
                location.reload()
            } catch (e) {
                reportError('backup', e)
                show('backupFailed')
            }
        })
    }

    injectCSSVars () {
        Sheet.registerVar('config-button-icon', `url(${this.gameIcon})`)
        Sheet.registerVar('config-panel-background', this.colors.panelBackground)
        Sheet.registerVar('config-border-image-source', this.colors.panelBorderGradient)
        Sheet.registerVar('config-setting-border', this.colors.homeBorder)
    }
}

export default Config
