import {
  getIronSession,
  type IronSession,
  type SessionOptions,
} from "iron-session"
import { cookies } from "next/headers"
import * as client from "openid-client"
import { env } from "@/env"
import { verifiedCaller } from "./internal-caller"
import { localAccount } from "./local-account"
import { isPlaceholderSecret } from "./placeholder-secret"
import { isPlainHttp, siteUrl } from "./site"
import type { ApiScope } from "./validations"

const DEFAULT_SCOPE = "openid profile email"
const DEFAULT_ROLES_CLAIM = "groups"
const DEFAULT_SESSION_TTL_DAYS = 1
const MIN_SESSION_SECRET_LENGTH = 32
/** The one before the project had other users was `vigab_cc_session`. */
export const SESSION_COOKIE = "links_session"

/**
 * Local development bypass. Strictly requires BOTH `NODE_ENV === "development"`
 * and `ALLOW_ANONYMOUS_LOCAL_ADMIN === "true"`. Never active in production.
 */
export function isAnonymousLocalAdminAllowed(): boolean {
  return (
    process.env.NODE_ENV === "development" &&
    process.env.ALLOW_ANONYMOUS_LOCAL_ADMIN === "true"
  )
}

export function isSessionSecretConfigured(): boolean {
  return (
    typeof env.SESSION_SECRET === "string" &&
    env.SESSION_SECRET.length >= MIN_SESSION_SECRET_LENGTH &&
    !isPlaceholderSecret(env.SESSION_SECRET)
  )
}

export interface OIDCConfig {
  url: string
  audience: string
  clientId: string
  clientSecret?: string
  scope: string
  redirectUri: string
  postLogoutRedirectUri: string
  responseType: "code"
  grantType: "authorization_code"
  postLoginRoute: string
  codeChallengeMethod: "S256"
}

/**
 * Returns the runtime OIDC client configuration when `OIDC_URL` and
 * `OIDC_CLIENT_ID` are set. Supports both public PKCE clients (no
 * `OIDC_CLIENT_SECRET`) and confidential PKCE clients (`OIDC_CLIENT_SECRET` set).
 */
export function getOIDCConfig(): OIDCConfig | undefined {
  if (!env.OIDC_URL || !env.OIDC_CLIENT_ID) {
    return undefined
  }
  const appUrl = siteUrl()
  return {
    url: env.OIDC_URL,
    audience: env.OIDC_URL,
    clientId: env.OIDC_CLIENT_ID,
    clientSecret: env.OIDC_CLIENT_SECRET || undefined,
    scope: env.OIDC_SCOPE || DEFAULT_SCOPE,
    redirectUri: env.OIDC_REDIRECT_URI || `${appUrl}/auth/openiddict`,
    postLogoutRedirectUri: `${appUrl}/admin`,
    responseType: "code",
    grantType: "authorization_code",
    postLoginRoute: `${appUrl}/admin`,
    codeChallengeMethod: "S256",
  }
}

export function isOIDCConfigured(): boolean {
  return Boolean(getOIDCConfig()) && isSessionSecretConfigured()
}

/**
 * Whether the admin can sign in with a password. Without `LOCAL_SIGN_IN` it is
 * on only where nothing says that a provider is meant to be used, so a site
 * with one never shows a second way in, not even when part of its settings is
 * missing, as in a preview deployment.
 */
export function isLocalSignInEnabled(): boolean {
  if (!isSessionSecretConfigured()) return false
  if (env.LOCAL_SIGN_IN) return env.LOCAL_SIGN_IN === "true"
  return ![
    env.OIDC_URL,
    env.OIDC_CLIENT_ID,
    env.OIDC_CLIENT_SECRET,
    env.OIDC_SCOPE,
    env.OIDC_CLIENT_AUTH,
    env.OIDC_REQUIRE_VERIFIED_EMAIL,
    env.OIDC_LOGOUT,
    env.OIDC_REDIRECT_URI,
    env.ALLOWED_EMAILS,
    env.ALLOWED_SUBS,
    env.ROLE_ADMIN,
    env.ROLE_URLS,
    env.ROLE_BIO,
    env.ROLE_VIEWER,
  ].some(Boolean)
}

/** Without any way to sign in, the dashboard and the API stay closed. */
export const isSignInConfigured = () =>
  isOIDCConfigured() || isLocalSignInEnabled()

/**
 * Authentication is always enforced, also when nothing is configured, unless
 * the explicit development-only `ALLOW_ANONYMOUS_LOCAL_ADMIN=true` is active.
 */
export function isAuthEnabled(): boolean {
  return !isAnonymousLocalAdminAllowed()
}

/**
 * Internal roles ready for both URL management and the upcoming Bio Pages /
 * Linktree module:
 * - `admin`: full read/write access to both short URLs and Bio Pages
 * - `urls`: read/write access to short URLs
 * - `bio`: read/write access to Bio Pages only
 * - `viewer`: read-only access across modules
 */
export type Role = "admin" | "urls" | "bio" | "viewer"

export type Permission = ApiScope | "tokens:manage"

/** Sessions hold roles; API tokens hold single permissions. */
export type Grant = Role | Permission

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  admin: ["urls:read", "urls:write", "bio:read", "bio:write", "tokens:manage"],
  urls: ["urls:read", "urls:write"],
  bio: ["bio:read", "bio:write"],
  viewer: ["urls:read", "bio:read"],
}

export interface RolesConfig {
  claim: string
  admin: string[]
  urls: string[]
  bio: string[]
  viewer: string[]
}

function parseConfiguredValues(raw: string | undefined): string[] {
  if (!raw) return []
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
}

/**
 * Returns the active OIDC claim -> role mapping when at least one `ROLE_*`
 * variable is configured. When none are set, returns `undefined`: users that
 * match `ALLOWED_EMAILS` / `ALLOWED_SUBS` receive `admin`, others get no role.
 */
export function getRolesConfig(): RolesConfig | undefined {
  const admin = parseConfiguredValues(env.ROLE_ADMIN)
  const urls = parseConfiguredValues(env.ROLE_URLS)
  const bio = parseConfiguredValues(env.ROLE_BIO)
  const viewer = parseConfiguredValues(env.ROLE_VIEWER)

  if (
    admin.length === 0 &&
    urls.length === 0 &&
    bio.length === 0 &&
    viewer.length === 0
  ) {
    return undefined
  }

  return {
    claim: env.ROLES_CLAIM || DEFAULT_ROLES_CLAIM,
    admin,
    urls,
    bio,
    viewer,
  }
}

export function isRoleMappingEnabled(): boolean {
  return Boolean(getRolesConfig())
}

/** Lower-cased `ALLOWED_EMAILS` entries, or `undefined` when unset. */
export function getAllowedEmails(): ReadonlySet<string> | undefined {
  const emails = parseConfiguredValues(env.ALLOWED_EMAILS).map((email) =>
    email.toLowerCase()
  )
  return emails.length > 0 ? new Set(emails) : undefined
}

/** `ALLOWED_SUBS` entries (case-sensitive), or `undefined` when unset. */
export function getAllowedSubs(): ReadonlySet<string> | undefined {
  const subs = parseConfiguredValues(env.ALLOWED_SUBS)
  return subs.length > 0 ? new Set(subs) : undefined
}

/**
 * True when at least one access rule is configured. Without `ALLOWED_EMAILS`,
 * `ALLOWED_SUBS` or `ROLE_*`, signing in grants no role at all (fail closed).
 */
export function isAccessPolicyConfigured(): boolean {
  return Boolean(getAllowedEmails() || getAllowedSubs() || getRolesConfig())
}

type Identity = { email?: unknown; sub?: unknown; email_verified?: unknown }

/** Some providers send it as text. Missing means that they did not say so. */
export const isEmailVerified = ({ email_verified }: Identity) =>
  email_verified === true || email_verified === "true"

function emailFromClaims(claims: Identity): string {
  return typeof claims.email === "string"
    ? claims.email.trim().toLowerCase()
    : ""
}

/** Whether every allowlist that is set contains this user. */
function isAllowedIdentity(identity: Identity): boolean {
  if (env.OIDC_REQUIRE_VERIFIED_EMAIL === "true" && !isEmailVerified(identity))
    return false
  const emails = getAllowedEmails()
  if (emails && !emails.has(emailFromClaims(identity))) return false
  const subs = getAllowedSubs()
  return (
    !subs || (typeof identity.sub === "string" && subs.has(identity.sub.trim()))
  )
}

export interface SessionUserInfo {
  sub: string
  name: string
  email: string
}

export interface SessionData {
  isLoggedIn: boolean
  codeVerifier?: string
  state?: string
  role?: Role
  roles?: Role[]
  userInfo?: SessionUserInfo
  /** What the provider said about the email, for OIDC_REQUIRE_VERIFIED_EMAIL. */
  emailVerified?: boolean
  /** Only with OIDC_LOGOUT: tells the provider which session to end. */
  idToken?: string
  /**
   * Set only by a sign-in with the password: the key of the account at that
   * moment. A new password changes it, and then the session is over.
   */
  local?: string
}

export const defaultSession: SessionData = {
  isLoggedIn: false,
  codeVerifier: undefined,
  state: undefined,
  role: undefined,
  roles: undefined,
  userInfo: undefined,
  emailVerified: undefined,
  idToken: undefined,
  local: undefined,
}

export function getSessionOptions(): SessionOptions {
  if (!isSessionSecretConfigured() || !env.SESSION_SECRET) {
    throw new Error(
      `SESSION_SECRET must be a random value of at least ${MIN_SESSION_SECRET_LENGTH} characters, not the example one`
    )
  }
  const ttlDays = Number(env.SESSION_TTL_DAYS) || DEFAULT_SESSION_TTL_DAYS
  return {
    password: env.SESSION_SECRET,
    cookieName: SESSION_COOKIE,
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      // Over plain HTTP the browser would throw a Secure cookie away.
      secure: process.env.NODE_ENV === "production" && !isPlainHttp(),
      path: "/",
    },
    ttl: ttlDays * 24 * 60 * 60,
  }
}

export async function getSession(): Promise<IronSession<SessionData>> {
  const cookiesList = await cookies()
  const session = await getIronSession<SessionData>(
    cookiesList,
    getSessionOptions()
  )
  if (!session.isLoggedIn || !(await isStillValid(session))) {
    const { codeVerifier, state } = session
    // A sign-in that is under way goes on.
    Object.assign(session, defaultSession, { codeVerifier, state })
  }
  return session
}

/** A session ends with the way of signing in that opened it. */
async function isStillValid({
  local,
}: Pick<SessionData, "local">): Promise<boolean> {
  if (local === undefined) return isOIDCConfigured()
  return isLocalSignInEnabled() && localAccount.isCurrentSession(local)
}

/** Open the session of the account with a password, which is always admin. */
export async function startLocalSession(
  session: IronSession<SessionData>,
  { username, sessionKey }: { username: string; sessionKey: string }
): Promise<void> {
  Object.assign(session, defaultSession, {
    isLoggedIn: true,
    local: sessionKey,
    role: "admin",
    roles: ["admin"],
    userInfo: { sub: "local", name: username, email: "" },
  } satisfies SessionData)
  await session.save()
}

/** How this provider wants the client secret, unless `OIDC_CLIENT_AUTH` says. */
function clientAuth(secret: string): client.ClientAuth {
  const basic = client.ClientSecretBasic(secret)
  const post = client.ClientSecretPost(secret)
  return (server, ...rest) => {
    const accepted = server.token_endpoint_auth_methods_supported
    const onlyBasic =
      accepted?.includes("client_secret_basic") &&
      !accepted.includes("client_secret_post")
    const method =
      env.OIDC_CLIENT_AUTH ??
      (onlyBasic ? "client_secret_basic" : "client_secret_post")
    return (method === "client_secret_basic" ? basic : post)(server, ...rest)
  }
}

/**
 * The scopes to ask for. Roles read from `groups` need the scope of the same
 * name on most providers, but asking one that does not know it can fail.
 */
export function getLoginScope(server: client.ServerMetadata): string {
  if (env.OIDC_SCOPE) return env.OIDC_SCOPE
  const wantsGroups =
    getRolesConfig()?.claim === DEFAULT_ROLES_CLAIM &&
    server.scopes_supported?.includes("groups")
  return wantsGroups ? `${DEFAULT_SCOPE} groups` : DEFAULT_SCOPE
}

export async function getClientConfig(): Promise<client.Configuration> {
  const config = getOIDCConfig()
  if (!config) {
    throw new Error("OIDC is not configured")
  }
  const issuerUrl = new URL(config.url)
  const options: client.DiscoveryRequestOptions | undefined =
    process.env.NODE_ENV === "development" && issuerUrl.protocol === "http:"
      ? { execute: [client.allowInsecureRequests] }
      : undefined

  return await client.discovery(
    issuerUrl,
    config.clientId,
    config.clientSecret,
    config.clientSecret ? clientAuth(config.clientSecret) : undefined,
    options
  )
}

/**
 * Normalizes a claim value into flat role/group names. Supports:
 * - string arrays (the usual `groups` and `roles`)
 * - space- or comma-separated strings
 * - objects with a `permissions` property
 * - arrays of group objects carrying `name` or `slug`
 * - objects whose keys are the roles, each with an object (Zitadel)
 */
export function claimToRoleNames(value: unknown): string[] {
  if (Array.isArray(value)) {
    const out: string[] = []
    for (const entry of value) {
      if (typeof entry === "string") {
        const trimmed = entry.trim()
        if (trimmed) out.push(trimmed)
      } else if (typeof entry === "object" && entry !== null) {
        if ("name" in entry && typeof entry.name === "string" && entry.name) {
          out.push(entry.name.trim())
        } else if (
          "slug" in entry &&
          typeof entry.slug === "string" &&
          entry.slug
        ) {
          out.push(entry.slug.trim())
        }
      }
    }
    return out
  }
  if (typeof value === "string") {
    return value.split(/[\s,]+/).filter(Boolean)
  }
  if (isRecord(value)) {
    if (
      "permissions" in value &&
      (Array.isArray(value.permissions) ||
        typeof value.permissions === "string")
    ) {
      return claimToRoleNames(value.permissions)
    }
    return Object.keys(value).filter((role) => isRecord(value[role]))
  }
  return []
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * A claim by its name, which can be an address with dots; else by its path, as
 * in `realm_access.roles` of Keycloak.
 */
function readClaim(claims: Record<string, unknown>, name: string): unknown {
  if (Object.hasOwn(claims, name)) return claims[name]
  return name
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined,
      claims
    )
}

/**
 * Resolves all internal roles matched by a user's OIDC claims.
 * - `ALLOWED_EMAILS`, when set, must contain the user's email for any role.
 * - `ALLOWED_SUBS`, when set, must contain the user's `sub` for any role.
 * - Without `ROLE_*` mapping, users on the allowlists receive `["admin"]`.
 * - With none configured, nobody receives a role (fail closed): an IdP
 *   that lets other accounts authenticate must never grant admin by default.
 */
export function resolveRoles(claims: Record<string, unknown>): Role[] {
  if (!isAllowedIdentity(claims)) {
    return []
  }
  const config = getRolesConfig()
  if (!config) {
    return isAccessPolicyConfigured() ? ["admin"] : []
  }
  // Emails are a single address, case-insensitive; names of groups may not be.
  const comparable = (name: string) =>
    config.claim === "email" ? name.toLowerCase() : name
  const claimValues =
    config.claim === "email"
      ? new Set([emailFromClaims(claims)].filter(Boolean))
      : new Set(
          claimToRoleNames(readClaim(claims, config.claim)).map(comparable)
        )
  const matchesAny = (targets: string[]) =>
    targets.some((target) => claimValues.has(comparable(target)))

  const matched: Role[] = []
  if (matchesAny(config.admin)) matched.push("admin")
  if (matchesAny(config.urls)) matched.push("urls")
  if (matchesAny(config.bio)) matched.push("bio")
  if (matchesAny(config.viewer)) matched.push("viewer")
  return matched
}

/**
 * Resolves a primary `Role` from OIDC claims (or `null` if role mapping is
 * active and no configured role matches). A user holding both `urls` and `bio`
 * roles is promoted to `admin`.
 */
export function resolveRole(claims: Record<string, unknown>): Role | null {
  const roles = resolveRoles(claims)
  if (roles.includes("admin")) return "admin"
  if (roles.includes("urls") && roles.includes("bio")) return "admin"
  return roles[0] ?? null
}

type RoleInput = Grant | readonly Grant[] | null | undefined

const isRole = (grant: Grant): grant is Role =>
  Object.hasOwn(ROLE_PERMISSIONS, grant)

function normalizeRoleInput(input: RoleInput): readonly Grant[] {
  if (!input) return []
  if (typeof input === "string") return [input]
  return input
}

export function resolvePermissions(input: RoleInput): Set<Permission> {
  const perms = new Set<Permission>()
  for (const grant of normalizeRoleInput(input)) {
    for (const perm of isRole(grant) ? ROLE_PERMISSIONS[grant] : [grant]) {
      perms.add(perm)
    }
  }
  return perms
}

export function hasPermission(
  input: RoleInput,
  permission: Permission
): boolean {
  return resolvePermissions(input).has(permission)
}

export function canReadUrls(input: RoleInput): boolean {
  return hasPermission(input, "urls:read")
}

export function canWriteUrls(input: RoleInput): boolean {
  return hasPermission(input, "urls:write")
}

export function canReadBio(input: RoleInput): boolean {
  return hasPermission(input, "bio:read")
}

export function canWriteBio(input: RoleInput): boolean {
  return hasPermission(input, "bio:write")
}

/** Admins only, so a token can never create or revoke tokens. */
export function canManageTokens(input: RoleInput): boolean {
  return hasPermission(input, "tokens:manage")
}

/** The same as `canReadUrls`. */
export const canRead = canReadUrls

/** The same as `canWriteUrls`. */
export const canWrite = canWriteUrls

/**
 * Roles stored at sign-in. Users removed from `ALLOWED_EMAILS` or
 * `ALLOWED_SUBS` since then have none, even if their cookie is still valid.
 */
export function getSessionRoles(
  session: Pick<
    SessionData,
    "role" | "roles" | "userInfo" | "emailVerified" | "local"
  >
): Role[] {
  // The lists are about the accounts of the provider.
  if (
    session.local === undefined &&
    !isAllowedIdentity({
      ...session.userInfo,
      email_verified: session.emailVerified,
    })
  )
    return []
  if (session.roles && session.roles.length > 0) return [...session.roles]
  if (session.role) return [session.role]
  return []
}

export type AuthContext =
  | {
      authenticated: true
      userInfo?: SessionUserInfo
      role: Role | null
      roles: readonly Grant[]
    }
  | {
      authenticated: false
      reason: "unauthenticated" | "misconfigured"
    }

/**
 * Inspects the current request's authentication state. Fails closed whenever
 * `SESSION_SECRET` or a way to sign in is missing outside local anonymous development mode.
 */
export async function getAuthContext(): Promise<AuthContext> {
  const grants = verifiedCaller.getStore()
  if (grants) {
    return {
      authenticated: true,
      role: grants.find(isRole) ?? null,
      roles: grants,
    }
  }

  if (isAnonymousLocalAdminAllowed()) {
    return {
      authenticated: true,
      role: "admin",
      roles: ["admin"],
    }
  }

  if (!isSignInConfigured()) {
    return {
      authenticated: false,
      reason: "misconfigured",
    }
  }

  const session = await getSession()
  if (!session.isLoggedIn || !session.userInfo) {
    return {
      authenticated: false,
      reason: "unauthenticated",
    }
  }

  const roles = getSessionRoles(session)
  const role =
    roles.length === 0
      ? null
      : (session.role ??
        (roles.includes("admin") ||
        (roles.includes("urls") && roles.includes("bio"))
          ? "admin"
          : roles[0]))

  return {
    authenticated: true,
    userInfo: session.userInfo,
    role,
    roles,
  }
}

export async function getRoles(): Promise<readonly Grant[]> {
  const ctx = await getAuthContext()
  return ctx.authenticated ? ctx.roles : []
}

export async function getRole(): Promise<Role | null> {
  const ctx = await getAuthContext()
  return ctx.authenticated ? ctx.role : null
}
