import { text } from 'node:stream/consumers'
import { hashPassword } from './auth.ts'

// Read from stdin, so that the password does not stay in the shell history.
if (process.stdin.isTTY) console.error('Type the password, press Enter, then Ctrl+D.')
const password = (await text(process.stdin)).replace(/\r?\n$/, '')
if (password.length < 12) {
  console.error('Use at least 12 characters.')
  process.exit(1)
}
console.log(`ADMIN_PASSWORD_HASH=${await hashPassword(password)}`)
