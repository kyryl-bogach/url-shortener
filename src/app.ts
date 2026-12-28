import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { assetResponse } from './assets.ts'
import { createAuth, SESSION_SECONDS } from './auth.ts'
import type { Config } from './config.ts'
import { checkLink } from './monitor.ts'
import type { Store } from './store.ts'
import { checkKey, checkTarget } from './validate.ts'
import { adminPage, errorPage, homePage, loginPage, notFoundPage, type AdminState } from './views.ts'

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ')

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|curl|wget|python|monitor|scan/i

type Status = 200 | 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500

function page(c: Context, body: ReturnType<typeof homePage>, status: Status = 200) {
  c.header('Content-Security-Policy', CSP)
  // Not "no-referrer": browsers then send "Origin: null" with a form, and the origin check fails.
  c.header('Referrer-Policy', 'same-origin')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('X-Frame-Options', 'DENY')
  return c.html(body, status)
}

const onError = (error: Error, c: Context) => {
  console.error(error)
  return page(c, errorPage('Something broke', 'Please try again in a moment.'), 500)
}

/**
 * Redirects are plain 302 responses for every client. Crawlers and link previews
 * follow them to the target, so they must not get a page, a block or a "noindex".
 */
function publicApp(store: Store) {
  const app = new Hono({ strict: false })
  app.onError(onError)
  app.notFound((c) => page(c, notFoundPage(), 404))

  app.get('/', (c) => page(c, homePage()))
  app.get('/robots.txt', (c) => c.text('User-agent: *\nAllow: /\n'))
  app.get('/favicon.ico', () => assetResponse('favicon.png')!)
  app.get('/assets/:name', (c) => assetResponse(c.req.param('name')) ?? c.notFound())
  app.get('/healthz', (c) => {
    store.target('')
    return c.text('ok')
  })

  app.get('/:key', (c) => {
    const key = c.req.param('key')
    const target = store.target(key)
    if (!target) return c.notFound()

    const isPerson = c.req.raw.method === 'GET' && !c.req.header('Sec-Purpose') && !BOT.test(c.req.header('User-Agent') ?? 'bot')
    if (isPerson) {
      try {
        store.countClick(key)
      } catch (error) {
        // A redirect matters more than its count.
        console.error('Click not counted:', error)
      }
    }
    return c.redirect(target, 302)
  })
  return app
}

function adminApp(config: Config, store: Store) {
  const app = new Hono({ strict: false })
  const auth = createAuth(store, config.passwordHash)
  const secure = config.adminUrl.protocol === 'https:'
  const cookie = secure ? '__Host-session' : 'session'
  const cookieOptions = { path: '/', httpOnly: true, secure, sameSite: 'Lax' } as const

  const field = async (c: Context, name: string) => {
    const value = (await c.req.parseBody())[name]
    return typeof value === 'string' ? value : ''
  }
  const render = (c: Context, state: Partial<AdminState> = {}, status: Status = 200) =>
    page(c, adminPage({ links: store.list(), publicUrl: config.publicUrl, ...state }), status)
  const check = (key: string, target: string) =>
    void checkLink(store, key, target).catch((error) => console.error('Link check failed:', error))

  app.onError(onError)
  app.notFound((c) => page(c, errorPage('Page not found', 'This page does not exist.'), 404))

  app.get('/assets/:name', (c) => assetResponse(c.req.param('name')) ?? c.notFound())
  app.get('/robots.txt', (c) => c.text('User-agent: *\nDisallow: /\n'))

  app.use(async (c, next) => {
    c.header('Cache-Control', 'no-store')
    c.header('X-Robots-Tag', 'noindex')
    await next()
  })

  // Browsers send Origin with every POST. Another site cannot fake it.
  app.use(async (c, next) => {
    const isRead = c.req.method === 'GET' || c.req.method === 'HEAD'
    if (!isRead && c.req.header('Origin') !== config.adminUrl.origin) {
      return page(c, errorPage('Request refused', 'The request came from another site.'), 403)
    }
    await next()
  })
  app.use(bodyLimit({
    maxSize: 16 * 1024,
    onError: (c) => page(c, errorPage('Request too large', 'The form data is too long.'), 413),
  }))

  app.get('/login', (c) => (auth.isValid(getCookie(c, cookie)) ? c.redirect('/', 303) : page(c, loginPage())))
  app.post('/login', async (c) => {
    // nginx-proxy overwrites X-Real-IP. The client controls X-Forwarded-For.
    const result = await auth.login(await field(c, 'password'), c.req.header('X-Real-IP') ?? 'unknown')
    if (result === 'limited') return page(c, loginPage('Too many attempts. Try again in 15 minutes.'), 429)
    if (result === 'wrong') return page(c, loginPage('Wrong password.'), 401)
    setCookie(c, cookie, result.token, { ...cookieOptions, maxAge: SESSION_SECONDS })
    return c.redirect('/', 303)
  })

  // Every route below needs a session.
  app.use(async (c, next) => {
    if (!auth.isValid(getCookie(c, cookie))) return c.redirect('/login', 303)
    await next()
  })

  app.post('/logout', (c) => {
    auth.logout(getCookie(c, cookie)!)
    deleteCookie(c, cookie, cookieOptions)
    return c.redirect('/login', 303)
  })

  app.get('/', (c) => {
    const { q, edit, saved, deleted } = c.req.query()
    return render(c, { query: q, editing: edit, saved, deleted })
  })

  app.post('/links', async (c) => {
    const input = { key: await field(c, 'key'), target: await field(c, 'target') }
    const key = checkKey(input.key)
    if (!key.ok) return render(c, { rejected: { ...input, field: 'key', error: key.error } }, 422)
    const target = checkTarget(input.target, config.publicUrl.host)
    if (!target.ok) return render(c, { rejected: { ...input, field: 'target', error: target.error } }, 422)

    if (!store.create(key.value, target.value)) {
      return render(c, { rejected: { ...input, field: 'key', error: `“${key.value}” already exists.` } }, 409)
    }
    check(key.value, target.value)
    return c.redirect(`/?saved=${encodeURIComponent(key.value)}`, 303)
  })

  app.post('/links/:key', async (c) => {
    const key = c.req.param('key')
    const input = await field(c, 'target')
    const target = checkTarget(input, config.publicUrl.host)
    if (!target.ok) {
      return render(c, { editing: key, rejected: { key, target: input, field: 'target', error: target.error } }, 422)
    }
    if (!store.update(key, target.value)) return c.notFound()
    check(key, target.value)
    return c.redirect(`/?saved=${encodeURIComponent(key)}`, 303)
  })

  app.post('/links/:key/delete', (c) => {
    const key = c.req.param('key')
    return store.remove(key) ? c.redirect(`/?deleted=${encodeURIComponent(key)}`, 303) : c.notFound()
  })
  return app
}

/** The admin pages exist only on the admin host. Every other host serves short links. */
export function createApp(config: Config, store: Store) {
  const links = publicApp(store)
  const admin = adminApp(config, store)
  return {
    fetch(request: Request): Response | Promise<Response> {
      const host = request.headers.get('Host')?.toLowerCase()
      if (host === config.adminUrl.host) return admin.fetch(request)
      if (host === `www.${config.adminUrl.host}`) return Response.redirect(config.adminUrl.href, 301)
      return links.fetch(request)
    },
  }
}
