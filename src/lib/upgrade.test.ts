import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { NextRequest } from "next/server"
import type { Pool } from "pg"
import { beforeEach, expect, it, vi } from "vitest"

const { holder, session, env } = vi.hoisted(() => ({
  holder: { pool: null as unknown as Pool },
  session: {} as Record<string, unknown>,
  env: {
    DOMAIN: "links.example.com",
    OIDC_URL: "https://auth.example.com",
    OIDC_CLIENT_ID: "client",
    ALLOWED_EMAILS: "owner@example.com",
    SESSION_SECRET: "0123456789abcdef0123456789abcdef",
  },
}))
vi.mock("@/env", () => ({ env }))
vi.mock("iron-session", () => ({ getIronSession: async () => session }))
vi.mock("next/headers", () => ({ cookies: async () => ({}) }))
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: () => unknown) => fn,
}))
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: vi.fn(),
}))
vi.mock("./db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./db")>()),
  getPool: () => ({
    query: (...args: Parameters<Pool["query"]>) => holder.pool.query(...args),
    connect: () => holder.pool.connect(),
  }),
}))

import { GET as openLink } from "@/app/[shortCode]/route"
import { GET as apiGet } from "@/app/api/[...ts-rest]/route"
import { AnalyticsService } from "./analytics-service"
import { getAuthContext, isLocalSignInEnabled } from "./auth"
import { BioService } from "./bio-service"
import { DATABASE_BOOTSTRAP_SQL } from "./db-schema"
import { resetDatabase } from "./test-postgres"

/** The schema of the last release where only a provider could sign people in. */
const OLD_SCHEMA = readFileSync(
  new URL("./test-fixtures/schema-8824604.sql", import.meta.url),
  "utf8"
)
const OLD_TOKEN = `vgb_${"a".repeat(43)}`

/** An installation in use before the upgrade. */
beforeEach(async () => {
  holder.pool = await resetDatabase(OLD_SCHEMA)
  await holder.pool.query(
    `INSERT INTO urls (short_code, original_url, click_count)
     VALUES ('kept', 'https://example.org/', 7)`
  )
  await holder.pool.query(
    `INSERT INTO api_tokens (name, token_hash, hint, scopes)
     VALUES ('script', $1, 'aaaa', '{urls:read}')`,
    [createHash("sha256").update(OLD_TOKEN).digest("hex")]
  )
  await holder.pool.query(
    `INSERT INTO bio_pages (is_root, is_published, display_name, theme_preset)
     VALUES (TRUE, TRUE, 'Owner', 'gabriele')`
  )
  Object.assign(session, {
    isLoggedIn: true,
    role: "admin",
    roles: ["admin"],
    userInfo: {
      sub: "u1",
      name: "Owner",
      email: "owner@example.com",
      email_verified: true,
    },
  })
})

const upgrade = async () => {
  // A deploy can run it more than once.
  await holder.pool.query(DATABASE_BOOTSTRAP_SQL)
  await holder.pool.query(DATABASE_BOOTSTRAP_SQL)
}
const read = (headers: Record<string, string> = {}) =>
  apiGet(
    new NextRequest("https://links.example.com/api/urls/kept", { headers })
  )

it("keeps links, tokens, sessions and pages", async () => {
  await upgrade()
  const withToken = await read({ authorization: `Bearer ${OLD_TOKEN}` })
  expect(withToken.status).toBe(200)
  expect((await withToken.json()).click_count).toBe(7)
  expect((await read()).status).toBe(200)

  const opened = await openLink(new Request("https://links.example.com/kept"), {
    params: Promise.resolve({ shortCode: "kept" }),
  })
  expect(opened.headers.get("location")).toBe("https://example.org/")

  const bio = await new BioService({ pool: holder.pool }).getPublicPage(null)
  expect(bio?.live?.page).toMatchObject({
    theme_preset: "gabriele",
    lang: "it",
  })
})

it("opens no second way in", async () => {
  await upgrade()
  expect(isLocalSignInEnabled()).toBe(false)
  const { rows } = await holder.pool.query("SELECT * FROM local_admin")
  expect(rows).toEqual([])
  // Someone who was removed from the list is still out.
  env.ALLOWED_EMAILS = "other@example.com"
  const context = await getAuthContext()
  expect(context.authenticated && context.roles).toEqual([])
  env.ALLOWED_EMAILS = "owner@example.com"
})

it("works in a preview, where the tables are still the old ones", async () => {
  expect((await read()).status).toBe(200)
  expect((await read({ authorization: `Bearer ${OLD_TOKEN}` })).status).toBe(
    200
  )
  // Daily dedup purge must not fail when `local_login_attempts` does not exist yet.
  await expect(
    new AnalyticsService({ pool: holder.pool }).purgeExpiredDedup()
  ).resolves.toBe(0)
})
