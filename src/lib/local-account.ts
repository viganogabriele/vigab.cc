import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import type { Pool } from "pg"
import { env } from "@/env"
import { getPool } from "./db"
import { hashAccountPassword, verifyAccountPassword } from "./password"
import { siteUrl } from "./site"

/** Failed attempts allowed in each 15-minute window, for each kind of check. */
export const SIGN_IN_ATTEMPTS = { perVisitor: 5, total: 100 }

export const MIN_ACCOUNT_PASSWORD = 12
export const MAX_ACCOUNT_PASSWORD = 128

export type AccountState =
  /** The admin can sign in. */
  | "ready"
  /** Nobody has created the account yet. */
  | "setup"
  /** The tables are not there: the database was not migrated. */
  | "unavailable"

export type AccountFailure = "wrong" | "limited" | "taken"

export type AccountResult =
  | { ok: true; username: string; sessionKey: string }
  | { ok: false; reason: AccountFailure }

/** Without 0, 1, I, L, O and U, which are easy to read as something else. */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ"
const CODE_LENGTH = 16
const CODE_LOG_MS = 10 * 60_000
/** Shared by the startup and the pages, which load this file apart. */
const printed = globalThis as { __setupCodePrintedAt?: number }

const newKey = () => randomBytes(18).toString("base64url")

const isMissingTable = (error: unknown) =>
  (error as { code?: string } | null)?.code === "42P01"

/**
 * The code that proves who creates the account can read the logs of the server.
 * It is computed from a random value in the database and `SESSION_SECRET`, so
 * all the instances of a site print the same one and neither of the two alone
 * is enough to know it.
 */
export function setupCode(nonce: string, secret: string): string {
  const digest = createHmac("sha512", secret)
    .update(`local-admin-setup:${nonce}`)
    .digest()
  let code = ""
  for (const byte of digest) {
    // Bytes past the last multiple of 30 would favor the first letters.
    if (byte < 240) code += ALPHABET[byte % ALPHABET.length]
    if (code.length === CODE_LENGTH) break
  }
  return code
}

const inGroups = (code: string) => code.match(/.{4}/g)?.join("-") ?? code

function sameCode(typed: string, code: string): boolean {
  const digest = (value: string) =>
    createHmac("sha256", "compare").update(value).digest()
  return timingSafeEqual(
    digest(typed.toUpperCase().replace(/[^0-9A-Z]/g, "")),
    digest(code)
  )
}

/**
 * The one account that signs in with a password, for sites without an OpenID
 * Connect provider. Nothing here decides whether it may be used: callers ask
 * `isLocalSignInEnabled()` first.
 */
export class LocalAccountService {
  private pool: Pool

  constructor(opts?: { pool?: Pool }) {
    this.pool = opts?.pool ?? getPool()
  }

  private get secret(): string {
    if (!env.SESSION_SECRET) throw new Error("SESSION_SECRET is not set")
    return env.SESSION_SECRET
  }

  async getState(): Promise<AccountState> {
    try {
      const { rows } = await this.pool.query(
        "SELECT 1 FROM local_admin WHERE password_hash IS NOT NULL"
      )
      return rows.length > 0 ? "ready" : "setup"
    } catch (error) {
      if (isMissingTable(error)) return "unavailable"
      throw error
    }
  }

  /** Null once the account exists: there is no code to know then. */
  async getSetupCode(): Promise<string | null> {
    await this.pool.query(
      "INSERT INTO local_admin (id, setup_nonce) VALUES (1, $1) ON CONFLICT (id) DO NOTHING",
      [newKey()]
    )
    const { rows } = await this.pool.query<{ setup_nonce: string }>(
      "SELECT setup_nonce FROM local_admin WHERE password_hash IS NULL"
    )
    return rows[0] ? setupCode(rows[0].setup_nonce, this.secret) : null
  }

  /** Writes the setup code in the log, for whoever runs the server. */
  async announceSetup(): Promise<void> {
    if (Date.now() - (printed.__setupCodePrintedAt ?? 0) < CODE_LOG_MS) return
    const code = await this.getSetupCode()
    printed.__setupCodePrintedAt = Date.now()
    if (!code) return
    console.log(
      `\nThis site has no admin account yet. To create it, open ${siteUrl()}/admin and type this setup code:\n\n    ${inGroups(code)}\n`
    )
  }

  /**
   * Runs a check and counts it, before the check itself, so requests sent
   * together cannot get around the limit. Only failures stay counted.
   */
  private async limited<T>(
    kind: "sign-in" | "setup",
    visitor: string,
    check: () => Promise<T | null>
  ): Promise<T | "wrong" | "limited"> {
    // Once the global window is full, refuse without inserting new visitor rows.
    const globalCheck = await this.pool.query<{ attempts: number }>(
      `SELECT attempts FROM local_login_attempts
       WHERE kind = $1 AND visitor = 'all'
         AND window_start = date_bin('15 minutes', now(), 'epoch')`,
      [kind]
    )
    if ((globalCheck.rows[0]?.attempts ?? 0) >= SIGN_IN_ATTEMPTS.total)
      return "limited"

    const attempt = async (who: string) => {
      const { rows } = await this.pool.query<{
        attempts: number
        window_start: Date | string
      }>(
        `INSERT INTO local_login_attempts (kind, visitor, window_start)
         VALUES ($1, $2, date_bin('15 minutes', now(), 'epoch'))
         ON CONFLICT (kind, visitor, window_start)
         DO UPDATE SET attempts = local_login_attempts.attempts + 1
         RETURNING attempts, window_start`,
        [kind, who]
      )
      return rows[0]
    }
    // A blocked visitor must not use up the attempts of everybody else.
    const byVisitor = await attempt(visitor)
    if (byVisitor.attempts > SIGN_IN_ATTEMPTS.perVisitor) return "limited"
    const byAll = await attempt("all")
    if (byAll.attempts > SIGN_IN_ATTEMPTS.total) return "limited"
    const result = await check()
    if (result === null) {
      await this.pool.query(
        "DELETE FROM local_login_attempts WHERE window_start < now() - interval '1 day'"
      )
      return "wrong"
    }
    await this.pool.query(
      `UPDATE local_login_attempts SET attempts = GREATEST(attempts - 1, 0)
       WHERE kind = $1
         AND ((visitor = $2 AND window_start = $3)
           OR (visitor = 'all' AND window_start = $4))`,
      [kind, visitor, byVisitor.window_start, byAll.window_start]
    )
    return result
  }

  async create({
    code,
    username,
    password,
    visitor,
  }: {
    code: string
    username: string
    password: string
    visitor: string
  }): Promise<AccountResult> {
    const checked = await this.limited("setup", visitor, async () => {
      const expected = await this.getSetupCode()
      return expected && sameCode(code, expected) ? true : null
    })
    if (checked !== true)
      return {
        ok: false,
        reason: (await this.getState()) === "ready" ? "taken" : checked,
      }
    const sessionKey = newKey()
    // Only the first of two people with the code creates it.
    const { rowCount } = await this.pool.query(
      `UPDATE local_admin SET username = $1, password_hash = $2,
         session_key = $3, setup_nonce = NULL, updated_at = now()
       WHERE password_hash IS NULL AND setup_nonce IS NOT NULL`,
      [username, await hashAccountPassword(password), sessionKey]
    )
    return rowCount
      ? { ok: true, username, sessionKey }
      : { ok: false, reason: "taken" }
  }

  async signIn({
    username,
    password,
    visitor,
  }: {
    username: string
    password: string
    visitor: string
  }): Promise<AccountResult> {
    const account = await this.limited("sign-in", visitor, async () => {
      const { rows } = await this.pool.query<{
        username: string
        password_hash: string
        session_key: string
      }>(
        "SELECT username, password_hash, session_key FROM local_admin WHERE password_hash IS NOT NULL"
      )
      if (!rows[0]) return null
      // The password is checked also for a wrong name, which would otherwise
      // be recognized by its faster answer.
      const right = await verifyAccountPassword(password, rows[0].password_hash)
      return right &&
        rows[0].username.toLowerCase() === username.trim().toLowerCase()
        ? rows[0]
        : null
    })
    return typeof account === "string"
      ? { ok: false, reason: account }
      : {
          ok: true,
          username: account.username,
          sessionKey: account.session_key,
        }
  }

  /** Ends every other session, because they carry the key of the old password. */
  async changePassword({
    username,
    current,
    password,
    visitor,
  }: {
    username: string
    current: string
    password: string
    visitor: string
  }): Promise<AccountResult> {
    const account = await this.signIn({ username, password: current, visitor })
    if (!account.ok) return account
    const sessionKey = newKey()
    const { rowCount } = await this.pool.query(
      `UPDATE local_admin SET password_hash = $1, session_key = $2, updated_at = now()
       WHERE session_key = $3`,
      [await hashAccountPassword(password), sessionKey, account.sessionKey]
    )
    return rowCount
      ? { ok: true, username: account.username, sessionKey }
      : { ok: false, reason: "wrong" }
  }

  /** Whether a session was opened with the password the account has now. */
  async isCurrentSession(sessionKey: string): Promise<boolean> {
    try {
      const { rows } = await this.pool.query(
        "SELECT 1 FROM local_admin WHERE session_key = $1 AND password_hash IS NOT NULL",
        [sessionKey]
      )
      return rows.length > 0
    } catch (error) {
      if (isMissingTable(error)) return false
      throw error
    }
  }
}

export const localAccount = new LocalAccountService()
