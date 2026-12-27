import { getAuthContext, isSignInConfigured } from "@/lib/auth"

export async function GET() {
  const response = await sessionResponse()
  response.headers.set("Cache-Control", "private, no-store")
  return response
}

async function sessionResponse() {
  try {
    const ctx = await getAuthContext()
    if (!ctx.authenticated) {
      return Response.json({
        isLoggedIn: false,
        configured: isSignInConfigured(),
      })
    }
    return Response.json({
      isLoggedIn: true,
      userInfo: ctx.userInfo,
      role: ctx.role,
      roles: ctx.roles,
    })
  } catch {
    return Response.json({ error: "Failed to read session" }, { status: 500 })
  }
}
