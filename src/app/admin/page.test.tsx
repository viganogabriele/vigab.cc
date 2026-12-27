import { expect, it, vi } from "vitest"
import { Dashboard } from "@/components/dashboard"
import { NoAccessPage } from "@/components/no-access-page"
import type { Role } from "@/lib/auth"
import AdminPage from "./page"

const { roles, userInfo, env } = vi.hoisted(() => ({
  roles: [] as Role[],
  userInfo: { sub: "u1", name: "User", email: "", email_verified: true },
  env: { ALLOWED_EMAILS: undefined as string | undefined },
}))
vi.mock("@/env", () => ({ env }))
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  isAnonymousLocalAdminAllowed: () => false,
  isOIDCConfigured: () => true,
  getSession: async () => ({
    roles,
    role: roles[0],
    isLoggedIn: true,
    userInfo,
  }),
}))
vi.mock("@/components/dashboard", () => ({ Dashboard: () => null }))
vi.mock("@/components/no-access-page", () => ({ NoAccessPage: () => null }))
vi.mock("@/components/login-page", () => ({ LoginPage: () => null }))
vi.mock("@/components/auth-card", () => ({ AuthCard: () => null }))
it.each([
  [["bio"], false, false, true, true],
  [["urls"], true, true, false, false],
  [["viewer"], true, false, true, false],
  [["admin"], true, true, true, true],
  [["bio", "urls"], true, true, true, true],
  [["viewer", "bio"], true, false, true, true],
] as [Role[], boolean, boolean, boolean, boolean][])(
  "gates admin for %j",
  async (input, readUrls, writeUrls, readBio, writeBio) => {
    roles.splice(0, roles.length, ...input)
    expect((await AdminPage({})).props).toMatchObject({
      readUrls,
      writeUrls,
      readBio,
      writeBio,
    })
  }
)

it.each([
  ["Owner@Example.com", Dashboard],
  ["removed@example.com", NoAccessPage],
])("rechecks the account %s of an old session", async (email, page) => {
  env.ALLOWED_EMAILS = "owner@example.com"
  userInfo.email = email
  roles.splice(0, roles.length, "admin")
  expect((await AdminPage({})).type).toBe(page)
})
