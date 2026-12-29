import * as client from "openid-client"
import {
  getClientConfig,
  getOIDCConfig,
  getSession,
  isOIDCConfigured,
} from "@/lib/auth"

const NO_STORE = { "Cache-Control": "private, no-store" }

function redirectNoStore(location: string) {
  return new Response(null, {
    status: 302,
    headers: { ...NO_STORE, Location: new URL(location).href },
  })
}

export async function GET() {
  const config = getOIDCConfig()
  if (!config || !isOIDCConfigured()) {
    return new Response("Not Found", { status: 404, headers: NO_STORE })
  }

  const session = await getSession()
  if (session.isLoggedIn) {
    return redirectNoStore(config.postLoginRoute)
  }

  const codeVerifier = client.randomPKCECodeVerifier()
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier)
  const openIdClientConfig = await getClientConfig()
  const state = client.randomState()

  const redirectTo = client.buildAuthorizationUrl(openIdClientConfig, {
    redirect_uri: config.redirectUri,
    scope: config.scope,
    code_challenge: codeChallenge,
    code_challenge_method: config.codeChallengeMethod,
    state,
  })

  session.codeVerifier = codeVerifier
  session.state = state
  await session.save()

  return redirectNoStore(redirectTo.href)
}
