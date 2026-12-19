import { expect, it, vi } from "vitest"
import type { Role } from "@/lib/auth"
import AdminPage from "./page"

const roles = vi.hoisted(() => [] as Role[])
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  isAnonymousLocalAdminAllowed: () => false,
  isOIDCConfigured: () => true,
  getSession: async () => ({
    roles,
    role: roles[0],
    isLoggedIn: true,
    userInfo: {},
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
