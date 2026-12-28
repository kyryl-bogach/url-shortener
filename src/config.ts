export type Config = {
  publicUrl: URL
  adminUrl: URL
  passwordHash: string
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]
  if (!value) throw new Error(`${name} is not set. See .env.example.`)
  return value
}

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const publicUrl = new URL(required(env, 'PUBLIC_URL'))
  const adminUrl = new URL(required(env, 'ADMIN_URL'))
  if (publicUrl.host === adminUrl.host) throw new Error('PUBLIC_URL and ADMIN_URL need different hosts.')

  const passwordHash = required(env, 'ADMIN_PASSWORD_HASH')
  if (!passwordHash.startsWith('scrypt:')) throw new Error('ADMIN_PASSWORD_HASH is invalid. Run "npm run hash-password".')
  return { publicUrl, adminUrl, passwordHash }
}
