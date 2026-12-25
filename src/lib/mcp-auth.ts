import { createRemoteJWKSet, jwtVerify } from "jose"
import * as client from "openid-client"
import { getClientConfig, getOIDCConfig, type Role, resolveRoles } from "./auth"
import { siteUrl } from "./site"

/** Resource URI of the MCP server: the `aud` its access tokens must carry. */
export const getMcpResource = () => `${siteUrl()}/api/mcp`

export const getMcpMetadataUrl = () =>
  `${siteUrl()}/.well-known/oauth-protected-resource/api/mcp`

/**
 * Scopes clients are told to request. The userinfo ones identify the user; the
 * IdP must define `mcp` as a permission of the MCP API.
 */
export const MCP_SCOPES = [
  "openid",
  "profile",
  "email",
  "groups",
  "offline_access",
  "mcp",
]

let cachedProvider: ReturnType<typeof discover> | undefined

async function discover() {
  const config = await getClientConfig()
  const { issuer, jwks_uri } = config.serverMetadata()
  if (!jwks_uri) throw new Error("The OIDC provider publishes no JWKS")
  return { config, issuer, keys: createRemoteJWKSet(new URL(jwks_uri)) }
}

function getProvider() {
  cachedProvider ??= discover().catch((error) => {
    cachedProvider = undefined
    throw error
  })
  return cachedProvider
}

export const isMcpEnabled = () => Boolean(getOIDCConfig())

/**
 * Roles of the user behind an access token, or `null` when the token is not a
 * valid one issued for this server. Roles come from the userinfo endpoint and
 * follow the same access policy as the dashboard sign-in.
 */
export async function getMcpRoles(token: string): Promise<Role[] | null> {
  const { config, issuer, keys } = await getProvider()
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: getMcpResource(),
      typ: "at+jwt",
      requiredClaims: ["sub", "exp"],
    })
    const claims = await client.fetchUserInfo(
      config,
      token,
      payload.sub as string
    )
    return resolveRoles(claims)
  } catch (error) {
    console.warn("Rejected MCP access token:", (error as Error).message)
    return null
  }
}
