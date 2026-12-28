import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { Store } from './store.ts'

export const SESSION_SECONDS = 7 * 24 * 60 * 60
const ATTEMPTS = 5
const WINDOW = 15 * 60 * 1000
const MAX_PARALLEL_HASHES = 3

// 32 MiB for each hash. This keeps a burst of logins from exhausting the container memory.
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 32, { N: 2 ** 15, r: 8, p: 3, maxmem: 2 ** 26 }, (error, key) => (error ? reject(error) : resolve(key))),
  )

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  // No "$" in the format, because Docker Compose expands it in .env files.
  return `scrypt:${salt.toString('base64url')}:${(await derive(password, salt)).toString('base64url')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, salt = '', hash = ''] = stored.split(':')
  const expected = Buffer.from(hash, 'base64url')
  const actual = await derive(password, Buffer.from(salt, 'base64url'))
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

/** One IPv6 customer usually owns a whole /64, so count it as one client. */
const clientOf = (ip: string) => (ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip)

export function createAuth(store: Store, passwordHash: string) {
  const attempts = new Map<string, { count: number; resetAt: number }>()
  let hashing = 0

  // The database holds only a keyed hash of the token. A new password ends every session.
  const sessionId = (token: string) => createHmac('sha256', passwordHash).update(token).digest('base64url')

  /** Count the attempt before the slow hash runs, so that parallel requests cannot pass the limit. */
  function takeAttempt(client: string): boolean {
    const now = Date.now()
    for (const [key, entry] of attempts) if (entry.resetAt <= now) attempts.delete(key)
    const entry = attempts.get(client) ?? { count: 0, resetAt: now + WINDOW }
    entry.count++
    attempts.set(client, entry)
    return entry.count <= ATTEMPTS
  }

  return {
    /** Return a session token, "wrong" or "limited". */
    async login(password: string, ip: string): Promise<{ token: string } | 'wrong' | 'limited'> {
      const client = clientOf(ip)
      if (!takeAttempt(client) || hashing >= MAX_PARALLEL_HASHES) return 'limited'
      hashing++
      try {
        if (!(await verifyPassword(password, passwordHash))) return 'wrong'
      } finally {
        hashing--
      }
      attempts.delete(client)
      const token = randomBytes(32).toString('base64url')
      store.addSession(sessionId(token), Date.now() + SESSION_SECONDS * 1000)
      return { token }
    },
    isValid: (token: string | undefined) => token !== undefined && store.hasSession(sessionId(token)),
    logout: (token: string) => store.dropSession(sessionId(token)),
  }
}
