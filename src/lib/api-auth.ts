import { type AuthContext, type Grant, getAuthContext } from "@/lib/auth"

export type DeniedResponse = {
  status: 401 | 403
  body: { error: string }
}

export type ApiAuthResult =
  | { ok: true; caller: Extract<AuthContext, { authenticated: true }> }
  | { ok: false; response: DeniedResponse }

export const UNAUTHENTICATED_RESPONSE: DeniedResponse = {
  status: 401,
  body: { error: "Authentication required" },
}

export const FORBIDDEN_RESPONSE: DeniedResponse = {
  status: 403,
  body: { error: "Insufficient permissions for this operation" },
}

/**
 * Verifies the caller has an authenticated session and passes `check`.
 * Fails closed (`401`) when unauthenticated or when no sign-in is configured.
 */
export async function authorizeApi(
  check: (roles: readonly Grant[]) => boolean
): Promise<ApiAuthResult> {
  const ctx = await getAuthContext()
  if (!ctx.authenticated) {
    return { ok: false, response: UNAUTHENTICATED_RESPONSE }
  }
  if (!check(ctx.roles)) {
    return { ok: false, response: FORBIDDEN_RESPONSE }
  }
  return { ok: true, caller: ctx }
}
