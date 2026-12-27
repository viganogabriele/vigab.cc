import { NextRequest } from "next/server"
import type { Pool } from "pg"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { resetPassword } from "../../scripts/admin"

const SECRET = "0123456789abcdef0123456789abcdef"
const PASSWORD = "a long enough password"

const { holder, jar, request, env } = vi.hoisted(() => ({
  holder: { pool: null as unknown as Pool },
  /** The cookies of one browser, encrypted for real by iron-session. */
  jar: new Map<string, string>(),
  request: { headers: new Headers() },
  env: {} as Record<string, string | undefined>,
}))
vi.mock("@/env", () => ({ env }))
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: (fn: () => unknown) => fn,
}))
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  },
}))
vi.mock("next/headers", () => ({
  headers: async () => request.headers,
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
    set: (name: string, value: string) => jar.set(name, value),
  }),
}))
vi.mock("./db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./db")>()),
  getPool: () => ({
    query: (...args: Parameters<Pool["query"]>) => holder.pool.query(...args),
    connect: () => holder.pool.connect(),
  }),
}))

import * as rest from "@/app/api/[...ts-rest]/route"
import { GET as logout } from "@/app/auth/logout/route"
import {
  type AccountFormState,
  changePassword,
  createAccount,
  signIn,
} from "./account-actions"
import { getAuthContext, getSession } from "./auth"
import {
  LocalAccountService,
  localAccount,
  SIGN_IN_ATTEMPTS,
  setupCode,
} from "./local-account"
import { hashPassword, verifyAccountPassword } from "./password"
import { resetDatabase } from "./test-postgres"

const START: AccountFormState = { error: null }

/** Send a form; a redirect means that it worked. */
async function send(
  action: typeof signIn,
  fields: Record<string, string>
): Promise<string | null> {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) form.set(name, value)
  try {
    return (await action(START, form)).error
  } catch (error) {
    expect((error as Error).message).toBe("redirect:/admin")
    return "signed in"
  }
}
const from = (ip: string) => {
  request.headers = new Headers({ "x-forwarded-for": ip })
}
const code = async () => (await localAccount.getSetupCode()) as string
const setUp = async (fields: Record<string, string> = {}) =>
  send(createAccount, {
    code: await code(),
    username: "Ada",
    password: PASSWORD,
    repeat: PASSWORD,
    ...fields,
  })
const roles = async () => {
  const context = await getAuthContext()
  return context.authenticated ? context.roles : null
}

beforeEach(async () => {
  holder.pool = await resetDatabase()
  jar.clear()
  from("203.0.113.1")
  for (const key of Object.keys(env)) delete env[key]
  env.SESSION_SECRET = SECRET
  env.DOMAIN = "links.example.com"
})

describe("the first setup", () => {
  it("creates the account with the code, and signs in", async () => {
    expect(await localAccount.getState()).toBe("setup")
    expect(await roles()).toBeNull()
    expect(await setUp()).toBe("signed in")
    expect(await localAccount.getState()).toBe("ready")
    expect(await roles()).toEqual(["admin"])
    // The code is gone: it can never make a second account.
    expect(await localAccount.getSetupCode()).toBeNull()
    const { rows } = await holder.pool.query("SELECT * FROM local_admin")
    expect(rows).toHaveLength(1)
    expect(rows[0].setup_nonce).toBeNull()
    expect(JSON.stringify(rows)).not.toContain(PASSWORD)
  })

  it("takes the code as people type it", async () => {
    const typed = (await code()).toLowerCase().replace(/(.{4})/g, "$1 ")
    expect(await setUp({ code: typed })).toBe("signed in")
  })

  it("refuses a wrong, empty or guessed code", async () => {
    const right = await code()
    const nonce = (
      await holder.pool.query("SELECT setup_nonce FROM local_admin")
    ).rows[0].setup_nonce
    for (const wrong of [
      "",
      "ABCD-EFGH-JKMN-PQRS",
      right.slice(0, -1),
      // Who can read only the database cannot compute it.
      nonce,
      setupCode(nonce, "another secret of the same length"),
    ]) {
      from(`203.0.113.${wrong.length}`)
      expect(await setUp({ code: wrong })).toMatch(/not the setup code/)
    }
    expect(await localAccount.getState()).toBe("setup")
    expect(await roles()).toBeNull()
  })

  it("checks the password before anything else", async () => {
    expect(await setUp({ password: "short", repeat: "short" })).toMatch(/12/)
    expect(await setUp({ repeat: `${PASSWORD}!` })).toMatch(/different/)
    expect(await setUp({ username: "  " })).toMatch(/username/)
    expect(await localAccount.getState()).toBe("setup")
  })

  it("lets only one of two people with the code in", async () => {
    const right = await code()
    const create = (username: string) =>
      localAccount.create({
        code: right,
        username,
        password: PASSWORD,
        visitor: username,
      })
    const results = await Promise.all([create("ada"), create("eve")])
    expect(results.filter(({ ok }) => ok)).toHaveLength(1)
    expect(results).toContainEqual({ ok: false, reason: "taken" })
    expect(await create("eve")).toEqual({ ok: false, reason: "taken" })
  })

  it("limits the attempts, also when they arrive together", async () => {
    const right = await code()
    const answers = await Promise.all(
      Array.from({ length: 12 }, () => setUp({ code: "wrong" }))
    )
    const tried = answers.filter((answer) => answer?.includes("setup code"))
    expect(tried).toHaveLength(SIGN_IN_ATTEMPTS.perVisitor)
    // Even the right code has to wait.
    expect(await setUp({ code: right })).toMatch(/Too many/)
  })

  it("prints the same code on every instance, and once in a while", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {})
    vi.stubGlobal("__setupCodePrintedAt", undefined)
    const other = new LocalAccountService({ pool: holder.pool })
    await other.announceSetup()
    await other.announceSetup()
    expect(log).toHaveBeenCalledTimes(1)
    const printed = String(log.mock.calls[0][0])
    expect(printed).toContain("https://links.example.com/admin")
    expect(printed.replaceAll("-", "")).toContain(await code())
    await setUp()
    log.mockClear()
    vi.stubGlobal("__setupCodePrintedAt", undefined)
    await new LocalAccountService({ pool: holder.pool }).announceSetup()
    expect(log).not.toHaveBeenCalled()
    log.mockRestore()
  })

  it("does not exist on a site with a provider", async () => {
    const right = await code()
    env.OIDC_URL = "https://auth.example.com"
    env.OIDC_CLIENT_ID = "links"
    expect(await setUp({ code: right })).toMatch(/turned off/)
    expect(await send(signIn, { username: "Ada", password: PASSWORD })).toMatch(
      /turned off/
    )
    expect(await localAccount.getState()).toBe("setup")
  })
})

describe("signing in", () => {
  beforeEach(async () => {
    await setUp()
    jar.clear()
  })
  const enter = (username: string, password: string) =>
    send(signIn, { username, password })

  it("needs the right name and password", async () => {
    const wrong = "Wrong username or password."
    expect(await enter("Ada", `${PASSWORD}!`)).toBe(wrong)
    expect(await enter("Eve", PASSWORD)).toBe(wrong)
    expect(await enter("", "")).toBe(wrong)
    expect(await roles()).toBeNull()
    expect(await enter(" ada ", PASSWORD)).toBe("signed in")
    expect(await roles()).toEqual(["admin"])
  })

  it("blocks one address after five failures, but not the others", async () => {
    for (let i = 0; i < SIGN_IN_ATTEMPTS.perVisitor; i++)
      await enter("Ada", "wrong")
    expect(await enter("Ada", PASSWORD)).toMatch(/Too many/)
    from("203.0.113.2")
    expect(await enter("Ada", PASSWORD)).toBe("signed in")
    const { rows } = await holder.pool.query(
      "SELECT visitor FROM local_login_attempts"
    )
    expect(JSON.stringify(rows)).not.toContain("203.0.113")
  })

  it("has a limit for all addresses together", async () => {
    await holder.pool.query(
      `INSERT INTO local_login_attempts VALUES
         ('sign-in', 'all', date_bin('15 minutes', now(), 'epoch'), $1)
       ON CONFLICT (kind, visitor, window_start) DO UPDATE SET attempts = $1`,
      [SIGN_IN_ATTEMPTS.total]
    )
    expect(await enter("Ada", PASSWORD)).toMatch(/Too many/)
  })

  it("does not count what worked", async () => {
    for (let i = 0; i < SIGN_IN_ATTEMPTS.perVisitor + 3; i++)
      expect(await enter("Ada", PASSWORD)).toBe("signed in")
  })

  it("opens the API to the session, and only from this site", async () => {
    const list = (headers: Record<string, string> = {}) =>
      rest.GET(
        new NextRequest("https://links.example.com/api/urls", { headers })
      )
    expect((await list()).status).toBe(401)
    await enter("Ada", PASSWORD)
    expect((await list()).status).toBe(200)
    const elsewhere = await rest.POST(
      new NextRequest("https://links.example.com/api/urls", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "sec-fetch-site": "same-site",
        },
        body: JSON.stringify({ url: "https://example.org/" }),
      })
    )
    expect(elsewhere.status).toBe(403)
  })

  it("signs out without a provider", async () => {
    await enter("Ada", PASSWORD)
    const answer = await logout()
    expect(answer.headers.get("location")).toBe(
      "https://links.example.com/admin"
    )
    expect(await roles()).toBeNull()
  })
})

describe("sessions of the account", () => {
  beforeEach(async () => {
    await setUp()
  })

  it("end when the password changes, except the one that changed it", async () => {
    const other = new Map(jar)
    const change = (fields: Record<string, string>) =>
      send(changePassword, {
        current: PASSWORD,
        password: "another long password",
        repeat: "another long password",
        ...fields,
      })
    expect(await change({ current: "wrong" })).toMatch(/current password/)
    expect(await change({ password: "short", repeat: "short" })).toMatch(/12/)
    expect(await change({})).toBeNull()
    expect(await roles()).toEqual(["admin"])
    jar.clear()
    for (const [name, value] of other) jar.set(name, value)
    expect(await roles()).toBeNull()
    // And an ended session cannot change the password either.
    expect(await change({ current: "another long password" })).toMatch(
      /Sign in/
    )
  })

  it("end when signing in with a password is turned off", async () => {
    env.LOCAL_SIGN_IN = "false"
    env.OIDC_URL = "https://auth.example.com"
    env.OIDC_CLIENT_ID = "links"
    env.ALLOWED_EMAILS = "ada@example.com"
    expect(await roles()).toBeNull()
  })

  it("do not depend on the lists for the accounts of a provider", async () => {
    env.LOCAL_SIGN_IN = "true"
    env.OIDC_URL = "https://auth.example.com"
    env.OIDC_CLIENT_ID = "links"
    env.ALLOWED_EMAILS = "someone@example.com"
    env.OIDC_REQUIRE_VERIFIED_EMAIL = "true"
    expect(await roles()).toEqual(["admin"])
  })

  it("cannot be claimed by an account of the provider", async () => {
    Object.assign(env, {
      LOCAL_SIGN_IN: "true",
      OIDC_URL: "https://auth.example.com",
      OIDC_CLIENT_ID: "links",
      ALLOWED_EMAILS: "ada@example.com",
    })
    const session = await getSession()
    Object.assign(session, {
      local: undefined,
      userInfo: { sub: "local", name: "Ada", email: "" },
    })
    await session.save()
    expect(await roles()).toEqual([])
    // Without a provider any more, its sessions are over.
    delete env.OIDC_URL
    expect(await roles()).toBeNull()
  })

  it("end with a reset from the command line, which also lifts the limits", async () => {
    for (let i = 0; i < SIGN_IN_ATTEMPTS.perVisitor; i++)
      await send(signIn, { username: "Ada", password: "wrong" })
    const { username, password } = await resetPassword(holder.pool)
    expect(username).toBe("Ada")
    expect(password.length).toBeGreaterThan(20)
    expect(await roles()).toBeNull()
    expect(await send(signIn, { username, password: PASSWORD })).toMatch(
      /Wrong/
    )
    expect(await send(signIn, { username, password })).toBe("signed in")
  })
})

it("makes the account from the command line on a new site", async () => {
  const right = await code()
  const { username, password } = await resetPassword(holder.pool)
  expect(username).toBe("admin")
  expect(await setUp({ code: right })).toMatch(/exists already/)
  expect(await send(signIn, { username, password })).toBe("signed in")
})

it("stays closed when the database has no such table yet", async () => {
  await setUp()
  await holder.pool.query("DROP TABLE local_admin")
  expect(await localAccount.getState()).toBe("unavailable")
  expect(await roles()).toBeNull()
})

it("does not take a hash of another kind for the one of an account", async () => {
  expect(await verifyAccountPassword("x", await hashPassword("x"))).toBe(false)
  expect(await verifyAccountPassword("", "")).toBe(false)
})

it("ignores blank usernames passed to resetPassword", async () => {
  await setUp({ username: "Ada" })
  const kept = await resetPassword(holder.pool, "   ")
  expect(kept.username).toBe("Ada")
})

it("stops inserting visitor rows once the global attempt limit is full", async () => {
  await setUp()
  await holder.pool.query(
    `INSERT INTO local_login_attempts (kind, visitor, window_start, attempts)
     VALUES ('sign-in', 'all', date_bin('15 minutes', now(), 'epoch'), $1)`,
    [SIGN_IN_ATTEMPTS.total]
  )
  const blocked = await localAccount.signIn({
    username: "Ada",
    password: "wrong",
    visitor: "fresh-visitor-hash",
  })
  expect(blocked).toEqual({ ok: false, reason: "limited" })
  const { rows } = await holder.pool.query(
    "SELECT visitor FROM local_login_attempts WHERE visitor = 'fresh-visitor-hash'"
  )
  expect(rows).toEqual([])
})
