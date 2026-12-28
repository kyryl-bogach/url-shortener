import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findProblem } from '../src/monitor.ts'
import { checkKey, checkTarget } from '../src/validate.ts'
import { ADMIN, PUBLIC, setup } from './helpers.ts'

test('create, edit and delete a link', async () => {
  const { request, post, login } = setup()
  const cookie = await login()

  assert.equal((await post('/links', { key: 'Talk', target: 'example.com/talk' }, { cookie })).headers.get('Location'), '/?saved=Talk')
  assert.equal((await request(`${PUBLIC}/Talk`)).headers.get('Location'), 'https://example.com/talk')

  assert.equal((await post('/links/Talk', { target: 'http://example.org/new' }, { cookie })).status, 303)
  assert.equal((await request(`${PUBLIC}/Talk`)).headers.get('Location'), 'http://example.org/new')

  assert.equal((await post('/links/Talk/delete', {}, { cookie })).status, 303)
  assert.equal((await request(`${PUBLIC}/Talk`)).status, 404)
  assert.equal((await post('/links/Talk/delete', {}, { cookie })).status, 404)
  assert.equal((await post('/links/Talk', { target: 'https://example.com/' }, { cookie })).status, 404)
})

test('two parallel creates make one link', async () => {
  const { store, post, login } = setup()
  const cookie = await login()
  const responses = await Promise.all(['a', 'b'].map((path) => post('/links', { key: 'x', target: `https://example.com/${path}` }, { cookie })))
  assert.deepEqual(responses.map((response) => response.status).sort(), [303, 409])
  assert.equal(store.list().length, 1)
})

test('a rejected form keeps the input and explains the error', async () => {
  const { post, login } = setup()
  const response = await post('/links', { key: 'x', target: 'javascript:alert(1)' }, { cookie: await login() })
  assert.equal(response.status, 422)
  const body = await response.text()
  assert.match(body, /must start with http/)
  assert.match(body, /value="javascript:alert\(1\)"/)
})

test('pages escape everything that a user typed', async () => {
  const { store, request, post, login } = setup()
  const cookie = await login()
  store.create('x', 'https://example.com/?q=%22%3E')
  const attack = '"><script>alert(1)</script>'
  const pages = [
    await post('/links', { key: attack, target: attack }, { cookie }),
    await request(`${ADMIN}/?q=${encodeURIComponent(attack)}&saved=${encodeURIComponent(attack)}`, { cookie }),
    await post('/links/x', { target: attack }, { cookie }),
  ]
  for (const page of pages) assert.doesNotMatch(await page.text(), /<script>alert/)
})

test('search and empty state', async () => {
  const { store, request, login } = setup()
  const cookie = await login()
  assert.match(await (await request(ADMIN, { cookie })).text(), /No links yet/)
  store.create('CV', 'https://example.com/')
  store.create('talk', 'https://example.org/')
  assert.match(await (await request(`${ADMIN}/?q=cv`, { cookie })).text(), /id="count">1</)
})

test('key rules', () => {
  for (const key of ['CV', 'cv', '2026', 'a.b-c_d~e', 'x'.repeat(64)]) assert.deepEqual(checkKey(key), { ok: true, value: key })
  for (const key of ['', ' ', 'a b', 'a/b', '.env', '-x', 'é', 'a?b', 'a#b', 'a%20b', 'x'.repeat(65), 'robots.txt', 'Assets', 'favicon.ico', 'healthz']) {
    assert.equal(checkKey(key).ok, false, key)
  }
})

test('target rules', () => {
  const check = (target: string) => checkTarget(target, 'go.example')
  assert.deepEqual(check(' https://example.com/a?b=c#d '), { ok: true, value: 'https://example.com/a?b=c#d' })
  assert.deepEqual(check('example.com/a'), { ok: true, value: 'https://example.com/a' })
  assert.deepEqual(check('https://example.com/ñ'), { ok: true, value: 'https://example.com/%C3%B1' })
  assert.deepEqual(check('https://example.com/a\r\nSet-Cookie: x=1'), { ok: true, value: 'https://example.com/aSet-Cookie:%20x=1' })
  const bad = [
    '', 'nonsense', 'javascript:alert(1)', 'JavaScript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ftp://example.com',
    'mailto:a@example.com', 'https://', '//', '/path', 'https://go.example/CV', 'go.example/CV', `https://example.com/${'x'.repeat(2048)}`,
  ]
  for (const target of bad) assert.equal(check(target).ok, false, target)
})

test('the link check reports dead targets only', async (t) => {
  const answer = (status: number) => t.mock.method(globalThis, 'fetch', async () => new Response(null, { status }))
  for (const status of [200, 401, 403, 429]) {
    answer(status)
    assert.equal(await findProblem('https://example.com/'), null, String(status))
  }
  for (const status of [404, 410, 500, 503]) {
    answer(status)
    assert.equal(await findProblem('https://example.com/'), `Target returns ${status}`)
  }
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed') })
  assert.equal(await findProblem('https://example.com/'), 'Target does not respond')
})

test('the link check retries with GET when a site refuses HEAD', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => new Response(null, { status: init.method === 'HEAD' ? 404 : 200 }))
  assert.equal(await findProblem('https://example.com/'), null)
})
