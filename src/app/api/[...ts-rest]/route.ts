import { createNextHandler } from "@ts-rest/serverless/next"
import { NextRequest } from "next/server"
import { env } from "@/env"
import { actor, actorName } from "@/lib/actor"
import { analyticsService } from "@/lib/analytics-service"
import { authorizeApi, UNAUTHENTICATED_RESPONSE } from "@/lib/api-auth"
import {
  canManageTokens,
  canReadBio,
  canReadUrls,
  canWriteBio,
  canWriteUrls,
  getAuthContext,
} from "@/lib/auth"
import { revalidateBio } from "@/lib/bio-cache"
import { bioHandlers } from "@/lib/bio-handlers"
import { BioError } from "@/lib/bio-service"
import { contract } from "@/lib/contract"
import { toCsv } from "@/lib/csv"
import { insightsService } from "@/lib/insights-service"
import { verifiedCaller } from "@/lib/internal-caller"
import { notifyCreated, notifyDeleted, notifyUpdated } from "@/lib/link-events"
import { linkFailure } from "@/lib/link-failure"
import { type ImportRow, linksToCsv, parseLinksCsv } from "@/lib/links-csv"
import { platformHandlers } from "@/lib/platform-handlers"
import { tokenService } from "@/lib/token-service"
import { revalidateUrlCodes } from "@/lib/url-cache"
import {
  BioLinkMergeForbiddenError,
  expectedLinkError,
  urlService,
} from "@/lib/url-service"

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
        const { url, shortCode, aliases, tags, ...access } = body
        const urlRecord = await urlService.createShortUrl(
          url,
          shortCode,
          aliases,
          tags,
          canWriteBio(auth.caller.roles),
          access
        )
        revalidateUrlCodes([urlRecord.short_code, ...urlRecord.aliases])
        if (body.aliases?.length) revalidateBio()
        notifyCreated(urlRecord)
        return { status: 201, body: urlRecord }
      } catch (error) {
        if (error instanceof BioLinkMergeForbiddenError)
          return { status: 403, body: { error: error.message } }
        return linkFailure(error)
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
      notifyUpdated(urlRecord)
      return { status: 200, body: urlRecord }
    },

    patchUrl: async ({ params, body }) => {
      const auth = await authorizeApi(canWriteUrls)
      if (!auth.ok) return auth.response
      try {
        const urlRecord = await urlService.patchUrl(params.shortCode, body)
        if (!urlRecord) return { status: 404, body: { error: "URL not found" } }
        revalidateUrlCodes([urlRecord.short_code, ...urlRecord.aliases])
        // Cards of the bio disappear while their link is offline.
        revalidateBio()
        // Notes and stars are for the dashboard only.
        if (
          Object.keys(body).some(
            (key) => key !== "is_starred" && key !== "notes"
          )
        )
          notifyUpdated(urlRecord)
        return { status: 200, body: urlRecord }
      } catch (error) {
        return linkFailure(error)
      }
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
        notifyDeleted([params.shortCode])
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
        return linkFailure(error)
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
          body.aliasCode,
          canWriteBio(auth.caller.roles)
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
        if (error instanceof BioLinkMergeForbiddenError)
          return { status: 403, body: { error: error.message } }
        return linkFailure(error)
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
        return linkFailure(error)
      }
    },

    getAnalytics: async ({ params }) => {
      const auth = await authorizeApi(canReadUrls)
      if (!auth.ok) return auth.response
      const analytics = await analyticsService.getAnalytics(params.shortCode)
      if (!analytics) return { status: 404, body: { error: "URL not found" } }
      return { status: 200, body: analytics }
    },

    exportLinks: async (_, { responseHeaders }) => {
      const auth = await authorizeApi(canReadUrls)
      if (!auth.ok) return auth.response
      responseHeaders.set(
        "Content-Disposition",
        'attachment; filename="links.csv"'
      )
      return {
        status: 200,
        body: linksToCsv(await urlService.getLinksForExport(), env.DOMAIN),
      }
    },

    exportAnalytics: async ({ query }, { responseHeaders }) => {
      const auth = await authorizeApi(canReadUrls)
      if (!auth.ok) return auth.response
      const rows = await analyticsService.getExportRows(query.shortCode)
      const safeCode = query.shortCode?.replace(/[^a-zA-Z0-9._-]/g, "_")
      responseHeaders.set(
        "Content-Disposition",
        `attachment; filename="analytics${safeCode ? `-${safeCode}` : ""}.csv"`
      )
      return {
        status: 200,
        body: toCsv(
          [
            "date",
            "short_code",
            "scope",
            "dimension",
            "value",
            "clicks",
            "unique_estimated",
          ],
          rows.map((row) => [
            row.day,
            row.short_code,
            row.scope,
            row.dimension,
            row.value,
            row.clicks,
            row.uniques,
          ])
        ),
      }
    },

    exportStatistics: async ({ query }, { responseHeaders }) => {
      const auth = await authorizeApi(canReadUrls)
      if (!auth.ok) return auth.response
      const body = await insightsService.exportStatistics({
        ...query,
        bio: canReadBio(auth.caller.roles),
        domain: env.DOMAIN,
      })
      const { from, to } = body.overview
      responseHeaders.set(
        "Content-Disposition",
        `attachment; filename="statistics-${from}-${to}.json"`
      )
      return { status: 200, body }
    },

    importLinks: async ({ body }) => {
      const auth = await authorizeApi(canWriteUrls)
      if (!auth.ok) return auth.response
      let rows: ImportRow[]
      try {
        rows = parseLinksCsv(body.csv)
      } catch (error) {
        // Only reads the text of the request, so every failure is about it.
        return {
          status: 400,
          body: {
            error: error instanceof Error ? error.message : "Invalid CSV",
          },
        }
      }
      // Each link stands alone: one bad row must not undo the others.
      const created: string[] = []
      const errors: { line: number; error: string }[] = []
      const changed: string[] = []
      let failure: string | undefined
      for (const row of rows) {
        if ("error" in row) {
          errors.push(row)
          continue
        }
        const { url, shortCode, aliases, tags, ...access } = row.input
        try {
          const link = await urlService.createShortUrl(
            url,
            shortCode,
            aliases,
            tags,
            canWriteBio(auth.caller.roles),
            access
          )
          created.push(link.short_code)
          changed.push(link.short_code, ...link.aliases)
        } catch (error) {
          const expected = expectedLinkError(error)
          if (expected === null) {
            console.error("Failed to import links:", error)
            failure = `The import stopped at line ${row.line} because of a server error. Links already created: ${created.length}.`
            break
          }
          errors.push({ line: row.line, error: expected })
        }
      }
      revalidateUrlCodes(changed)
      if (created.length) revalidateBio()
      if (failure) return { status: 500, body: { error: failure } }
      return { status: 200, body: { created, errors } }
    },

    listTokens: async () => {
      const auth = await authorizeApi(canManageTokens)
      if (!auth.ok) return auth.response
      return { status: 200, body: await tokenService.list() }
    },

    createToken: async ({ body }) => {
      const auth = await authorizeApi(canManageTokens)
      if (!auth.ok) return auth.response
      return { status: 201, body: await tokenService.create(body) }
    },

    revokeToken: async ({ params }) => {
      const auth = await authorizeApi(canManageTokens)
      if (!auth.ok) return auth.response
      if (!(await tokenService.revoke(params.id)))
        return { status: 404, body: { error: "Token not found" } }
      return { status: 204, body: undefined }
    },

    platform: platformHandlers,
    bio: bioHandlers,
  },
  { handlerType: "app-router", basePath: "/api" }
)

/**
 * `SameSite` cookies are also sent from other hosts of the same domain, so
 * writes need their own check. Browsers without `Sec-Fetch-Site` (old ones, or
 * plain HTTP) are held to the rule Next.js applies to Server Actions.
 */
function isOwnOrigin({ headers }: NextRequest): boolean {
  const site = headers.get("sec-fetch-site")
  if (site) return site === "same-origin" || site === "none"
  const origin = headers.get("origin")
  if (!origin) return true
  const host =
    headers.get("x-forwarded-host")?.split(",")[0].trim() || headers.get("host")
  return URL.canParse(origin) && new URL(origin).host === host
}

// Bound validation work before Zod can build an issue for every invalid item.
// The sum has room for a full bio page: 200 blocks with 40 items each and every
// option set come to about 65,000 entries.
const MAX_BODY_ENTRIES = 75_000
const MAX_ARRAY_ENTRIES = 4096

/** Cap raw request payload bytes by route to prevent OOM DoS before parsing. */
function maxBodyBytesFor(pathname: string): number {
  if (
    pathname === "/api/bio/document" ||
    pathname === "/api/bio/draft" ||
    pathname === "/api/bio/pages"
  )
    return 12 * 1024 * 1024
  if (pathname === "/api/import/links") return 6 * 1024 * 1024
  if (pathname === "/api/files") return 5 * 1024 * 1024
  if (pathname.startsWith("/api/bio/")) return 2 * 1024 * 1024
  return 512 * 1024
}

async function readBoundedText(
  request: NextRequest,
  maxBytes: number
): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? 0)
  if (declared > maxBytes) return null
  const reader = request.body?.getReader()
  if (!reader) return ""
  const decoder = new TextDecoder()
  let text = ""
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
  return text + decoder.decode()
}

function withinCollectionLimits(body: unknown, maxArray: number): boolean {
  const pending: unknown[] = [body]
  let remaining = MAX_BODY_ENTRIES
  while (pending.length) {
    const value = pending.pop()
    if (!value || typeof value !== "object") continue
    if (Array.isArray(value) && value.length > maxArray) return false
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue
      if (--remaining < 0) return false
      pending.push((value as Record<string, unknown>)[key])
    }
  }
  return true
}

/**
 * ts-rest reads every body sent as JSON, also where none is expected, and
 * answers 500 when it is empty or broken. No `DELETE` takes a body, so there
 * its type is dropped; other methods get a 400.
 */
async function handleWrite(request: NextRequest): Promise<Response> {
  const { method } = request
  const contentType = request.headers.get("content-type")
  const isJson = contentType?.toLowerCase().includes("json") ?? false
  if (method === "DELETE") {
    if (!isJson) return handler(request)
    const headers = new Headers(request.headers)
    headers.delete("content-type")
    return handler(new NextRequest(request.url, { method, headers }))
  }
  const maxBytes = maxBodyBytesFor(request.nextUrl.pathname)
  let raw: string | null
  try {
    raw = await readBoundedText(request, maxBytes)
  } catch {
    return Response.json(
      { error: "The request body could not be read." },
      { status: 400 }
    )
  }
  if (raw === null) {
    return Response.json(
      { error: "Request body is too large." },
      { status: 413 }
    )
  }
  const headers = new Headers(request.headers)
  if (isJson) {
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return Response.json(
        { error: "The request body is not valid JSON." },
        { status: 400 }
      )
    }
    // Undoing the removal of a folder sends back all the pages it had.
    const maxArray =
      request.nextUrl.pathname === "/api/bio/folders/restore"
        ? MAX_BODY_ENTRIES
        : MAX_ARRAY_ENTRIES
    if (!withinCollectionLimits(parsed, maxArray)) {
      return Response.json(
        { error: "Too many items in the request." },
        { status: 413 }
      )
    }
    // ts-rest matches `content-type` case-sensitively against `"json"`.
    if (contentType) headers.set("content-type", contentType.toLowerCase())
  }
  return handler(
    new NextRequest(request.url, {
      method,
      headers,
      body: raw,
    })
  )
}

/**
 * ts-rest parses and validates the request body before invoking any route
 * handler. Reject unauthenticated callers up front so anonymous requests
 * cannot trigger body parsing on mutating methods. Callers identified by the
 * session cookie (or the local admin bypass) must also come from this site.
 */
async function guardedHandler(request: NextRequest): Promise<Response> {
  const ctx = await getAuthContext()
  if (!ctx.authenticated) {
    return Response.json(UNAUTHENTICATED_RESPONSE.body, {
      status: UNAUTHENTICATED_RESPONSE.status,
    })
  }
  if (!verifiedCaller.getStore() && !isOwnOrigin(request)) {
    return Response.json(
      { error: "Cross-origin requests are not allowed" },
      { status: 403 }
    )
  }
  // The history records who made the change.
  return actor.run(actor.getStore() ?? actorName(ctx), () =>
    handleWrite(request)
  )
}

/** Accept an API token instead of the session. A bad token never falls back. */
function withToken(next: (request: NextRequest) => Promise<Response>) {
  return async (request: NextRequest): Promise<Response> => {
    const token = request.headers
      .get("authorization")
      ?.match(/^Bearer\s+(\S+)$/i)?.[1]
    if (!token) return next(request)
    const caller = await tokenService.authenticate(token)
    if (!caller)
      return Response.json(
        { error: "Invalid or expired API token" },
        { status: 401, headers: { "WWW-Authenticate": "Bearer" } }
      )
    return actor.run(`Token: ${caller.name}`, () =>
      verifiedCaller.run(caller.scopes, () => next(request))
    )
  }
}

const mutate = withToken(guardedHandler)
export const GET = withToken(handler)
export { mutate as DELETE, mutate as PATCH, mutate as POST, mutate as PUT }
