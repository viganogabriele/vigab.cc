import { createHash, randomBytes } from "node:crypto"
import type { Pool } from "pg"
import { getPool } from "./db"
import { ApiTokenRecord } from "./schemas"
import type { ApiScope, CreateTokenInput } from "./validations"

const PREFIX = "lnk_"
/** Every prefix ever given out: those tokens keep working. */
const PREFIXES = [PREFIX, "vgb_"]

// The token is 256 random bits, so a fast hash cannot be reversed by guessing.
const hash = (token: string) => createHash("sha256").update(token).digest("hex")

const COLUMNS = "id, name, hint, scopes, created_at, expires_at, last_used_at"

/** API tokens. Only their hash is stored: the value is shown once. */
export class TokenService {
  private pool: Pool
  constructor(opts?: { pool?: Pool }) {
    this.pool = opts?.pool ?? getPool()
  }

  async create({ name, scopes, expires_in_days }: CreateTokenInput) {
    const token = PREFIX + randomBytes(32).toString("base64url")
    // Editing something without being able to see it makes no sense.
    const granted = new Set<ApiScope>(scopes)
    if (granted.has("urls:write")) granted.add("urls:read")
    if (granted.has("bio:write")) granted.add("bio:read")
    const { rows } = await this.pool.query(
      `INSERT INTO api_tokens (name, token_hash, hint, scopes, expires_at)
       VALUES ($1, $2, $3, $4, now() + $5::int * interval '1 day') RETURNING ${COLUMNS}`,
      [
        name,
        hash(token),
        token.slice(-4),
        [...granted].sort(),
        expires_in_days ?? null,
      ]
    )
    return { token, record: ApiTokenRecord.parse(rows[0]) }
  }

  async list() {
    const { rows } = await this.pool.query(
      `SELECT ${COLUMNS} FROM api_tokens ORDER BY created_at DESC, id DESC`
    )
    return rows.map((row) => ApiTokenRecord.parse(row))
  }

  async revoke(id: number): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      "DELETE FROM api_tokens WHERE id = $1",
      [id]
    )
    return (rowCount ?? 0) > 0
  }

  /** Name and scopes of a valid token, or null. The last use is kept to the hour. */
  async authenticate(
    token: string
  ): Promise<{ name: string; scopes: ApiScope[] } | null> {
    if (!PREFIXES.some((prefix) => token.startsWith(prefix))) return null
    const { rows } = await this.pool.query(
      `WITH valid AS (
         SELECT id, name, scopes, last_used_at FROM api_tokens
         WHERE token_hash = $1 AND (expires_at IS NULL OR expires_at > now())
       ), used AS (
         UPDATE api_tokens SET last_used_at = now()
         WHERE id IN (SELECT id FROM valid WHERE last_used_at IS NULL
                      OR last_used_at < now() - interval '1 hour')
       )
       SELECT name, scopes FROM valid`,
      [hash(token)]
    )
    return rows[0] ?? null
  }
}

export const tokenService = new TokenService()
