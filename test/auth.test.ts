import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hashPassword } from '../src/auth.ts'
import { ADMIN, PASSWORD, setup } from './helpers.ts'

test('every admin route needs a session', async () => {
  const { store, request, post } = setup()
  store.create('CV', 'https://example.com/')
  const responses = [
    await request(ADMIN),
    await request(ADMIN, { cookie: '__Host-session=forged' }),
    await request(`${ADMIN}/CV`),
    await post('/links', { key: 'new', target: 'https://example.com/' }),
    await post('/links/CV', { target: 'https://evil.example/' }),
    await post('/links/CV/delete'),
    await post('/logout'),
  ]
  for (const response of responses) {
    assert.equal(response.status, 303)
    assert.equal(response.headers.get('Location'), '/login')
    assert.equal(await response.text(), '')
  }
  assert.deepEqual(store.list().map((link) => [link.key, link.target]), [['CV', 'https://example.com/']])
})

test('login starts a session with a safe cookie, and logout ends it', async () => {
  const { request, post } = setup()
  const response = await post('/login', { password: PASSWORD })
  const header = response.headers.get('Set-Cookie')!
  for (const part of ['__Host-session=', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(header.includes(part), part)

  const cookie = header.split(';')[0]!
  assert.equal((await request(ADMIN, { cookie })).status, 200)
  await post('/logout', {}, { cookie })
  assert.equal((await request(ADMIN, { cookie })).status, 303)
})

test('a new password ends every session', async () => {
  const first = setup()
  const cookie = await first.login()
  const second = setup(first.store, await hashPassword('another long password'))
  assert.equal((await second.request(ADMIN, { cookie })).status, 303)
})

test('an expired session is refused', async (t) => {
  const { request, login } = setup()
  const cookie = await login()
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 8 * 86_400_000 })
  assert.equal((await request(ADMIN, { cookie })).status, 303)
})

test('five wrong passwords block one client, also when they arrive in parallel', async () => {
  const { post } = setup()
  const attempt = (ip: string, password = 'wrong') => post('/login', { password }, { headers: { 'X-Real-IP': ip } })
  for (let i = 0; i < 5; i++) assert.equal((await attempt('192.0.2.9')).status, 401)
  assert.equal((await attempt('192.0.2.9', PASSWORD)).status, 429)
  assert.equal((await attempt('192.0.2.10', PASSWORD)).status, 303)

  const burst = await Promise.all(Array.from({ length: 12 }, () => attempt('2001:db8:1:2::1')))
  assert.ok(burst.filter((response) => response.status === 401).length <= 5)
  assert.equal((await attempt('2001:db8:1:2::ffff', PASSWORD)).status, 429, 'same /64')
})

test('the client cannot choose its own address', async () => {
  const { post } = setup()
  for (let i = 0; i < 5; i++) await post('/login', { password: 'wrong' }, { headers: { 'X-Forwarded-For': `192.0.2.${i}` } })
  assert.equal((await post('/login', { password: PASSWORD }, { headers: { 'X-Forwarded-For': '198.51.100.7' } })).status, 429)
})

test('a request from another site is refused', async () => {
  const { store, request, login } = setup()
  store.create('CV', 'https://example.com/')
  const cookie = await login()
  for (const origin of ['https://evil.example', 'null', 'https://go.example', `${ADMIN}.evil.example`, undefined]) {
    const headers = origin ? { Origin: origin } : undefined
    for (const path of ['/links', '/links/CV', '/links/CV/delete', '/login', '/logout']) {
      const response = await request(ADMIN + path, { form: { key: 'x', target: 'https://evil.example/' }, cookie, headers })
      assert.equal(response.status, 403, `${origin} ${path}`)
    }
  }
  assert.equal(store.list().length, 1)
})

test('pages carry security headers and stay out of caches and search', async () => {
  const { request, login } = setup()
  const { headers } = await request(ADMIN, { cookie: await login() })
  assert.match(headers.get('Content-Security-Policy')!, /default-src 'none'.*frame-ancestors 'none'/)
  assert.equal(headers.get('X-Frame-Options'), 'DENY')
  assert.equal(headers.get('X-Content-Type-Options'), 'nosniff')
  assert.equal(headers.get('Referrer-Policy'), 'same-origin', 'no-referrer breaks every form')
  assert.equal(headers.get('Cache-Control'), 'no-store')
  assert.equal(headers.get('X-Robots-Tag'), 'noindex')
})

test('a large body is refused', async () => {
  const { post } = setup()
  assert.equal((await post('/login', { password: 'x'.repeat(20_000) })).status, 413)
})

test('www on the admin host goes to the admin host', async () => {
  const { request } = setup()
  const response = await request('https://www.admin.go.example/')
  assert.equal(response.status, 301)
  assert.equal(response.headers.get('Location'), `${ADMIN}/`)
})
