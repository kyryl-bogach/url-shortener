import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const TYPES = {
  'admin.js': 'text/javascript; charset=utf-8',
  'favicon.png': 'image/png',
  'inter-latin.woff2': 'font/woff2',
  'logo.svg': 'image/svg+xml',
  'style.css': 'text/css; charset=utf-8',
}

export type AssetName = keyof typeof TYPES

/** A fixed list in memory. No request path ever reaches the file system. */
const assets = new Map(
  Object.entries(TYPES).map(([name, type]) => {
    const body = new Uint8Array(readFileSync(new URL(`../public/${name}`, import.meta.url)))
    const version = createHash('sha256').update(body).digest('hex').slice(0, 10)
    return [name, { body, type, version }]
  }),
)

/** The version in the URL lets browsers cache a file forever. */
export const assetUrl = (name: AssetName) => `/assets/${name}?v=${assets.get(name)!.version}`

export function assetResponse(name: string): Response | undefined {
  const asset = assets.get(name)
  return asset && new Response(asset.body, {
    headers: {
      'Content-Type': asset.type,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
