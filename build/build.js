const fs = require('fs')
const path = require('path')
const esbuild = require('esbuild')
const sass = require('sass')
const pkgJson = require('../package.json')

const root = path.resolve(__dirname, '..')

const buildMeta = () => fs.readFileSync(path.resolve(__dirname, './hh-plus-plus.meta.template.js'), 'utf8')
    .replace('{{version}}', pkgJson.version)
    .replace('{{description}}', pkgJson.description)

// *.lazy.scss modules export {use, unuse}; the CSS is only inserted while a module is active
const lazyStyles = {
    name: 'lazy-styles',
    setup (build) {
        build.onLoad({filter: /\.lazy\.scss$/}, ({path: file}) => {
            const {css, loadedUrls} = sass.compile(file, {style: 'compressed'})
            return {
                contents: `import lazyStyle from ${JSON.stringify(path.resolve(root, 'src/common/lazyStyle.ts'))}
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
    outfile: `dist/hh-plus-plus-next${dev ? '.dev' : ''}.user.js`,
    bundle: true,
    format: 'iife',
    target: 'es2022',
    charset: 'utf8',
    legalComments: 'none',
    minify: !dev,
    sourcemap: dev ? 'inline' : false,
    banner: {js: buildMeta()},
    plugins: [lazyStyles, svgUri],
    logLevel: 'info'
})

const run = async () => {
    const options = getOptions(process.argv.includes('--dev'))
    if (process.argv.includes('--watch')) {
        await (await esbuild.context(options)).watch()
    } else {
        await esbuild.build(options)
    }
}

run().catch(() => {
    process.exitCode = 1
})
