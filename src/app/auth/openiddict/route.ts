import type { NextRequest } from "next/server"
import * as client from "openid-client"
import { env } from "@/env"
import {
  defaultSession,
  getAllowedEmails,
  getClientConfig,
  getOIDCConfig,
  getSession,
  isAccessPolicyConfigured,
  isEmailVerified,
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

    const sub = pickNonEmptyString(userinfo.sub, claims.sub)
    if (!sub) {
      throw new Error("OIDC response is missing subject identifier")
    }

    Object.assign(session, defaultSession)
    session.isLoggedIn = true
    session.emailVerified = isEmailVerified(mergedClaims)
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
      email: pickNonEmptyString(userinfo.email, claims.email),
    }
    session.roles = resolveRoles(mergedClaims)
    session.role = resolveRole(mergedClaims) ?? undefined
    if (!isAccessPolicyConfigured()) {
      console.warn(
        "Sign-in granted no role: set ALLOWED_EMAILS, ALLOWED_SUBS and/or ROLE_* to allow access"
      )
    }

    if (
      !session.emailVerified &&
      (getAllowedEmails() || env.ROLES_CLAIM === "email")
    )
      console.warn(
        env.OIDC_REQUIRE_VERIFIED_EMAIL === "true"
          ? "The provider did not say that the email of this account is verified, so it gets no role (OIDC_REQUIRE_VERIFIED_EMAIL)"
          : "The provider did not say that the email of this account is verified. If people can choose their own email there, set OIDC_REQUIRE_VERIFIED_EMAIL=true or use ALLOWED_SUBS"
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
