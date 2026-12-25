import * as client from "openid-client"
import { env } from "@/env"
import {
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

function isSameOriginPost(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site")
  if (fetchSite) return fetchSite === "same-origin"
  const origin = request.headers.get("origin")
  return origin !== null && origin === siteUrl()
}

async function performLogout(status: 302 | 303): Promise<Response> {
  const session = await getSession()
  const { idToken, local, isLoggedIn } = session
  session.destroy()

  const elsewhere =
    isLoggedIn && local === undefined ? await providerLogout(idToken) : null
  return Response.redirect(elsewhere?.href ?? `${siteUrl()}/admin`, status)
}

export async function POST(request: Request) {
  if (!isSignInConfigured()) return new Response("Not Found", { status: 404 })
  if (!isSameOriginPost(request))
    return new Response("Forbidden", { status: 403 })
  return performLogout(303)
}

export async function GET(request?: Request) {
  if (!isSignInConfigured()) return new Response("Not Found", { status: 404 })
  // Block cross-site GET navigations (especially with OIDC_LOGOUT=true).
  const fetchSite = request?.headers.get("sec-fetch-site")
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return Response.redirect(`${siteUrl()}/admin`, 302)
  }
  return performLogout(302)
}
