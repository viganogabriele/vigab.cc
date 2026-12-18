import { createNextHandler } from "@ts-rest/serverless/next"
import type { NextRequest } from "next/server"
import { analyticsService } from "@/lib/analytics-service"
import { authorizeApi, UNAUTHENTICATED_RESPONSE } from "@/lib/api-auth"
import { canReadUrls, canWriteUrls, getAuthContext } from "@/lib/auth"
import { revalidateBio } from "@/lib/bio-cache"
import { bioHandlers } from "@/lib/bio-handlers"
import { BioError } from "@/lib/bio-service"
import { contract } from "@/lib/contract"
import { revalidateUrlCodes } from "@/lib/url-cache"
import { urlService } from "@/lib/url-service"

const handler = createNextHandler(
  contract,
  {
    getAllUrls: async ({ query }) => {
      const auth = await authorizeApi(canReadUrls)
      if (!auth.ok) return auth.response
      return {
        status: 200,
        body: await urlService.getAllUrls(query),
      }
    },

    createUrl: async ({ body }) => {
      const auth = await authorizeApi(canWriteUrls)
      if (!auth.ok) return auth.response
      try {
        const urlRecord = await urlService.createShortUrl(
          body.url,
          body.shortCode,
          body.aliases,
          body.tags
        )
        revalidateUrlCodes([urlRecord.short_code, ...urlRecord.aliases])
        if (body.aliases?.length) revalidateBio()
        return { status: 201, body: urlRecord }
      } catch (error) {
        return {
          status: 400,
          body: {
            error:
              error instanceof Error ? error.message : "Failed to create URL",
          },
        }
      }
    },

    getUrl: async ({ params }) => {
      const auth = await authorizeApi(canReadUrls)
      if (!auth.ok) return auth.response
      const urlRecord = await urlService.getUrlByShortCode(params.shortCode)
      if (!urlRecord) return { status: 404, body: { error: "URL not found" } }
      return { status: 200, body: urlRecord }
    },

    updateUrl: async ({ params, body }) => {
      const auth = await authorizeApi(canWriteUrls)
      if (!auth.ok) return auth.response
      const urlRecord = await urlService.updateUrl(params.shortCode, body.url)
      if (!urlRecord) return { status: 404, body: { error: "URL not found" } }
      revalidateUrlCodes([urlRecord.short_code, ...urlRecord.aliases])
      return { status: 200, body: urlRecord }
    },

    patchUrl: async ({ params, body }) => {
      const auth = await authorizeApi(canWriteUrls)
      if (!auth.ok) return auth.response
      const urlRecord = await urlService.patchUrl(params.shortCode, body)
      if (!urlRecord) return { status: 404, body: { error: "URL not found" } }
      return { status: 200, body: urlRecord }
    },

    deleteUrl: async ({ params }) => {
      const auth = await authorizeApi(canWriteUrls)
      if (!auth.ok) return auth.response
      try {
        const deletedCodes = await urlService.deleteUrlWithCodes(
          params.shortCode
        )
        if (!deletedCodes)
          return { status: 404, body: { error: "URL not found" } }
        revalidateUrlCodes(deletedCodes)
        return { status: 204, body: undefined }
      } catch (error) {
        if (error instanceof BioError && error.status === 409)
          return { status: 409, body: { error: error.message } }
        throw error
      }
    },

    getAllTags: async () => {
      const auth = await authorizeApi(canReadUrls)
      if (!auth.ok) return auth.response
      return {
        status: 200,
        body: await urlService.getAllTags(),
      }
    },

    addTag: async ({ params, body }) => {
      const auth = await authorizeApi(canWriteUrls)
      if (!auth.ok) return auth.response
      const urlRecord = await urlService.getUrlByShortCode(params.shortCode)
      if (!urlRecord) return { status: 404, body: { error: "URL not found" } }
      try {
        await urlService.addTag(urlRecord.id, body.tagName)
        return { status: 201, body: undefined }
      } catch (error) {
        return {
          status: 400,
          body: {
            error: error instanceof Error ? error.message : "Failed to add tag",
          },
        }
      }
    },

    removeTag: async ({ params }) => {
      const auth = await authorizeApi(canWriteUrls)
      if (!auth.ok) return auth.response
      const urlRecord = await urlService.getUrlByShortCode(params.shortCode)
      if (!urlRecord) return { status: 404, body: { error: "URL not found" } }
      const deleted = await urlService.removeTag(urlRecord.id, params.tagName)
      if (!deleted) return { status: 404, body: { error: "Tag not found" } }
      return { status: 204, body: undefined }
    },

    addAlias: async ({ params, body }) => {
      const auth = await authorizeApi(canWriteUrls)
      if (!auth.ok) return auth.response
      const urlRecord = await urlService.getUrlByShortCode(params.shortCode)
      if (!urlRecord) return { status: 404, body: { error: "URL not found" } }
      try {
        const affectedCodes = await urlService.addAlias(
          urlRecord.id,
          body.aliasCode
        )
        revalidateUrlCodes(affectedCodes)
        revalidateBio()
        const aliasRow = await urlService.getAliasRow(
          urlRecord.id,
          body.aliasCode
        )
        if (!aliasRow)
          return {
            status: 500,
            body: { error: "Alias not found after creation" },
          }
        return { status: 201, body: aliasRow }
      } catch (error) {
        return {
          status: 400,
          body: {
            error:
              error instanceof Error ? error.message : "Failed to add alias",
          },
        }
      }
    },

    removeAlias: async ({ params }) => {
      const auth = await authorizeApi(canWriteUrls)
      if (!auth.ok) return auth.response
      const urlRecord = await urlService.getUrlByShortCode(params.shortCode)
      if (!urlRecord) return { status: 404, body: { error: "URL not found" } }
      const deleted = await urlService.removeAlias(
        urlRecord.id,
        params.aliasCode
      )
      if (!deleted) return { status: 404, body: { error: "Alias not found" } }
      revalidateUrlCodes([params.aliasCode])
      return { status: 204, body: undefined }
    },

    promoteAlias: async ({ params }) => {
      const auth = await authorizeApi(canWriteUrls)
      if (!auth.ok) return auth.response
      const urlRecord = await urlService.getUrlByShortCode(params.shortCode)
      if (!urlRecord) return { status: 404, body: { error: "URL not found" } }
      try {
        const updated = await urlService.promoteAlias(
          urlRecord.id,
          params.aliasCode
        )
        if (!updated) return { status: 404, body: { error: "Alias not found" } }
        revalidateUrlCodes([updated.short_code, ...updated.aliases])
        revalidateBio()
        return { status: 200, body: updated }
      } catch (error) {
        return {
          status: 400,
          body: {
            error:
              error instanceof Error
                ? error.message
                : "Failed to promote alias",
          },
        }
      }
    },

    getAnalytics: async ({ params }) => {
      const auth = await authorizeApi(canReadUrls)
      if (!auth.ok) return auth.response
      const analytics = await analyticsService.getAnalytics(params.shortCode)
      if (!analytics) return { status: 404, body: { error: "URL not found" } }
      return { status: 200, body: analytics }
    },

    bio: bioHandlers,
  },
  { handlerType: "app-router", basePath: "/api" }
)

/**
 * ts-rest parses and validates the request body before invoking any route
 * handler. Reject unauthenticated callers up front so anonymous requests
 * cannot trigger body parsing on mutating methods.
 */
async function guardedHandler(request: NextRequest): Promise<Response> {
  const ctx = await getAuthContext()
  if (!ctx.authenticated) {
    return Response.json(UNAUTHENTICATED_RESPONSE.body, {
      status: UNAUTHENTICATED_RESPONSE.status,
    })
  }
  return handler(request)
}

export {
  guardedHandler as DELETE,
  handler as GET,
  handler as OPTIONS,
  guardedHandler as PATCH,
  guardedHandler as POST,
  guardedHandler as PUT,
}
