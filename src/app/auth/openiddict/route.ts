import type { NextRequest } from "next/server"
import * as client from "openid-client"
import { env } from "@/env"
import {
  defaultSession,
  getAllowedEmails,
  getClientConfig,
  getOIDCConfig,
  getRolesConfig,
  getSession,
  isAccessPolicyConfigured,
  isOIDCConfigured,
  resolveRole,
  resolveRoles,
} from "@/lib/auth"

function pickNonEmptyString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim()
    }
  }
  return ""
}

function stripUndefined(
  record: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined) {
      out[key] = value
    }
  }
  return out
}

export async function GET(request: NextRequest) {
  const config = getOIDCConfig()
  if (!config || !isOIDCConfigured()) {
    return new Response("Not Found", { status: 404 })
  }

  const session = await getSession()
  if (session.isLoggedIn) {
    return Response.redirect(config.postLoginRoute)
  }

  const codeVerifier = session.codeVerifier
  const expectedState = session.state

  if (!codeVerifier || !expectedState) {
    return Response.redirect(`${config.postLoginRoute}?error=invalid_state`)
  }

  try {
    const openIdClientConfig = await getClientConfig()
    // Build the callback URL from the configured redirect URI so proxy headers
    // (Vercel, Cloudflare, Traefik) cannot cause a redirect_uri mismatch.
    const currentUrl = new URL(config.redirectUri)
    currentUrl.search = request.nextUrl.search

    const tokenSet = await client.authorizationCodeGrant(
      openIdClientConfig,
      currentUrl,
      {
        pkceCodeVerifier: codeVerifier,
        expectedState,
      }
    )

    const claims = tokenSet.claims()
    if (!claims) {
      throw new Error("Token response is missing ID token claims")
    }

    let userinfo: Record<string, unknown> = {}
    if (
      tokenSet.access_token &&
      openIdClientConfig.serverMetadata().userinfo_endpoint
    ) {
      userinfo = await client.fetchUserInfo(
        openIdClientConfig,
        tokenSet.access_token,
        claims.sub
      )
    }

    // Claims (e.g. groups/roles) may arrive in the ID token, userinfo, or both.
    const mergedClaims: Record<string, unknown> = {
      ...stripUndefined(claims),
      ...stripUndefined(userinfo),
    }

    // Never inherit verification from a different source than the address.
    const source = userinfo.email !== undefined ? userinfo : claims
    const email = pickNonEmptyString(source.email)
    const email_verified = source.email_verified === true
    mergedClaims.email = email
    mergedClaims.email_verified = email_verified

    const sub = pickNonEmptyString(userinfo.sub, claims.sub)
    if (!sub) {
      throw new Error("OIDC response is missing subject identifier")
    }

    Object.assign(session, defaultSession)
    session.isLoggedIn = true
    if (env.OIDC_LOGOUT === "true" && (tokenSet.id_token?.length ?? 0) < 1800)
      // A cookie holds 4 KB. Without the token the provider may ask first.
      session.idToken = tokenSet.id_token
    session.userInfo = {
      sub,
      name: pickNonEmptyString(
        userinfo.given_name,
        userinfo.name,
        userinfo.preferred_username,
        claims.given_name,
        claims.name,
        claims.preferred_username,
        userinfo.email,
        claims.email
      ),
      email,
      email_verified,
    }
    session.roles = resolveRoles(mergedClaims)
    session.role = resolveRole(mergedClaims) ?? undefined
    if (!isAccessPolicyConfigured()) {
      console.warn(
        "Sign-in granted no role: set ALLOWED_EMAILS, ALLOWED_SUBS and/or ROLE_* to allow access"
      )
    }

    if (
      !email_verified &&
      (getAllowedEmails() ||
        getRolesConfig()?.claim === "email" ||
        env.OIDC_REQUIRE_VERIFIED_EMAIL === "true")
    )
      console.warn(
        "The provider did not return boolean email_verified=true for this email, so it gets no role. Configure the provider to verify emails or use ALLOWED_SUBS / group roles."
      )

    await session.save()
    return Response.redirect(config.postLoginRoute)
  } catch (error) {
    console.error(
      "OIDC callback failed:",
      error instanceof Error ? error.message : "Unknown error"
    )
    session.codeVerifier = undefined
    session.state = undefined
    await session.save()
    return Response.redirect(`${config.postLoginRoute}?error=auth_failed`)
  }
}
