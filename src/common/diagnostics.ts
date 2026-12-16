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
