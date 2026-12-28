import { DatabaseSync } from 'node:sqlite'

export type Link = {
  key: string
  target: string
  createdAt: string
  updatedAt: string
  /** Why the last check of the target failed, or null. */
  problem: string | null
  /** Clicks in the last 30 days. */
  clicks: number
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS links (
    key        TEXT PRIMARY KEY,
    target     TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    problem    TEXT
  ) STRICT;

  CREATE TABLE IF NOT EXISTS clicks (
    key   TEXT NOT NULL REFERENCES links (key) ON DELETE CASCADE,
    day   TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (key, day)
  ) STRICT, WITHOUT ROWID;

  CREATE TABLE IF NOT EXISTS sessions (
    id         TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  ) STRICT;
`

const DAY = 24 * 60 * 60 * 1000
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10)

export type Store = ReturnType<typeof openStore>

export function openStore(path: string) {
  const db = new DatabaseSync(path, { timeout: 5000 })
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  db.exec(SCHEMA)

  const target = db.prepare('SELECT target FROM links WHERE key = ?')
  const list = db.prepare(`
    SELECT key, target, created_at AS createdAt, updated_at AS updatedAt, problem,
           (SELECT coalesce(sum(count), 0) FROM clicks WHERE clicks.key = links.key AND day > ?) AS clicks
    FROM links ORDER BY created_at DESC, key`)
  const insert = db.prepare('INSERT INTO links (key, target, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING')
  const update = db.prepare('UPDATE links SET target = ?, updated_at = ?, problem = NULL WHERE key = ?')
  const remove = db.prepare('DELETE FROM links WHERE key = ?')
  // The target must still match, because an edit can happen while a check runs.
  const setProblem = db.prepare('UPDATE links SET problem = ? WHERE key = ? AND target = ?')
  const click = db.prepare('INSERT INTO clicks (key, day, count) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1')
  const addSession = db.prepare('INSERT INTO sessions (id, expires_at) VALUES (?, ?)')
  const findSession = db.prepare('SELECT 1 FROM sessions WHERE id = ? AND expires_at > ?')
  const dropSession = db.prepare('DELETE FROM sessions WHERE id = ? OR expires_at <= ?')

  return {
    target: (key: string) => target.get(key)?.target as string | undefined,
    list: (now = Date.now()) => list.all(dayOf(now - 30 * DAY)) as Link[],
    /** Return false if the key exists. */
    create: (key: string, url: string, createdAt = new Date().toISOString(), updatedAt = createdAt) =>
      insert.run(key, url, createdAt, updatedAt).changes === 1,
    /** Return false if the key does not exist. */
    update: (key: string, url: string) => update.run(url, new Date().toISOString(), key).changes === 1,
    remove: (key: string) => remove.run(key).changes === 1,
    setProblem: (key: string, url: string, problem: string | null) => void setProblem.run(problem, key, url),
    countClick: (key: string, now = Date.now()) => void click.run(key, dayOf(now)),
    addSession: (id: string, expiresAt: number) => void addSession.run(id, expiresAt),
    hasSession: (id: string) => findSession.get(id, Date.now()) !== undefined,
    /** Remove one session and every expired one. */
    dropSession: (id: string) => void dropSession.run(id, Date.now()),
    transaction<T>(work: () => T): T {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = work()
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    close: () => db.close(),
  }
}
