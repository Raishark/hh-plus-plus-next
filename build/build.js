const fs = require('fs')
const path = require('path')
const esbuild = require('esbuild')
const sass = require('sass')
const pkgJson = require('../package.json')

const root = path.resolve(__dirname, '..')

const RELEASE = 'dist/hh-plus-plus-next.user.js'
const META = 'dist/hh-plus-plus-next.meta.js'
// Tampermonkey checks the small .meta.js for a higher @version and then downloads the whole script.
// Only the release has them: the dev build is loaded by other means and mustn't be replaced by the release
const raw = `${pkgJson.homepage.replace('https://github.com/', 'https://raw.githubusercontent.com/')}/main/`
const updates = `// @updateURL       ${raw}${META}
// @downloadURL     ${raw}${RELEASE}
`

const buildMeta = (dev) => fs.readFileSync(path.resolve(__dirname, './hh-plus-plus.meta.template.js'), 'utf8')
    .replace('{{version}}', pkgJson.version)
    .replace('{{description}}', pkgJson.description)
    .replace('{{author}}', pkgJson.author)
    .replace('{{bugs}}', pkgJson.bugs)
    .replace('{{updates}}', dev ? '' : updates)
    .replaceAll('{{homepage}}', pkgJson.homepage)

// *.lazy.scss modules export {use, unuse}; the CSS is only inserted while a module is active
const lazyStyles = {
    name: 'lazy-styles',
    setup (build) {
        build.onLoad({filter: /\.lazy\.scss$/}, ({path: file}) => {
            const {css, loadedUrls} = sass.compile(file, {style: 'compressed'})
            return {
                // relative, so that the path of the project isn't in the source map
                contents: `import lazyStyle from ${JSON.stringify(`./${path.relative(path.dirname(file), path.resolve(root, 'src/common/lazyStyle.ts')).replaceAll('\\', '/')}`)}
export default lazyStyle(${JSON.stringify(css)})`,
                resolveDir: path.dirname(file),
                loader: 'js',
                watchFiles: loadedUrls.map(url => require('url').fileURLToPath(url))
            }
        })
    }
}

// always base64: the URIs are interpolated in HTML attributes and CSS url("...")
const svgUri = {
    name: 'svg-uri',
    setup (build) {
        build.onLoad({filter: /\.svg$/}, ({path: file}) => ({
            contents: `data:image/svg+xml;base64,${fs.readFileSync(file).toString('base64')}`,
            loader: 'text'
        }))
    }
}

const getOptions = (dev) => ({
    absWorkingDir: root,
    entryPoints: ['src/index.js'],
    outfile: dev ? 'dist/hh-plus-plus-next.dev.user.js' : RELEASE,
    bundle: true,
    format: 'iife',
    target: 'es2022',
    charset: 'utf8',
    legalComments: 'none',
    minify: !dev,
    sourcemap: dev ? 'inline' : false,
    banner: {js: buildMeta(dev)},
    plugins: [lazyStyles, svgUri],
    logLevel: 'info'
})

const run = async () => {
    const options = getOptions(process.argv.includes('--dev'))
    if (process.argv.includes('--watch')) {
        await (await esbuild.context(options)).watch()
    } else {
        await esbuild.build(options)
        if (options.outfile === RELEASE) {
            const meta = options.banner.js
            fs.writeFileSync(path.resolve(root, META), meta.slice(0, meta.indexOf('// ==/UserScript==') + 19))
        }
    }
}

run().catch(() => {
    process.exitCode = 1
})
