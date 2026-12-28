export type Checked = { ok: true; value: string } | { ok: false; error: string }

const KEY = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,63}$/
const RESERVED = new Set(['assets', 'favicon.ico', 'healthz', 'robots.txt'])
const MAX_TARGET = 2048

export function checkKey(input: string): Checked {
  const key = input.trim()
  if (!key) return { ok: false, error: 'Enter a name for the link.' }
  if (!KEY.test(key)) return { ok: false, error: 'Use up to 64 letters, numbers, dots or dashes. Start with a letter or number.' }
  if (RESERVED.has(key.toLowerCase())) return { ok: false, error: `“${key}” is reserved.` }
  return { ok: true, value: key }
}

/** Accept http and https only. A target without a scheme gets https. */
export function checkTarget(input: string, publicHost: string): Checked {
  const text = input.trim()
  if (!text) return { ok: false, error: 'Enter a target URL.' }
  if (text.length > MAX_TARGET) return { ok: false, error: `The URL is longer than ${MAX_TARGET} characters.` }

  const hasScheme = /^https?:\/\//i.test(text)
  if (!hasScheme && /^[^/?#]*:/.test(text)) return { ok: false, error: 'The URL must start with http:// or https://.' }

  const url = URL.parse(hasScheme ? text : `https://${text}`)
  if (!url || !/^https?:$/.test(url.protocol)) return { ok: false, error: 'This is not a valid URL.' }
  if (!hasScheme && !url.hostname.includes('.')) return { ok: false, error: 'This is not a valid URL.' }
  if (url.host === publicHost) return { ok: false, error: 'A short link cannot point to another short link.' }
  if (url.href.length > MAX_TARGET) return { ok: false, error: `The URL is longer than ${MAX_TARGET} characters.` }
  return { ok: true, value: url.href }
}
