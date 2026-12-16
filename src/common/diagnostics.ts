const MAX_ERRORS = 20
const errors: string[] = []

// on Nutaku the query string of the links has the session
const clean = (text: string) => text.replace(/\?[^\s"')]*/g, '?…')

/** Logs an error that was contained, and keeps it for the diagnostic of the dashboard */
export const reportError = (context: string, error: unknown) => {
    console.error(`HH++: error in ${context}`, error)
    if (errors.length < MAX_ERRORS) {
        errors.push(clean(`${context}: ${error}`))
    }
}

/** Names and types of the fields, without their values. Only the first item of lists and of objects indexed by number */
export const describeShape = (value: unknown, depth = 5): unknown => {
    if (value === null || typeof value !== 'object') {
        return typeof value === 'string' && value !== '' && !Number.isNaN(Number(value)) ? 'numeric string' : value === null ? 'null' : typeof value
    }
    if (!depth) {return '…'}
    if (Array.isArray(value)) {return value.length ? [describeShape(value[0], depth - 1), value.length] : []}

    const entries = Object.entries(value)
    const indexed = entries.length > 0 && entries.every(([key]) => /^\d+$/.test(key))
    return Object.fromEntries((indexed ? entries.slice(0, 1) : entries).map(([key, child]) => [indexed ? 'N' : key, describeShape(child, depth - 1)]))
}

/** What's needed to find problems, without names, IDs, stored values nor the session */
export const buildDiagnostic = (details: Record<string, unknown>) => JSON.stringify({
    version: typeof GM_info === 'undefined' ? '?' : GM_info.script.version,
    host: location.host,
    page: location.pathname.replace(/\d+/g, 'N'),
    viewport: [innerWidth, innerHeight],
    language: document.documentElement.lang,
    ...details,
    storedBytes: Object.fromEntries(Object.keys(localStorage)
        .filter(key => key.startsWith('HHPlusPlus'))
        .map(key => [key.replace('HHPlusPlus', ''), localStorage.getItem(key)!.length])),
    errors
}, null, 1)
