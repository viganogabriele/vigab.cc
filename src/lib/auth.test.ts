import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { SessionData } from "./auth"

const VALID_SECRET = "0123456789abcdef0123456789abcdef"

// In-memory mock session backing `getIronSession` + `next/headers` cookies()
let mockSessionStore: SessionData & {
  save: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
}

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({})),
}))

vi.mock("iron-session", () => ({
  getIronSession: vi.fn(async () => mockSessionStore),
}))

const discoveryMock = vi.fn()
const randomPKCECodeVerifierMock = vi.fn(() => "pkce-verifier-123")
const calculatePKCECodeChallengeMock = vi.fn<
  (...args: unknown[]) => Promise<string>
>(async () => "pkce-challenge-abc")
const randomStateMock = vi.fn(() => "random-state-xyz")
const buildAuthorizationUrlMock = vi.fn(
  (_config: unknown, params: Record<string, string>) => {
    const url = new URL("https://auth.vigab.cc/authorize")
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v)
    }
    return url
  }
)
const authorizationCodeGrantMock = vi.fn()
const fetchUserInfoMock = vi.fn()
const allowInsecureRequestsMock = vi.fn()
const clientAuthMock = (method: string) => (secret: string) => () =>
  usedClientAuth.push(`${method}:${secret}`)
const usedClientAuth: string[] = []

vi.mock("openid-client", () => ({
  discovery: (...args: unknown[]) => discoveryMock(...args),
  randomPKCECodeVerifier: () => randomPKCECodeVerifierMock(),
  calculatePKCECodeChallenge: (...args: unknown[]) =>
    calculatePKCECodeChallengeMock(...args),
  randomState: () => randomStateMock(),
  buildAuthorizationUrl: (config: unknown, params: Record<string, string>) =>
    buildAuthorizationUrlMock(config, params),
  authorizationCodeGrant: (...args: unknown[]) =>
    authorizationCodeGrantMock(...args),
  fetchUserInfo: (...args: unknown[]) => fetchUserInfoMock(...args),
  allowInsecureRequests: allowInsecureRequestsMock,
  ClientSecretBasic: (secret: string) => clientAuthMock("basic")(secret),
  ClientSecretPost: (secret: string) => clientAuthMock("post")(secret),
  buildEndSessionUrl: (_config: unknown, params: Record<string, string>) =>
    new URL(`https://auth.vigab.cc/logout?${new URLSearchParams(params)}`),
}))

function resetMockSession(initial?: Partial<SessionData>) {
  mockSessionStore = {
    isLoggedIn: false,
    codeVerifier: undefined,
    state: undefined,
    role: undefined,
    roles: undefined,
    userInfo: undefined,
    ...initial,
    save: vi.fn(async () => {}),
    destroy: vi.fn(() => {
      Object.assign(mockSessionStore, {
        isLoggedIn: false,
        codeVerifier: undefined,
        state: undefined,
        role: undefined,
        roles: undefined,
        userInfo: undefined,
        idToken: undefined,
        local: undefined,
      })
    }),
  }
}

async function importWithEnv(vars: Record<string, string | undefined>) {
  vi.resetModules()
  const allKeys = [
    "NODE_ENV",
    "DOMAIN",
    "ALLOW_ANONYMOUS_LOCAL_ADMIN",
    "SESSION_SECRET",
    "SESSION_TTL_MINUTES",
    "SESSION_TTL_DAYS",
    "OIDC_URL",
    "OIDC_CLIENT_ID",
    "OIDC_CLIENT_SECRET",
    "OIDC_SCOPE",
    "OIDC_REDIRECT_URI",
    "ALLOWED_EMAILS",
    "ALLOWED_SUBS",
    "ROLES_CLAIM",
    "ROLE_ADMIN",
    "ROLE_URLS",
    "ROLE_BIO",
    "ROLE_VIEWER",
    "PUBLIC_URL",
    "LOCAL_SIGN_IN",
    "OIDC_CLIENT_AUTH",
    "OIDC_REQUIRE_VERIFIED_EMAIL",
    "OIDC_LOGOUT",
  ]
  for (const key of allKeys) {
    vi.stubEnv(key, "")
  }
  for (const [key, value] of Object.entries(vars)) {
    vi.stubEnv(key, value ?? "")
  }
  return await import("./auth")
}

beforeEach(() => {
  resetMockSession()
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("resolveRoles & resolveRole", () => {
  it("grants no role when neither ALLOWED_EMAILS nor ROLE_* is configured (fail closed)", async () => {
    const auth = await importWithEnv({
      NODE_ENV: "production",
    })
    expect(auth.isRoleMappingEnabled()).toBe(false)
    expect(auth.isAccessPolicyConfigured()).toBe(false)
    expect(
      auth.resolveRoles({ email_verified: true, email: "anyone@example.com" })
    ).toEqual([])
    expect(auth.resolveRole({ groups: ["vigab-cc"] })).toBeNull()
  })

  it("grants admin only to ALLOWED_EMAILS (case-insensitive) when no ROLE_* mapping is configured", async () => {
    const auth = await importWithEnv({
      NODE_ENV: "production",
      ALLOWED_EMAILS: "Owner@Example.com, second@example.com",
    })
    expect(auth.isAccessPolicyConfigured()).toBe(true)
    expect(
      auth.resolveRoles({ email_verified: true, email: "owner@example.com" })
    ).toEqual(["admin"])
    expect(
      auth.resolveRole({ email_verified: true, email: " SECOND@example.com " })
    ).toBe("admin")
    expect(
      auth.resolveRoles({ email_verified: true, email: "stranger@example.com" })
    ).toEqual([])
    expect(auth.resolveRoles({})).toEqual([])
  })

  it("rejects unverified addresses and legacy email sessions", async () => {
    const auth = await importWithEnv({ ALLOWED_EMAILS: "owner@example.com" })
    const email = "owner@example.com"
    for (const email_verified of [false, undefined, "true"]) {
      expect(auth.resolveRoles({ email, email_verified })).toEqual([])
    }
    expect(
      auth.getSessionRoles({
        roles: ["admin"],
        userInfo: { sub: "1", name: "Owner", email },
      })
    ).toEqual([])
  })

  it("combines ALLOWED_EMAILS with ROLE_* mapping: both must match", async () => {
    const auth = await importWithEnv({
      ALLOWED_EMAILS: "owner@example.com",
      ROLE_ADMIN: "vigab-admin",
    })
    expect(
      auth.resolveRoles({
        email_verified: true,
        email: "owner@example.com",
        groups: ["vigab-admin"],
      })
    ).toEqual(["admin"])
    expect(
      auth.resolveRoles({
        email_verified: true,
        email: "other@example.com",
        groups: ["vigab-admin"],
      })
    ).toEqual([])
    expect(
      auth.resolveRoles({
        email_verified: true,
        email: "owner@example.com",
        groups: ["others"],
      })
    ).toEqual([])
  })

  it("gates every role on ALLOWED_SUBS when it is set", async () => {
    const owner = {
      sub: "sub-owner",
      email_verified: true,
      email: "owner@example.com",
    }

    const subsOnly = await importWithEnv({ ALLOWED_SUBS: "sub-owner, sub-2" })
    expect(subsOnly.isAccessPolicyConfigured()).toBe(true)
    expect(subsOnly.resolveRoles(owner)).toEqual(["admin"])
    expect(subsOnly.resolveRoles({ sub: "sub-2" })).toEqual(["admin"])
    expect(subsOnly.resolveRoles({ ...owner, sub: "SUB-OWNER" })).toEqual([])
    expect(subsOnly.resolveRoles({ email: owner.email })).toEqual([])

    const withEmails = await importWithEnv({
      ALLOWED_SUBS: "sub-owner",
      ALLOWED_EMAILS: "owner@example.com",
    })
    expect(withEmails.resolveRoles(owner)).toEqual(["admin"])
    expect(withEmails.resolveRoles({ ...owner, sub: "other" })).toEqual([])
    expect(withEmails.resolveRoles({ ...owner, email: "x@y.zz" })).toEqual([])

    const withRoles = await importWithEnv({
      ALLOWED_SUBS: "sub-owner",
      ROLE_ADMIN: "admins",
    })
    const groups = ["admins"]
    expect(withRoles.resolveRoles({ ...owner, groups })).toEqual(["admin"])
    expect(withRoles.resolveRoles({ sub: "other", groups })).toEqual([])
    expect(withRoles.resolveRoles(owner)).toEqual([])
  })

  it("maps the default `groups` claim onto admin, urls, bio, and viewer roles", async () => {
    const auth = await importWithEnv({
      ROLE_ADMIN: "vigab-admin",
      ROLE_URLS: "vigab-urls",
      ROLE_BIO: "vigab-bio",
      ROLE_VIEWER: "vigab-viewer",
    })
    expect(auth.isRoleMappingEnabled()).toBe(true)

    expect(auth.resolveRole({ groups: ["vigab-admin"] })).toBe("admin")
    expect(auth.resolveRole({ groups: ["vigab-urls"] })).toBe("urls")
    expect(auth.resolveRole({ groups: ["vigab-bio"] })).toBe("bio")
    expect(auth.resolveRole({ groups: ["vigab-viewer"] })).toBe("viewer")
    // Also supports space/comma strings and group objects
    expect(auth.resolveRole({ groups: "other vigab-urls" })).toBe("urls")
    expect(auth.resolveRole({ groups: [{ name: "vigab-bio" }] })).toBe("bio")
  })

  it("works when only a subset of ROLE_* variables is configured", async () => {
    const auth = await importWithEnv({
      ROLE_ADMIN: "owners",
      ROLE_BIO: "linktree-editors",
    })
    expect(auth.isRoleMappingEnabled()).toBe(true)
    expect(auth.resolveRole({ groups: ["owners"] })).toBe("admin")
    expect(auth.resolveRole({ groups: ["linktree-editors"] })).toBe("bio")
    expect(auth.resolveRole({ groups: ["strangers"] })).toBeNull()
  })

  it("promotes a user holding both `urls` and `bio` groups to `admin`, and preserves multi-role permissions for `bio` + `viewer`", async () => {
    const auth = await importWithEnv({
      ROLE_ADMIN: "vigab-admin",
      ROLE_URLS: "vigab-urls,shortener-team",
      ROLE_BIO: "vigab-bio",
      ROLE_VIEWER: "vigab-viewer",
    })

    // urls + bio -> full admin
    expect(
      auth.resolveRoles({ groups: ["shortener-team", "vigab-bio"] })
    ).toEqual(["urls", "bio"])
    expect(auth.resolveRole({ groups: ["shortener-team", "vigab-bio"] })).toBe(
      "admin"
    )

    // bio + viewer -> can write bio AND read urls, but cannot write urls
    const bioViewerRoles = auth.resolveRoles({
      groups: ["vigab-bio", "vigab-viewer"],
    })
    expect(bioViewerRoles).toEqual(["bio", "viewer"])
    expect(auth.canWriteBio(bioViewerRoles)).toBe(true)
    expect(auth.canReadBio(bioViewerRoles)).toBe(true)
    expect(auth.canReadUrls(bioViewerRoles)).toBe(true)
    expect(auth.canWriteUrls(bioViewerRoles)).toBe(false)
  })

  it("supports custom ROLES_CLAIM and objects with a `permissions` property", async () => {
    const identityClaim = "https://auth.example.org/api/identity"
    const auth = await importWithEnv({
      ROLES_CLAIM: identityClaim,
      ROLE_ADMIN: "shortener:admin",
      ROLE_URLS: "shortener:write",
      ROLE_BIO: "bio:write",
      ROLE_VIEWER: "shortener:read",
    })

    expect(
      auth.resolveRole({
        [identityClaim]: {
          states: ["socio"],
          permissions: ["shortener:write"],
        },
      })
    ).toBe("urls")

    expect(
      auth.resolveRole({
        [identityClaim]: {
          states: ["student"],
          permissions: [],
        },
      })
    ).toBeNull()
  })

  it("enforces exact permission boundaries across all four roles", async () => {
    const auth = await importWithEnv({})

    // admin
    expect(auth.canReadUrls("admin")).toBe(true)
    expect(auth.canWriteUrls("admin")).toBe(true)
    expect(auth.canReadBio("admin")).toBe(true)
    expect(auth.canWriteBio("admin")).toBe(true)

    // urls
    expect(auth.canReadUrls("urls")).toBe(true)
    expect(auth.canWriteUrls("urls")).toBe(true)
    expect(auth.canReadBio("urls")).toBe(false)
    expect(auth.canWriteBio("urls")).toBe(false)

    // bio
    expect(auth.canReadUrls("bio")).toBe(false)
    expect(auth.canWriteUrls("bio")).toBe(false)
    expect(auth.canReadBio("bio")).toBe(true)
    expect(auth.canWriteBio("bio")).toBe(true)

    // viewer
    expect(auth.canReadUrls("viewer")).toBe(true)
    expect(auth.canWriteUrls("viewer")).toBe(false)
    expect(auth.canReadBio("viewer")).toBe(true)
    expect(auth.canWriteBio("viewer")).toBe(false)

    // null / unauthenticated
    expect(auth.canRead(null)).toBe(false)
    expect(auth.canWrite(null)).toBe(false)
    expect(auth.canReadBio(null)).toBe(false)
    expect(auth.canWriteBio(null)).toBe(false)
  })
})

describe("production fail-closed security & local dev bypass", () => {
  it("never opens /admin or API in production when OIDC or SESSION_SECRET is missing", async () => {
    const auth = await importWithEnv({
      NODE_ENV: "production",
      OIDC_URL: undefined,
      OIDC_CLIENT_ID: undefined,
      SESSION_SECRET: undefined,
    })

    expect(auth.isAuthEnabled()).toBe(true)
    expect(auth.isOIDCConfigured()).toBe(false)
    expect(await auth.getAuthContext()).toEqual({
      authenticated: false,
      reason: "misconfigured",
    })
    expect(await auth.getRole()).toBeNull()
    expect(await auth.getRoles()).toEqual([])
  })

  it("strictly ignores ALLOW_ANONYMOUS_LOCAL_ADMIN=true in production", async () => {
    const auth = await importWithEnv({
      NODE_ENV: "production",
      ALLOW_ANONYMOUS_LOCAL_ADMIN: "true",
      OIDC_URL: "https://auth.vigab.cc",
      OIDC_CLIENT_ID: "vigab-cc",
      SESSION_SECRET: VALID_SECRET,
    })

    expect(auth.isAnonymousLocalAdminAllowed()).toBe(false)
    expect(auth.isAuthEnabled()).toBe(true)
    expect(await auth.getAuthContext()).toEqual({
      authenticated: false,
      reason: "unauthenticated",
    })
    expect(await auth.getRole()).toBeNull()
  })

  it("allows anonymous local admin ONLY when NODE_ENV === 'development' and ALLOW_ANONYMOUS_LOCAL_ADMIN === 'true'", async () => {
    const auth = await importWithEnv({
      NODE_ENV: "development",
      ALLOW_ANONYMOUS_LOCAL_ADMIN: "true",
    })

    expect(auth.isAnonymousLocalAdminAllowed()).toBe(true)
    expect(auth.isAuthEnabled()).toBe(false)
    expect(await auth.getAuthContext()).toEqual({
      authenticated: true,
      role: "admin",
      roles: ["admin"],
    })
    expect(await auth.getRole()).toBe("admin")
  })

  it("configures iron-session with 1-day default TTL, custom TTL override, and secure flag in production", async () => {
    const prodAuth = await importWithEnv({
      NODE_ENV: "production",
      DOMAIN: "links.example.com",
      SESSION_SECRET: VALID_SECRET,
    })
    const prodOpts = prodAuth.getSessionOptions()
    expect(prodOpts.cookieName).toBe("links_session")
    expect(prodOpts.ttl).toBe(24 * 60 * 60)
    expect(prodOpts.cookieOptions).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: true,
    })

    const short = await importWithEnv({
      SESSION_SECRET: VALID_SECRET,
      SESSION_TTL_MINUTES: "15",
      SESSION_TTL_DAYS: "30",
    })
    expect(short.getSessionOptions().ttl).toBe(900)
    const customAuth = await importWithEnv({
      NODE_ENV: "development",
      SESSION_SECRET: VALID_SECRET,
      SESSION_TTL_DAYS: "30",
    })
    const customOpts = customAuth.getSessionOptions()
    expect(customOpts.ttl).toBe(30 * 24 * 60 * 60)
    expect(customOpts.cookieOptions?.secure).toBe(false)
  })
})

describe("sessions and secrets after a configuration change", () => {
  const oidc = {
    NODE_ENV: "production",
    OIDC_URL: "https://auth.vigab.cc",
    OIDC_CLIENT_ID: "vigab-cc",
    SESSION_SECRET: VALID_SECRET,
  }
  const signedIn = (email: string, sub = "sub-1") =>
    resetMockSession({
      isLoggedIn: true,
      role: "admin",
      roles: ["admin"],
      userInfo: { sub, name: "User", email, email_verified: true },
    })

  it("drops the roles of a session whose email is no longer allowed", async () => {
    const auth = await importWithEnv({
      ...oidc,
      ALLOWED_EMAILS: "owner@example.com",
    })
    signedIn("removed@example.com")
    expect(await auth.getAuthContext()).toMatchObject({
      authenticated: true,
      role: null,
      roles: [],
    })
    const { authorizeApi } = await import("./api-auth")
    expect(await authorizeApi(auth.canReadUrls)).toMatchObject({
      ok: false,
      response: { status: 403 },
    })

    // The session keeps the capitals of the IdP.
    signedIn("Owner@Example.com")
    expect(await auth.getAuthContext()).toMatchObject({
      role: "admin",
      roles: ["admin"],
    })
  })

  it("drops the roles of a session whose sub is no longer allowed", async () => {
    const auth = await importWithEnv({ ...oidc, ALLOWED_SUBS: "sub-1" })
    signedIn("anyone@example.com")
    expect(await auth.getRoles()).toEqual(["admin"])
    signedIn("anyone@example.com", "sub-2")
    expect(await auth.getRoles()).toEqual([])
    expect(await auth.getRole()).toBeNull()
  })

  it("leaves verified callers and the local admin out of the session check", async () => {
    const auth = await importWithEnv({
      ALLOW_ANONYMOUS_LOCAL_ADMIN: "true",
      NODE_ENV: "development",
      ALLOWED_EMAILS: "owner@example.com",
      ALLOWED_SUBS: "sub-1",
    })
    expect(await auth.getRoles()).toEqual(["admin"])
    const { verifiedCaller } = await import("./internal-caller")
    expect(
      await verifiedCaller.run(["urls:read"], () => auth.getRoles())
    ).toEqual(["urls:read"])
  })

  it("treats the published example secret as not configured", async () => {
    const auth = await importWithEnv({
      ...oidc,
      SESSION_SECRET: "replace-with-at-least-32-random-characters",
    })
    expect(auth.isOIDCConfigured()).toBe(false)
    expect(() => auth.getSessionOptions()).toThrow("not the example one")
    signedIn("owner@example.com")
    expect(await auth.getAuthContext()).toEqual({
      authenticated: false,
      reason: "misconfigured",
    })
  })
})

describe("OIDC discovery, PKCE S256 login, callback, and logout flow", () => {
  it("supports both public PKCE clients (no secret) and confidential PKCE clients (with OIDC_CLIENT_SECRET)", async () => {
    discoveryMock.mockResolvedValue({ serverMetadata: () => ({}) })

    const publicAuth = await importWithEnv({
      NODE_ENV: "production",
      DOMAIN: "vigab.cc",
      OIDC_URL: "https://auth.vigab.cc",
      OIDC_CLIENT_ID: "vigab-public",
      SESSION_SECRET: VALID_SECRET,
    })
    expect(publicAuth.getOIDCConfig()).toMatchObject({
      url: "https://auth.vigab.cc",
      clientId: "vigab-public",
      clientSecret: undefined,
      redirectUri: "https://vigab.cc/auth/openiddict",
      postLoginRoute: "https://vigab.cc/admin",
      codeChallengeMethod: "S256",
    })
    await publicAuth.getClientConfig()
    expect(discoveryMock).toHaveBeenLastCalledWith(
      new URL("https://auth.vigab.cc"),
      "vigab-public",
      undefined,
      undefined,
      undefined
    )

    const confidentialAuth = await importWithEnv({
      NODE_ENV: "development",
      DOMAIN: "localhost:6111",
      OIDC_URL: "https://auth.vigab.cc",
      OIDC_CLIENT_ID: "vigab-confidential",
      OIDC_CLIENT_SECRET: "super-secret-provider-key",
      SESSION_SECRET: VALID_SECRET,
    })
    expect(confidentialAuth.getOIDCConfig()).toMatchObject({
      clientId: "vigab-confidential",
      clientSecret: "super-secret-provider-key",
      redirectUri: "http://localhost:6111/auth/openiddict",
      postLoginRoute: "http://localhost:6111/admin",
    })
    await confidentialAuth.getClientConfig()
    expect(discoveryMock).toHaveBeenLastCalledWith(
      new URL("https://auth.vigab.cc"),
      "vigab-confidential",
      "super-secret-provider-key",
      expect.any(Function),
      undefined
    )
  })

  it("executes full /auth/login -> /auth/openiddict -> /session -> /auth/logout lifecycle", async () => {
    await importWithEnv({
      NODE_ENV: "production",
      DOMAIN: "vigab.cc",
      OIDC_URL: "https://auth.vigab.cc",
      OIDC_CLIENT_ID: "vigab-client",
      OIDC_CLIENT_SECRET: "client-secret",
      SESSION_SECRET: VALID_SECRET,
      ALLOWED_EMAILS: "ada@example.com",
    })

    discoveryMock.mockResolvedValue({
      serverMetadata: () => ({
        userinfo_endpoint: "https://auth.vigab.cc/api/oidc/userinfo",
      }),
    })

    // 1. /auth/login generates PKCE S256 challenge + state and saves them
    const { GET: loginGet } = await import("@/app/auth/login/route")
    const loginRes = await loginGet()
    expect(loginRes.status).toBe(302)
    const redirectLocation = new URL(loginRes.headers.get("location") ?? "")
    expect(redirectLocation.origin).toBe("https://auth.vigab.cc")
    expect(redirectLocation.searchParams.get("redirect_uri")).toBe(
      "https://vigab.cc/auth/openiddict"
    )
    expect(redirectLocation.searchParams.get("code_challenge")).toBe(
      "pkce-challenge-abc"
    )
    expect(redirectLocation.searchParams.get("code_challenge_method")).toBe(
      "S256"
    )
    expect(redirectLocation.searchParams.get("state")).toBe("random-state-xyz")
    expect(mockSessionStore.codeVerifier).toBe("pkce-verifier-123")
    expect(mockSessionStore.state).toBe("random-state-xyz")
    expect(mockSessionStore.save).toHaveBeenCalledTimes(1)

    // 2. /auth/openiddict exchanges code, merges ID token + userinfo claims, clears PKCE state
    authorizationCodeGrantMock.mockResolvedValue({
      access_token: "access-token-1",
      claims: () => ({
        sub: "user-ada-1",
        groups: ["vigab-cc"],
      }),
    })
    fetchUserInfoMock.mockResolvedValue({
      sub: "user-ada-1",
      name: "Ada Example",
      email: "ada@example.com",
      email_verified: true,
      groups: undefined, // should not shadow ID token groups
    })

    const { GET: callbackGet } = await import("@/app/auth/openiddict/route")
    const callbackReq = new NextRequest(
      "http://internal-proxy/auth/openiddict?code=auth-code-999&state=random-state-xyz"
    )
    const callbackRes = await callbackGet(callbackReq)
    expect(callbackRes.status).toBe(302)
    expect(callbackRes.headers.get("location")).toBe("https://vigab.cc/admin")

    // Verify redirect_uri independence from internal proxy host/protocol
    const passedCallbackUrl = authorizationCodeGrantMock.mock
      .calls[0]?.[1] as URL
    expect(passedCallbackUrl.origin).toBe("https://vigab.cc")
    expect(passedCallbackUrl.pathname).toBe("/auth/openiddict")
    expect(passedCallbackUrl.searchParams.get("code")).toBe("auth-code-999")

    expect(mockSessionStore.isLoggedIn).toBe(true)
    expect(mockSessionStore.codeVerifier).toBeUndefined()
    expect(mockSessionStore.state).toBeUndefined()
    expect(mockSessionStore.role).toBe("admin")
    expect(mockSessionStore.roles).toEqual(["admin"])
    expect(mockSessionStore.userInfo).toEqual({
      sub: "user-ada-1",
      name: "Ada Example",
      email: "ada@example.com",
      email_verified: true,
    })

    // 3. /session reflects logged-in state
    const { GET: sessionGet } = await import("@/app/session/route")
    const sessionRes = await sessionGet()
    expect(sessionRes.headers.get("cache-control")).toBe("private, no-store")
    expect(await sessionRes.json()).toEqual({
      isLoggedIn: true,
      userInfo: {
        sub: "user-ada-1",
        name: "Ada Example",
        email: "ada@example.com",
        email_verified: true,
      },
      role: "admin",
      roles: ["admin"],
    })

    // 4. /auth/logout clears session and redirects back to /admin
    const { GET: logoutGet } = await import("@/app/auth/logout/route")
    const logoutRes = await logoutGet()
    expect(logoutRes.status).toBe(302)
    expect(logoutRes.headers.get("location")).toBe("https://vigab.cc/admin")
    expect(mockSessionStore.isLoggedIn).toBe(false)
    expect(mockSessionStore.userInfo).toBeUndefined()
    expect(mockSessionStore.role).toBeUndefined()
  })

  it("keeps the existing session expiry when login routes are revisited", async () => {
    await importWithEnv({
      NODE_ENV: "production",
      DOMAIN: "vigab.cc",
      OIDC_URL: "https://auth.vigab.cc",
      OIDC_CLIENT_ID: "vigab-client",
      SESSION_SECRET: VALID_SECRET,
    })
    resetMockSession({ isLoggedIn: true, roles: ["admin"] })

    const { GET: loginGet } = await import("@/app/auth/login/route")
    const { GET: callbackGet } = await import("@/app/auth/openiddict/route")
    const login = await loginGet()
    const callback = await callbackGet(
      new NextRequest("https://vigab.cc/auth/openiddict")
    )

    expect(login.headers.get("location")).toBe("https://vigab.cc/admin")
    expect(callback.headers.get("location")).toBe("https://vigab.cc/admin")
    expect(mockSessionStore.save).not.toHaveBeenCalled()
    expect(discoveryMock).not.toHaveBeenCalled()
  })

  it("redirects safely to /admin?error=... when callback state is missing or token exchange fails", async () => {
    await importWithEnv({
      NODE_ENV: "production",
      DOMAIN: "vigab.cc",
      OIDC_URL: "https://auth.vigab.cc",
      OIDC_CLIENT_ID: "vigab-client",
      SESSION_SECRET: VALID_SECRET,
    })

    const { GET: callbackGet } = await import("@/app/auth/openiddict/route")

    // Missing session PKCE verifier/state
    const missingStateRes = await callbackGet(
      new NextRequest("https://vigab.cc/auth/openiddict?code=abc")
    )
    expect(missingStateRes.status).toBe(302)
    expect(missingStateRes.headers.get("location")).toBe(
      "https://vigab.cc/admin?error=invalid_state"
    )

    // Token grant throws (e.g. access_denied from a group restriction)
    resetMockSession({
      codeVerifier: "pkce-verifier-123",
      state: "random-state-xyz",
    })
    discoveryMock.mockResolvedValue({ serverMetadata: () => ({}) })
    authorizationCodeGrantMock.mockRejectedValue(new Error("access_denied"))
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    try {
      const failedRes = await callbackGet(
        new NextRequest(
          "https://vigab.cc/auth/openiddict?error=access_denied&state=random-state-xyz"
        )
      )
      expect(failedRes.status).toBe(302)
      expect(failedRes.headers.get("location")).toBe(
        "https://vigab.cc/admin?error=auth_failed"
      )
      expect(mockSessionStore.isLoggedIn).toBe(false)
      expect(mockSessionStore.codeVerifier).toBeUndefined()
      expect(mockSessionStore.state).toBeUndefined()
    } finally {
      errSpy.mockRestore()
    }
  })
})

describe("API and Server Actions authorization enforcement", () => {
  it("blocks anonymous callers (401) and insufficient roles (403) in authorizeApi, while allowing authorized roles", async () => {
    await importWithEnv({
      NODE_ENV: "production",
      DOMAIN: "vigab.cc",
      OIDC_URL: "https://auth.vigab.cc",
      OIDC_CLIENT_ID: "vigab-client",
      SESSION_SECRET: VALID_SECRET,
    })

    const { authorizeApi } = await import("./api-auth")
    const { canReadUrls, canWriteUrls } = await import("./auth")

    // Anonymous -> 401
    expect(await authorizeApi(canReadUrls)).toEqual({
      ok: false,
      response: { status: 401, body: { error: "Authentication required" } },
    })

    // Viewer -> can read (ok), cannot write (403)
    resetMockSession({
      isLoggedIn: true,
      role: "viewer",
      roles: ["viewer"],
      userInfo: { sub: "u1", name: "Viewer", email: "v@vigab.cc" },
    })
    expect((await authorizeApi(canReadUrls)).ok).toBe(true)
    expect(await authorizeApi(canWriteUrls)).toEqual({
      ok: false,
      response: {
        status: 403,
        body: { error: "Insufficient permissions for this operation" },
      },
    })

    // Bio-only -> cannot read or write URLs (403)
    resetMockSession({
      isLoggedIn: true,
      role: "bio",
      roles: ["bio"],
      userInfo: { sub: "u2", name: "Bio Editor", email: "b@vigab.cc" },
    })
    expect(await authorizeApi(canReadUrls)).toMatchObject({
      ok: false,
      response: { status: 403 },
    })

    // Urls role -> can read and write URLs
    resetMockSession({
      isLoggedIn: true,
      role: "urls",
      roles: ["urls"],
      userInfo: { sub: "u3", name: "URL Editor", email: "u@vigab.cc" },
    })
    expect((await authorizeApi(canReadUrls)).ok).toBe(true)
    expect((await authorizeApi(canWriteUrls)).ok).toBe(true)
  })

  it("rejects anonymous and read-only Server Actions before touching the database", async () => {
    await importWithEnv({
      NODE_ENV: "production",
      DOMAIN: "vigab.cc",
      OIDC_URL: "https://auth.vigab.cc",
      OIDC_CLIENT_ID: "vigab-client",
      SESSION_SECRET: VALID_SECRET,
    })

    const actions = await import("./actions")

    // Anonymous -> rejected
    expect(await actions.editUrlAction(1, { addTags: ["news"] })).toEqual({
      error: "Authentication required",
    })

    // Viewer -> rejected on mutations
    resetMockSession({
      isLoggedIn: true,
      role: "viewer",
      roles: ["viewer"],
      userInfo: { sub: "u1", name: "Viewer", email: "v@vigab.cc" },
    })
    const forbidden = { error: "You don't have permission to modify URLs" }
    expect(
      await actions.editUrlAction(1, { removeCodes: ["myalias"] })
    ).toEqual(forbidden)
    expect(await actions.deleteUrlAction("mycode")).toEqual(forbidden)
  })
})

describe("providers that differ from the usual", () => {
  const OIDC = {
    NODE_ENV: "production",
    DOMAIN: "links.example.com",
    OIDC_URL: "https://auth.example.com",
    OIDC_CLIENT_ID: "links",
    SESSION_SECRET: VALID_SECRET,
  }

  it("gives roles by email, in upper or lower case, only when verified", async () => {
    const auth = await importWithEnv({
      ROLES_CLAIM: "email",
      ROLE_ADMIN: "Ada@example.com",
      ROLE_BIO: "bob@example.com",
    })
    expect(
      auth.resolveRoles({ email: "ada@Example.com", email_verified: true })
    ).toEqual(["admin"])
    expect(
      auth.resolveRoles({ email: "bob@example.com", email_verified: true })
    ).toEqual(["bio"])
    expect(
      auth.resolveRoles({ email: "eve@example.com", email_verified: true })
    ).toEqual([])
    for (const email_verified of [false, undefined, "true"]) {
      expect(
        auth.resolveRoles({ email: "ada@example.com", email_verified })
      ).toEqual([])
    }
    // Groups are names, and those can differ only by case.
    const groups = await importWithEnv({ ROLE_ADMIN: "Admins" })
    expect(groups.resolveRoles({ groups: ["admins"] })).toEqual([])
  })

  it("reads roles from objects and from nested claims", async () => {
    const claim = "urn:zitadel:iam:org:project:roles"
    const zitadel = await importWithEnv({ ROLES_CLAIM: claim, ROLE_ADMIN: "a" })
    expect(
      zitadel.resolveRoles({ [claim]: { a: { 1: "example.com" } } })
    ).toEqual(["admin"])
    expect(zitadel.resolveRoles({ [claim]: { a: false } })).toEqual([])

    const keycloak = await importWithEnv({
      ROLES_CLAIM: "realm_access.roles",
      ROLE_ADMIN: "links-admin",
    })
    const roles = ["links-admin"]
    expect(keycloak.resolveRoles({ realm_access: { roles } })).toEqual([
      "admin",
    ])
    expect(keycloak.resolveRoles({ "realm_access.roles": roles })).toEqual([
      "admin",
    ])
    expect(keycloak.resolveRoles({ realm_access: "links-admin" })).toEqual([])
    // Never through what every object inherits.
    const odd = await importWithEnv({
      ROLES_CLAIM: "constructor.name",
      ROLE_ADMIN: "Object",
    })
    expect(odd.resolveRoles({})).toEqual([])
  })

  it("asks for groups only when they are used and the provider has them", async () => {
    const server = (scopes_supported?: string[]) =>
      ({ issuer: "https://auth.example.com", scopes_supported }) as never
    const usual = "openid profile email"
    const mapped = await importWithEnv({ ...OIDC, ROLE_ADMIN: "admins" })
    expect(mapped.getLoginScope(server(["openid", "groups"]))).toBe(
      `${usual} groups`
    )
    expect(mapped.getLoginScope(server(["openid"]))).toBe(usual)
    expect(mapped.getLoginScope(server())).toBe(usual)
    const listed = await importWithEnv({ ...OIDC, ALLOWED_EMAILS: "a@b.c" })
    expect(listed.getLoginScope(server(["groups"]))).toBe(usual)
    const chosen = await importWithEnv({
      ...OIDC,
      ROLE_ADMIN: "admins",
      OIDC_SCOPE: "openid",
    })
    expect(chosen.getLoginScope(server(["groups"]))).toBe("openid")
  })

  it.each([
    [undefined, undefined, "post"],
    [undefined, ["client_secret_basic"], "basic"],
    [undefined, ["client_secret_basic", "client_secret_post"], "post"],
    ["client_secret_basic", ["client_secret_post"], "basic"],
  ])(
    "with OIDC_CLIENT_AUTH=%s and %s sends the secret with %s",
    async (OIDC_CLIENT_AUTH, token_endpoint_auth_methods_supported, method) => {
      const auth = await importWithEnv({
        ...OIDC,
        OIDC_CLIENT_SECRET: "s",
        OIDC_CLIENT_AUTH,
      })
      usedClientAuth.length = 0
      await auth.getClientConfig()
      discoveryMock.mock.lastCall?.[3]({
        token_endpoint_auth_methods_supported,
      })
      expect(usedClientAuth).toEqual([`${method}:s`])
    }
  )

  it("enforces OIDC_REQUIRE_VERIFIED_EMAIL on non-email policies too", async () => {
    const claims = {
      sub: "sub-1",
      email: "ada@example.com",
      groups: ["admins"],
    }
    const policy = { ...OIDC, ROLE_ADMIN: "admins" }
    const usual = await importWithEnv(policy)
    expect(usual.resolveRoles({ ...claims, email_verified: false })).toEqual([
      "admin",
    ])

    const strict = await importWithEnv({
      ...policy,
      OIDC_REQUIRE_VERIFIED_EMAIL: "true",
    })
    for (const email_verified of [false, "false", "true", undefined, 1, null])
      expect(strict.resolveRoles({ ...claims, email_verified })).toEqual([])
    expect(strict.resolveRoles({ ...claims, email_verified: true })).toEqual([
      "admin",
    ])
    // Sessions from before the setting say nothing, so they end.
    const session = {
      roles: ["admin" as const],
      userInfo: { sub: "1", name: "Ada", email: claims.email },
    }
    expect(strict.getSessionRoles(session)).toEqual([])
    expect(
      strict.getSessionRoles({
        ...session,
        userInfo: { ...session.userInfo, email_verified: true },
      })
    ).toEqual(["admin"])
  })

  it("ends the session of the provider only with OIDC_LOGOUT", async () => {
    const signedIn = {
      isLoggedIn: true,
      roles: ["admin" as const],
      idToken: "the-id-token",
    }
    discoveryMock.mockResolvedValue({
      serverMetadata: () => ({ end_session_endpoint: "https://x" }),
    })
    const logout = async (vars: Record<string, string>) => {
      await importWithEnv({ ...OIDC, ...vars })
      resetMockSession(signedIn)
      const { GET } = await import("@/app/auth/logout/route")
      const location = (await GET()).headers.get("location") ?? ""
      expect(mockSessionStore.isLoggedIn).toBe(false)
      expect(mockSessionStore.idToken).toBeUndefined()
      return new URL(location)
    }
    expect((await logout({})).href).toBe("https://links.example.com/admin")
    const elsewhere = await logout({ OIDC_LOGOUT: "true" })
    expect(elsewhere.origin).toBe("https://auth.vigab.cc")
    expect(Object.fromEntries(elsewhere.searchParams)).toEqual({
      id_token_hint: "the-id-token",
      post_logout_redirect_uri: "https://links.example.com/admin",
    })
    // A provider that is down must not keep anybody signed in here.
    discoveryMock.mockRejectedValue(new Error("down"))
    const failed = vi.spyOn(console, "error").mockImplementation(() => {})
    expect((await logout({ OIDC_LOGOUT: "true" })).pathname).toBe("/admin")
    failed.mockRestore()
  })

  it("blocks cross-site logout CSRF on GET and POST", async () => {
    await importWithEnv({ ...OIDC, OIDC_LOGOUT: "true" })
    const { GET, POST } = await import("@/app/auth/logout/route")
    resetMockSession({
      isLoggedIn: true,
      roles: ["admin"],
      idToken: "the-id-token",
    })
    const crossGet = await GET(
      new Request("https://links.example.com/auth/logout", {
        headers: { "sec-fetch-site": "cross-site" },
      })
    )
    expect(crossGet.headers.get("location")).toBe(
      "https://links.example.com/admin"
    )
    expect(mockSessionStore.isLoggedIn).toBe(true)

    const crossPost = await POST(
      new Request("https://links.example.com/auth/logout", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      })
    )
    expect(crossPost.status).toBe(403)
    expect(mockSessionStore.isLoggedIn).toBe(true)

    const ownPost = await POST(
      new Request("https://links.example.com/auth/logout", {
        method: "POST",
        headers: {
          origin: "https://links.example.com",
          "sec-fetch-site": "same-origin",
        },
      })
    )
    expect(ownPost.status).toBe(303)
    expect(mockSessionStore.isLoggedIn).toBe(false)
  })

  it("does not split email claims on commas or spaces when ROLES_CLAIM=email", async () => {
    const auth = await importWithEnv({
      ...OIDC,
      ROLES_CLAIM: "email",
      ROLE_ADMIN: "owner@example.com",
    })
    expect(
      auth.resolveRoles({ email: "attacker@evil.com,owner@example.com" })
    ).toEqual([])
    expect(
      auth.resolveRoles({ email: "attacker@evil.com owner@example.com" })
    ).toEqual([])
    expect(
      auth.resolveRoles({ email: "OWNER@EXAMPLE.COM", email_verified: true })
    ).toEqual(["admin"])
  })

  it("handles a Zitadel role literally named permissions", async () => {
    const auth = await importWithEnv(OIDC)
    expect(
      auth.claimToRoleNames({
        permissions: { "1": "org" },
        admin: { "1": "org" },
      })
    ).toEqual(["permissions", "admin"])
  })
})

describe("whether the sign-in with a password is there", () => {
  const on = async (vars: Record<string, string>) =>
    (
      await importWithEnv({ SESSION_SECRET: VALID_SECRET, ...vars })
    ).isLocalSignInEnabled()

  it("is on by itself only where nothing speaks of a provider", async () => {
    expect(await on({})).toBe(true)
    for (const [name, value] of [
      ["OIDC_URL", "https://x.example.com"],
      ["OIDC_CLIENT_ID", "client"],
      ["OIDC_CLIENT_SECRET", "secret"],
      ["OIDC_SCOPE", "openid email"],
      ["OIDC_CLIENT_AUTH", "client_secret_basic"],
      ["OIDC_REQUIRE_VERIFIED_EMAIL", "true"],
      ["OIDC_LOGOUT", "true"],
      ["OIDC_REDIRECT_URI", "https://x.example.com/auth/openiddict"],
      ["ALLOWED_EMAILS", "a@example.com"],
      ["ALLOWED_SUBS", "sub-1"],
      ["ROLE_ADMIN", "admins"],
      ["ROLE_VIEWER", "viewers"],
    ])
      expect(await on({ [name]: value }), name).toBe(false)
  })

  it("follows LOCAL_SIGN_IN, but never without a real secret", async () => {
    expect(await on({ LOCAL_SIGN_IN: "false" })).toBe(false)
    expect(
      await on({ LOCAL_SIGN_IN: "true", OIDC_URL: "https://x.example.com" })
    ).toBe(true)
    expect(await on({ LOCAL_SIGN_IN: "true", SESSION_SECRET: "" })).toBe(false)
    expect(
      await on({ SESSION_SECRET: "replace-with-at-least-32-random-characters" })
    ).toBe(false)
  })
})
