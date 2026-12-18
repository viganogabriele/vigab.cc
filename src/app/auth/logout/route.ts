import {
  defaultSession,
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
  session.isLoggedIn = defaultSession.isLoggedIn
  session.userInfo = defaultSession.userInfo
  session.role = defaultSession.role
  session.roles = defaultSession.roles
  session.codeVerifier = defaultSession.codeVerifier
  session.state = defaultSession.state
  await session.save()

  return Response.redirect(`${config.postLogoutRedirectUri}/admin`)
}
