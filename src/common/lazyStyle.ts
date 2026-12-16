export interface LazyStyle {
    use(): void
    unuse(): void
}

const lazyStyle = (css: string): LazyStyle => {
    let refs = 0
    let element: HTMLStyleElement | undefined

    return {
        use () {
            if (refs++ > 0) {return}
            element = document.createElement('style')
            element.className = 'script-styles'
            element.textContent = css
            document.head.append(element)
        },
        unuse () {
            if (refs === 0 || --refs > 0) {return}
            element?.remove()
            element = undefined
        }
    }
}

export default lazyStyle
