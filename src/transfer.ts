import { text } from 'node:stream/consumers'
import { fileURLToPath } from 'node:url'
import { openStore, type Store } from './store.ts'
import { checkKey, checkTarget } from './validate.ts'

/*
 * Export and import links as JSON lines, in the format of mongoexport and mongoimport:
 * {"key":"docs","value":"https://example.com/","createdAt":{"$date":"2021-04-21T15:28:36.562Z"}, ...}
 */
type Row = { key: string; value: string; createdAt: { $date: string }; updatedAt: { $date: string } }

export function exportLinks(store: Store): string {
  return store
    .list()
    .map(({ key, target, createdAt, updatedAt }) => {
      const row: Row = { key, value: target, createdAt: { $date: createdAt }, updatedAt: { $date: updatedAt } }
      return `${JSON.stringify(row)}\n`
    })
    .join('')
}

/** Import all links or none. A repeated import is safe. */
export function importLinks(store: Store, lines: string, publicHost: string): number {
  const rows = lines.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line) as Row)
  return store.transaction(() => {
    let added = 0
    for (const row of rows) {
      const key = checkKey(row.key)
      const target = checkTarget(row.value, publicHost)
      if (!key.ok || key.value !== row.key) throw new Error(`Invalid key: ${JSON.stringify(row.key)}`)
      // Never change a target silently.
      if (!target.ok || target.value !== row.value) throw new Error(`Invalid target for ${row.key}: ${JSON.stringify(row.value)}`)

      if (store.create(row.key, row.value, new Date(row.createdAt.$date).toISOString(), new Date(row.updatedAt.$date).toISOString())) added++
      else if (store.target(row.key) !== row.value) throw new Error(`${row.key} exists with a different target`)
    }
    return added
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const store = openStore(process.env.DATABASE_PATH ?? 'data/links.db')
  const command = process.argv[2]
  if (command === 'export') process.stdout.write(exportLinks(store))
  else if (command === 'import') {
    const added = importLinks(store, await text(process.stdin), new URL(process.env.PUBLIC_URL ?? 'http://localhost:3000').host)
    console.log(`${added} links added, ${store.list().length} in total`)
  } else {
    console.error('Usage: node src/transfer.ts export > links.jsonl | import < links.jsonl')
    process.exitCode = 1
  }
  store.close()
}
