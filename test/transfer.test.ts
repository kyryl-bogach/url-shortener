import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openStore } from '../src/store.ts'
import { exportLinks, importLinks } from '../src/transfer.ts'
import { PUBLIC, setup } from './helpers.ts'

const HOST = new URL(PUBLIC).host

const row = (key: string, value: string) => JSON.stringify({
  _id: { $oid: '608044a40091488d433a9ed7' }, key, value,
  createdAt: { $date: '2021-04-21T15:28:36.562Z' }, updatedAt: { $date: '2021-04-22T10:00:00Z' }, __v: 0,
})

const MONGO = [row('CV', 'https://example.com/cv.pdf'), row('cv', 'https://example.com/cv.pdf'), row('chat', 'https://example.com/send?phone=000')].join('\n')

test('links from MongoDB redirect to the same targets', async () => {
  const { store, request } = setup()
  assert.equal(importLinks(store, `${MONGO}\n`, HOST), 3)
  for (const line of MONGO.split('\n')) {
    const { key, value } = JSON.parse(line)
    assert.equal((await request(`${PUBLIC}/${key}`)).headers.get('Location'), value)
  }
  assert.equal(store.list()[0]?.createdAt, '2021-04-21T15:28:36.562Z')
})

test('a repeated import changes nothing', () => {
  const store = openStore(':memory:')
  importLinks(store, MONGO, HOST)
  assert.equal(importLinks(store, MONGO, HOST), 0)
  assert.equal(store.list().length, 3)
})

test('an export restores the same links', () => {
  const [first, second] = [openStore(':memory:'), openStore(':memory:')]
  importLinks(first, MONGO, HOST)
  importLinks(second, exportLinks(first), HOST)
  assert.deepEqual(second.list(), first.list())
})

test('one bad row stops the whole import', () => {
  for (const bad of [row('a b', 'https://example.com/'), row('x', 'javascript:alert(1)'), row('x', 'https://example.com'), row('CV', 'https://example.com/other')]) {
    const store = openStore(':memory:')
    assert.throws(() => importLinks(store, `${MONGO}\n${bad}`, HOST))
    assert.equal(store.list().length, 0)
  }
})
