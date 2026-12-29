import {
  defaultSession,
  getOIDCConfig,
  getSession,
  isOIDCConfigured,
} from "@/lib/auth"

const NO_STORE = { "Cache-Control": "private, no-store" }

export async function GET() {
  const config = getOIDCConfig()
  if (!config || !isOIDCConfigured()) {
    return new Response("Not Found", { status: 404, headers: NO_STORE })
  }

  const session = await getSession()
  session.isLoggedIn = defaultSession.isLoggedIn
  session.userInfo = defaultSession.userInfo
  session.role = defaultSession.role
  session.roles = defaultSession.roles
  session.codeVerifier = defaultSession.codeVerifier
  session.state = defaultSession.state
  await session.save()

  return new Response(null, {
    status: 302,
    headers: {
      ...NO_STORE,
      Location: new URL(`${config.postLogoutRedirectUri}/admin`).href,
    },
  })
}
