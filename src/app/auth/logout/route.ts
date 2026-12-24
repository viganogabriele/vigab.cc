import * as client from "openid-client"
import { env } from "@/env"
import {
  defaultSession,
  getClientConfig,
  getOIDCConfig,
  getSession,
  isSignInConfigured,
} from "@/lib/auth"
import { siteUrl } from "@/lib/site"

/** Where the provider ends its own session, if the site asks for that. */
async function providerLogout(idToken: string | undefined) {
  const config = getOIDCConfig()
  if (!config || env.OIDC_LOGOUT !== "true") return null
  try {
    const provider = await getClientConfig()
    if (!provider.serverMetadata().end_session_endpoint) return null
    return client.buildEndSessionUrl(provider, {
      post_logout_redirect_uri: config.postLogoutRedirectUri,
      ...(idToken && { id_token_hint: idToken }),
    })
  } catch (error) {
    console.error(
      "The session of the provider was not ended:",
      error instanceof Error ? error.message : error
    )
    return null
  }
}

export async function GET() {
  if (!isSignInConfigured()) return new Response("Not Found", { status: 404 })

  const session = await getSession()
  const { idToken, local, isLoggedIn } = session
  Object.assign(session, defaultSession)
  await session.save()

  const elsewhere =
    isLoggedIn && local === undefined ? await providerLogout(idToken) : null
  return Response.redirect(elsewhere?.href ?? `${siteUrl()}/admin`)
}
