import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { beforeEach, expect, it, vi } from "vitest"

const { env } = vi.hoisted(() => ({
  env: {} as Record<string, string | undefined>,
}))
vi.mock("@/env", () => ({ env }))
vi.mock("next/headers", () => ({ cookies: async () => ({}) }))

import { readSecret } from "./secret-files"
import { missingSettings, settingsWarnings } from "./startup"

const SECRET = "0123456789abcdef0123456789abcdef"
beforeEach(() => {
  for (const key of Object.keys(env)) delete env[key]
})

it("names each missing setting and shows how to write it", () => {
  const missing = missingSettings({})
  expect(missing).toHaveLength(2)
  expect(missing[0]).toMatch(
    /^PUBLIC_URL: [\s\S]*https:\/\/links\.example\.com/
  )
  expect(missing[1]).toMatch(/^DB_URL: [\s\S]*postgresql:\/\//)
})

it("accepts every way to say the same", () => {
  env.DOMAIN = "links.example.com"
  env.DB_HOST = "db"
  expect(missingSettings({})).toEqual([])
  env.DB_HOST = undefined
  expect(missingSettings({ PGHOST: "/run/postgresql" })).toEqual([])
})

it("warns about what keeps people out, or is not safe", () => {
  env.PUBLIC_URL = "https://links.example.com"
  expect(settingsWarnings().join()).toMatch(
    /SESSION_SECRET is not set.*openssl/
  )
  env.SESSION_SECRET = "replace-with-at-least-32-random-characters"
  expect(settingsWarnings().join()).toMatch(/still an example/)
  env.SESSION_SECRET = SECRET
  expect(settingsWarnings()).toEqual([])
  env.LOCAL_SIGN_IN = "false"
  expect(settingsWarnings().join()).toMatch(/Nobody can sign in/)
  env.OIDC_URL = "https://auth.example.com"
  env.OIDC_CLIENT_ID = "links"
  expect(settingsWarnings().join()).toMatch(/get no role/)
  env.ALLOWED_EMAILS = "ada@example.com"
  expect(settingsWarnings()).toEqual([])
  env.PUBLIC_URL = "http://192.168.1.10:6111"
  expect(settingsWarnings().join()).toMatch(/plain HTTP/)
  env.PUBLIC_URL = "http://localhost:6111"
  expect(settingsWarnings()).toEqual([])
})

it("reads secrets from files, but a variable wins", () => {
  const folder = mkdtempSync(join(tmpdir(), "secrets-"))
  const file = join(folder, "secret")
  writeFileSync(file, `${SECRET}\n`)
  try {
    expect(readSecret("A", { A_FILE: file })).toBe(SECRET)
    expect(readSecret("A", { A: "x", A_FILE: file })).toBe("x")
    expect(readSecret("A", {})).toBeUndefined()
    expect(() => readSecret("A", { A_FILE: `${file}-no` })).toThrow(
      /A_FILE points to .*ENOENT/
    )
  } finally {
    rmSync(folder, { recursive: true })
  }
})
