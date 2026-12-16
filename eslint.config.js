const js = require('@eslint/js')
const globals = require('globals')

module.exports = [
    // TypeScript files are covered by `npm run typecheck` (strict)
    {ignores: ['dist/', 'build/*.template.js', '**/*.ts']},
    js.configs.recommended,
    {
        files: ['src/**/*.js'],
        languageOptions: {
            sourceType: 'module',
            globals: {
                ...globals.browser,
                ...globals.jquery,
                ...globals.greasemonkey,
                // declared by the game's pages, possibly as let/const and so not on window
                GIRL_MAX_LEVEL: 'readonly',
                labyrinth_data: 'readonly',
                cycle_end_in_seconds: 'readonly',
                love_raids: 'readonly',
                girl_rewards: 'readonly',
                opponent_fighter: 'readonly'
            }
        }
    },
    {
        files: ['build/**/*.js', 'test/**/*.js', 'eslint.config.js'],
        languageOptions: {sourceType: 'commonjs', globals: globals.node}
    },
    {
        rules: {
            // the game mixes numeric strings and numbers, legacy modules rely on loose equality
            eqeqeq: 'off',
            'no-useless-assignment': 'off',
            'no-var': 'error'
        }
    }
]
