"use server"

import type { SubmissionResult } from "@conform-to/react"
import { parseWithZod } from "@conform-to/zod"
import { z } from "zod"
import { canReadUrls, canWriteUrls, getAuthContext } from "./auth"
import { revalidateBio } from "./bio-cache"
import { BioError } from "./bio-service"
import { revalidateUrlCodes } from "./url-cache"
import { urlService } from "./url-service"
import {
  aliasSchema,
  createUrlSchema,
  newShortCodeValidator,
  shortCodeValidator,
  tagSchema,
} from "./validations"

const UNAUTHENTICATED_ERROR = "Authentication required"
const FORBIDDEN_WRITE_ERROR = "You don't have permission to modify URLs"
const FORBIDDEN_READ_ERROR = "You don't have permission to view URLs"

async function getWriteAuthError(): Promise<string | null> {
  const ctx = await getAuthContext()
  if (!ctx.authenticated) return UNAUTHENTICATED_ERROR
  if (!canWriteUrls(ctx.roles)) return FORBIDDEN_WRITE_ERROR
  return null
}

async function assertCanWriteUrls(): Promise<void> {
  const err = await getWriteAuthError()
  if (err) throw new Error(err)
}

async function assertCanReadUrls(): Promise<void> {
  const ctx = await getAuthContext()
  if (!ctx.authenticated) throw new Error(UNAUTHENTICATED_ERROR)
  if (!canReadUrls(ctx.roles)) throw new Error(FORBIDDEN_READ_ERROR)
}

type FormActionState = {
  error: string | null
  lastResult: SubmissionResult<string[]> | null
}

function withFormError(
  state: FormActionState,
  submission: {
    reply: (options: { formErrors: string[] }) => SubmissionResult<string[]>
  },
  error: string
): FormActionState {
  return {
    ...state,
    error,
    lastResult: submission.reply({ formErrors: [error] }),
  }
}

export async function createUrl(
  prevState: FormActionState,
  formData: FormData
): Promise<FormActionState> {
  const submission = parseWithZod(formData, { schema: createUrlSchema })
  const result: FormActionState = {
    ...prevState,
    error: null,
    lastResult: submission.reply(),
  }

  const authError = await getWriteAuthError()
  if (authError) {
    return withFormError(result, submission, authError)
  }

  // Extract array fields submitted as field[0], field[1], …
  const extractArray = (prefix: string) => {
    const values: string[] = []
    for (const [key, value] of formData.entries()) {
      if (key.startsWith(`${prefix}[`) && typeof value === "string" && value) {
        values.push(value)
      }
    }
    return values
  }

  if (submission.status === "success") {
    try {
      const aliases = extractArray("aliases")
      const created = await urlService.createShortUrl(
        submission.value.url,
        submission.value.shortCode,
        aliases,
        extractArray("tags")
      )
      revalidateUrlCodes([created.short_code, ...created.aliases])
      if (aliases.length) revalidateBio()
      result.error = null
    } catch (error) {
      return withFormError(
        result,
        submission,
        error instanceof Error ? error.message : "Failed to create URL"
      )
    }
  }
  return result
}

export async function deleteUrlAction(
  shortCode: string
): Promise<{ error: string | null }> {
  const authError = await getWriteAuthError()
  if (authError) return { error: authError }
  const code = shortCodeValidator.safeParse(shortCode)
  if (!code.success) return { error: code.error.issues[0].message }
  try {
    const deletedCodes = await urlService.deleteUrlWithCodes(code.data)
    if (!deletedCodes) return { error: "URL not found" }
    revalidateUrlCodes(deletedCodes)
    return { error: null }
  } catch (error) {
    if (error instanceof BioError && error.status === 409)
      return { error: error.message }
    throw error
  }
}

export async function addTag(urlId: number, tagName: string) {
  await assertCanWriteUrls()
  const id = z.number().int().positive().parse(urlId)
  const { tagName: parsedTag } = tagSchema.parse({ tagName })
  await urlService.addTag(id, parsedTag)
}

export async function removeTag(urlId: number, tagName: string) {
  await assertCanWriteUrls()
  const id = z.number().int().positive().parse(urlId)
  const { tagName: parsedTag } = tagSchema.parse({ tagName })
  await urlService.removeTag(id, parsedTag)
}

export async function addAlias(
  prevState: FormActionState,
  formData: FormData
): Promise<FormActionState> {
  const submission = parseWithZod(formData, { schema: aliasSchema })
  const result: FormActionState = {
    ...prevState,
    error: null,
    lastResult: submission.reply(),
  }

  const authError = await getWriteAuthError()
  if (authError) {
    return withFormError(result, submission, authError)
  }

  const urlId = Number(formData.get("urlId"))

  if (submission.status === "success" && urlId) {
    try {
      const affectedCodes = await urlService.addAlias(
        urlId,
        submission.value.aliasCode
      )
      revalidateUrlCodes(affectedCodes)
      revalidateBio()
      result.error = null
    } catch (error) {
      return withFormError(
        result,
        submission,
        error instanceof Error ? error.message : "Failed to add alias"
      )
    }
  }
  return result
}

export async function removeAlias(urlId: number, aliasCode: string) {
  await assertCanWriteUrls()
  const id = z.number().int().positive().parse(urlId)
  shortCodeValidator.parse(aliasCode)
  const removed = await urlService.removeAlias(id, aliasCode)
  if (removed) revalidateUrlCodes([aliasCode])
}

export async function addAliasDirect(urlId: number, aliasCode: string) {
  await assertCanWriteUrls()
  const id = z.number().int().positive().parse(urlId)
  newShortCodeValidator.parse(aliasCode)
  const affectedCodes = await urlService.addAlias(id, aliasCode)
  revalidateUrlCodes(affectedCodes)
  revalidateBio()
}

export async function getAliasStatsDirect(urlId: number) {
  await assertCanReadUrls()
  const id = z.number().int().positive().parse(urlId)
  return urlService.getAliasStats(id)
}

export async function renameShortCodeAction(oldCode: string, newCode: string) {
  await assertCanWriteUrls()
  shortCodeValidator.parse(oldCode)
  newShortCodeValidator.parse(newCode)
  const updated = await urlService.renameShortCode(oldCode, newCode)
  if (updated) {
    revalidateUrlCodes([oldCode, newCode])
    revalidateBio()
  }
  return updated
}

export async function promoteAliasAction(urlId: number, aliasCode: string) {
  await assertCanWriteUrls()
  const id = z.number().int().positive().parse(urlId)
  shortCodeValidator.parse(aliasCode)
  const updated = await urlService.promoteAlias(id, aliasCode)
  if (updated) {
    revalidateUrlCodes([updated.short_code, ...updated.aliases])
    revalidateBio()
  }
  return updated
}
