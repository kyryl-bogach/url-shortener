import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PUBLIC, setup } from './helpers.ts'

const TARGET = 'https://example.com/files/cv.pdf?lang=en&x=%20#top'

test('a short link redirects to the exact target', async () => {
  const { store, request } = setup()
  store.create('CV', TARGET)
  for (const path of ['/CV', '/CV/', '/CV?utm_source=x', '/%43V']) {
    const response = await request(PUBLIC + path)
    assert.equal(response.status, 302, path)
    assert.equal(response.headers.get('Location'), TARGET, path)
  }
})

test('names are case-sensitive', async () => {
  const { store, request } = setup()
  store.create('CV', 'https://example.com/upper')
  store.create('cv', 'https://example.com/lower')
  assert.equal((await request(`${PUBLIC}/CV`)).headers.get('Location'), 'https://example.com/upper')
  assert.equal((await request(`${PUBLIC}/cv`)).headers.get('Location'), 'https://example.com/lower')
  assert.equal((await request(`${PUBLIC}/Cv`)).status, 404)
})

test('crawlers and link previews follow the redirect like everyone else', async () => {
  const { store, request } = setup()
  store.create('docs', TARGET)
  const crawlers = [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'facebookexternalhit/1.1', 'WhatsApp/2.23', 'LinkedInBot/1.0', 'Twitterbot/1.0', 'Slackbot-LinkExpanding 1.0', 'TelegramBot',
  ]
  for (const agent of crawlers) {
    for (const method of ['GET', 'HEAD']) {
      const response = await request(`${PUBLIC}/docs`, { method, headers: { 'User-Agent': agent } })
      assert.equal(response.status, 302, agent)
      assert.equal(response.headers.get('Location'), TARGET)
      assert.equal(response.headers.get('X-Robots-Tag'), null)
      assert.equal(await response.text(), '')
    }
  }
  assert.match(await (await request(`${PUBLIC}/robots.txt`)).text(), /Allow: \//)
})

test('an unknown link gets the branded 404 page', async () => {
  const { request } = setup()
  for (const path of ['/nope', '/a/b', '/%zz', '//CV', '/.env', '/<script>']) {
    const response = await request(PUBLIC + path)
    assert.equal(response.status, 404, path)
    assert.match(await response.text(), /Link not found/)
  }
})

test('clicks count people, not crawlers, HEAD requests or prefetches', async () => {
  const { store, request } = setup()
  store.create('docs', TARGET)
  await request(`${PUBLIC}/docs`)
  await request(`${PUBLIC}/docs`)
  await request(`${PUBLIC}/docs`, { method: 'HEAD' })
  await request(`${PUBLIC}/docs`, { headers: { 'User-Agent': 'WhatsApp/2.23' } })
  await request(`${PUBLIC}/docs`, { headers: { 'Sec-Purpose': 'prefetch' } })
  assert.equal(store.list()[0]?.clicks, 2)
  assert.equal(store.list(Date.now() + 31 * 86_400_000)[0]?.clicks, 0)
})

test('a redirect works when the click cannot be saved', async (t) => {
  t.mock.method(console, 'error', () => {})
  const { store, request } = setup()
  store.create('docs', TARGET)
  store.countClick = () => { throw new Error('disk full') }
  assert.equal((await request(`${PUBLIC}/docs`)).status, 302)
})

test('the public host has no admin routes', async () => {
  const { request } = setup()
  assert.equal((await request(`${PUBLIC}/login`)).status, 404)
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await request(`${PUBLIC}/links`, { method })).status, 404)
    assert.equal((await request(PUBLIC, { method })).status, 404)
  }
  assert.equal((await request(PUBLIC)).status, 200)
  assert.equal((await request(`${PUBLIC}/healthz`)).status, 200)
  assert.equal((await request(`${PUBLIC}/assets/logo.svg`)).status, 200)
  assert.equal((await request(`${PUBLIC}/assets/..%2fpackage.json`)).status, 404)
})
