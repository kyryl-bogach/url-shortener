import { serve } from '@hono/node-server'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'
import { startMonitor } from './monitor.ts'
import { openStore } from './store.ts'

const config = readConfig(process.env)
const path = process.env.DATABASE_PATH ?? 'data/links.db'
mkdirSync(dirname(path), { recursive: true })
const store = openStore(path)
startMonitor(store)

const server = serve({ fetch: createApp(config, store).fetch, port: Number(process.env.PORT ?? 3000) }, () =>
  console.log(`Links: ${config.publicUrl.origin}\nAdmin: ${config.adminUrl.origin}`),
)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => {
      store.close()
      process.exit(0)
    })
    if ('closeIdleConnections' in server) server.closeIdleConnections()
  })
}
