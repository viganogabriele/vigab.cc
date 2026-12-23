import type { Pool } from "pg"
import { verifyPassword } from "./password"

/** Password attempts allowed in each 15-minute window. */
export const PASSWORD_ATTEMPTS = { perVisitor: 5, perLink: 100 }

const TARGETS = {
  link: { attempts: "url_password_attempts", key: "url_id", rows: "urls" },
  page: {
    attempts: "bio_password_attempts",
    key: "page_id",
    rows: "bio_pages",
  },
} as const

/**
 * Check the password of a link or of a bio page. Each attempt is counted
 * before the comparison, so requests sent together cannot get around the limit.
 */
export async function checkPassword(
  pool: Pool,
  target: keyof typeof TARGETS,
  id: number,
  password: string,
  visitor: string
): Promise<"ok" | "wrong" | "limited"> {
  const { attempts, key, rows: table } = TARGETS[target]
  const attempt = async (who: string) => {
    const { rows } = await pool.query(
      `INSERT INTO ${attempts} (${key}, visitor, window_start)
       VALUES ($1, $2, date_bin('15 minutes', now(), 'epoch'))
       ON CONFLICT (${key}, visitor, window_start)
       DO UPDATE SET attempts = ${attempts}.attempts + 1
       RETURNING attempts`,
      [id, who]
    )
    return rows[0].attempts as number
  }
  // A blocked visitor must not use up the attempts of everybody else.
  if ((await attempt(visitor)) > PASSWORD_ATTEMPTS.perVisitor) return "limited"
  if ((await attempt("all")) > PASSWORD_ATTEMPTS.perLink) return "limited"

  const { rows } = await pool.query(
    `SELECT password_hash FROM ${table} WHERE id = $1`,
    [id]
  )
  if (!rows[0]) return "wrong"
  const hash: string | null = rows[0].password_hash
  if (hash !== null && !(await verifyPassword(password, hash))) {
    await pool.query(
      `DELETE FROM ${attempts} WHERE window_start < now() - interval '1 day'`
    )
    return "wrong"
  }
  // Only failures count towards the limits.
  await pool.query(
    `UPDATE ${attempts} SET attempts = attempts - 1
     WHERE ${key} = $1 AND visitor IN ($2, 'all')
       AND window_start = date_bin('15 minutes', now(), 'epoch')`,
    [id, visitor]
  )
  return "ok"
}
