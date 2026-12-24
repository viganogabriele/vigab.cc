import * as client from "openid-client"
import {
  getClientConfig,
  getLoginScope,
  getOIDCConfig,
  getSession,
  isOIDCConfigured,
} from "@/lib/auth"

export async function GET() {
  const config = getOIDCConfig()
  if (!config || !isOIDCConfigured()) {
    return new Response("Not Found", { status: 404 })
  }

  const session = await getSession()
  if (session.isLoggedIn) {
    return Response.redirect(config.postLoginRoute)
  }

  const codeVerifier = client.randomPKCECodeVerifier()
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier)
  const openIdClientConfig = await getClientConfig()
  const state = client.randomState()

  const redirectTo = client.buildAuthorizationUrl(openIdClientConfig, {
    redirect_uri: config.redirectUri,
    scope: getLoginScope(openIdClientConfig.serverMetadata()),
    code_challenge: codeChallenge,
    code_challenge_method: config.codeChallengeMethod,
    state,
  })

  session.codeVerifier = codeVerifier
  session.state = state
  await session.save()

  return Response.redirect(redirectTo.href)
}
