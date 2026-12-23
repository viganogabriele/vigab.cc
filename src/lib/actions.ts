"use server"

import { z } from "zod"
import { actor, actorName } from "./actor"
import {
  type AuthContext,
  canReadUrls,
  canWriteBio,
  canWriteUrls,
  getAuthContext,
} from "./auth"
import { revalidateBio } from "./bio-cache"
import { BioError } from "./bio-service"
import { notifyDeleted, notifyUpdated } from "./link-events"
import { revalidateUrlCodes } from "./url-cache"
import { expectedLinkError, urlService } from "./url-service"
import {
  type EditUrlInput,
  editUrlSchema,
  shortCodeValidator,
} from "./validations"

const UNAUTHENTICATED_ERROR = "Authentication required"
const FORBIDDEN_WRITE_ERROR = "You don't have permission to modify URLs"
const FORBIDDEN_READ_ERROR = "You don't have permission to view URLs"

function getWriteAuthError(ctx: AuthContext): string | null {
  if (!ctx.authenticated) return UNAUTHENTICATED_ERROR
  if (!canWriteUrls(ctx.roles)) return FORBIDDEN_WRITE_ERROR
  return null
}

async function assertCanReadUrls(): Promise<void> {
  const ctx = await getAuthContext()
  if (!ctx.authenticated) throw new Error(UNAUTHENTICATED_ERROR)
  if (!canReadUrls(ctx.roles)) throw new Error(FORBIDDEN_READ_ERROR)
}

export async function deleteUrlAction(
  shortCode: string
): Promise<{ error: string | null }> {
  const auth = await getAuthContext()
  const authError = getWriteAuthError(auth)
  if (authError) return { error: authError }
  const code = shortCodeValidator.safeParse(shortCode)
  if (!code.success) return { error: code.error.issues[0].message }
  try {
    return await actor.run(actorName(auth), async () => {
      const deletedCodes = await urlService.deleteUrlWithCodes(code.data)
      if (!deletedCodes) return { error: "URL not found" }
      revalidateUrlCodes(deletedCodes)
      notifyDeleted([code.data])
      return { error: null }
    })
  } catch (error) {
    if (error instanceof BioError && error.status === 409)
      return { error: error.message }
    throw error
  }
}

/**
 * Save the link editor. Expected failures are returned, not thrown: Next.js
 * hides the message of errors thrown by server actions in production.
 */
export async function editUrlAction(
  urlId: number,
  input: EditUrlInput
): Promise<{ error: string | null }> {
  const auth = await getAuthContext()
  const authError = getWriteAuthError(auth)
  if (authError) return { error: authError }
  const parsed = editUrlSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  try {
    return await actor.run(actorName(auth), async () => {
      const edited = await urlService.editUrl(
        z.number().int().positive().parse(urlId),
        parsed.data,
        auth.authenticated && canWriteBio(auth.roles)
      )
      if (!edited) return { error: "This link no longer exists" }
      revalidateUrlCodes(edited.affectedCodes)
      revalidateBio()
      notifyUpdated(edited.record)
      return { error: null }
    })
  } catch (error) {
    const expected = expectedLinkError(error)
    if (expected !== null) return { error: expected }
    console.error("Failed to save a link:", error)
    return { error: "Failed to save the link" }
  }
}
