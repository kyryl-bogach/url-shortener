import type { Store } from './store.ts'

const HOUR = 60 * 60 * 1000

async function status(url: string, method: 'HEAD' | 'GET'): Promise<number> {
  const response = await fetch(url, {
    method,
    signal: AbortSignal.timeout(10_000),
    headers: { 'User-Agent': 'url-shortener link check' },
  })
  await response.body?.cancel()
  return response.status
}

/**
 * Return the reason why a target looks dead, or null.
 * Many sites refuse automated requests with 401, 403 or 429, so those count as alive.
 */
export async function findProblem(url: string): Promise<string | null> {
  try {
    let code = await status(url, 'HEAD')
    if (code >= 400) code = await status(url, 'GET')
    return code === 404 || code === 410 || code >= 500 ? `Target returns ${code}` : null
  } catch {
    return 'Target does not respond'
  }
}

export async function checkLink(store: Store, key: string, target: string): Promise<void> {
  store.setProblem(key, target, await findProblem(target))
}

/** Check every target now and then once an hour. */
export function startMonitor(store: Store): NodeJS.Timeout {
  const run = async () => {
    for (const { key, target } of store.list()) await checkLink(store, key, target)
  }
  const safeRun = () => run().catch((error) => console.error('Link check failed:', error))
  void safeRun()
  return setInterval(safeRun, HOUR).unref()
}
