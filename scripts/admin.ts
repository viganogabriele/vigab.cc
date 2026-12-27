/**
 * Command line of the server, for an admin who lost the password.
 *
 *   node scripts/admin.ts reset-password [username]
 *   docker compose exec app node scripts/admin.ts reset-password
 *
 * Node runs this file as it is, also in the Docker image, where nothing else
 * of the source is: import only `pg` and files that need nothing else.
 */
import { randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { pathToFileURL } from "node:url"
import pg from "pg"
import { hashAccountPassword } from "../src/lib/password.ts"
import { readSecret } from "../src/lib/secret-files.ts"

const newKey = () => randomBytes(18).toString("base64url")

/** Gives the account a new random password and ends its sessions. */
export async function resetPassword(
  db: Pick<pg.Pool, "query">,
  username?: string
): Promise<{ username: string; password: string }> {
  const normalized = username?.trim().slice(0, 60) || null
  const password = newKey()
  const { rows } = await db.query<{ username: string }>(
    `INSERT INTO local_admin (id, username, password_hash, session_key)
     VALUES (1, COALESCE($1, 'admin'), $2, $3)
     ON CONFLICT (id) DO UPDATE SET
       username = COALESCE($1, local_admin.username, 'admin'),
       password_hash = EXCLUDED.password_hash,
       session_key = EXCLUDED.session_key,
       setup_nonce = NULL, updated_at = now()
     RETURNING username`,
    [normalized, await hashAccountPassword(password), newKey()]
  )
  // Whoever is locked out by too many attempts can sign in at once.
  await db.query("DELETE FROM local_login_attempts")
  return { username: rows[0].username, password }
}

async function main([command, username]: string[]) {
  if (command !== "reset-password") {
    console.error("Usage: node scripts/admin.ts reset-password [username]")
    process.exitCode = 1
    return
  }
  // The variables that are set already win over the files.
  for (const file of [".env.local", ".env"])
    if (existsSync(file)) process.loadEnvFile(file)
  const { env } = process
  const connectionString = readSecret("DB_URL") || readSecret("DATABASE_URL")
  const db = new pg.Pool(
    connectionString
      ? { connectionString }
      : {
          host: env.DB_HOST,
          port: Number(env.DB_PORT || 5432),
          user: env.DB_USER,
          password: readSecret("DB_PASS"),
          database: env.DB_NAME,
        }
  )
  try {
    const account = await resetPassword(
      db,
      username?.trim().slice(0, 60) || undefined
    )
    console.log(
      `Username: ${account.username}\nPassword: ${account.password}\n\nSign in with it, then choose your own in the settings of the dashboard.`
    )
  } finally {
    await db.end()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main(process.argv.slice(2)).catch((error) => {
    console.error("It did not work:", error.message)
    process.exitCode = 1
  })
