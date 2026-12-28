import { createApp } from '../src/app.ts'
import { hashPassword } from '../src/auth.ts'
import { openStore, type Store } from '../src/store.ts'

export const PASSWORD = 'correct horse battery staple'
export const PUBLIC = 'https://go.example'
export const ADMIN = 'https://admin.go.example'
const passwordHash = await hashPassword(PASSWORD)

// No test may reach the internet. The background link check gets this answer.
globalThis.fetch = async () => new Response(null, { status: 200 })

type Options = { method?: string; headers?: Record<string, string>; form?: Record<string, string>; cookie?: string }

export function setup(store: Store = openStore(':memory:'), hash = passwordHash) {
  const app = createApp({ publicUrl: new URL(PUBLIC), adminUrl: new URL(ADMIN), passwordHash: hash }, store)

  const request = async (url: string, { method, headers = {}, form, cookie }: Options = {}) =>
    app.fetch(new Request(url, {
      method: method ?? (form ? 'POST' : 'GET'),
      headers: { Host: new URL(url).host, 'User-Agent': 'Mozilla/5.0', ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: form && new URLSearchParams(form),
    }))

  /** Send a form as the browser does from the admin page. */
  const post = (path: string, form: Record<string, string> = {}, options: Options = {}) =>
    request(ADMIN + path, { form, ...options, headers: { Origin: ADMIN, 'X-Real-IP': '192.0.2.1', ...options.headers } })

  const login = async () => {
    const response = await post('/login', { password: PASSWORD })
    return response.headers.get('Set-Cookie')!.split(';')[0]!
  }
  return { store, request, post, login }
}
