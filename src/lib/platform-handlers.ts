import { tsr } from "@ts-rest/serverless/next"
import { env } from "@/env"
import { authorizeApi, FORBIDDEN_RESPONSE } from "./api-auth"
import {
  canManageTokens,
  canReadBio,
  canReadUrls,
  canWriteBio,
  canWriteUrls,
  type Grant,
  hasPermission,
} from "./auth"
import { revalidateBio } from "./bio-cache"
import { extraDomains } from "./domains"
import { historyService } from "./history-service"
import { insightsService } from "./insights-service"
import { libraryService, MAX_FILE_BYTES } from "./library-service"
import { notifyDeleted } from "./link-events"
import { linkFailure, notFound } from "./link-failure"
import { platformContract } from "./platform-contract"
import { safeFetch } from "./safe-fetch"
import { revalidateUrlCodes } from "./url-cache"
import { LinkEditError, urlService } from "./url-service"
import { webhookService } from "./webhook-service"

const canReportConversions = (roles: readonly Grant[]) =>
  hasPermission(roles, "conversions:write") || canWriteUrls(roles)
/** Presets belong to links and to pages: either side can use them. */
const canRead = (roles: readonly Grant[]) =>
  canReadUrls(roles) || canReadBio(roles)
const canWrite = (roles: readonly Grant[]) =>
  canWriteUrls(roles) || canWriteBio(roles)

const done = { status: 204 as const, body: undefined }

/** Copy a PDF from the web, for a link that must outlive its source. */
async function fetchPdf(url: string) {
  const blockedHosts = [
    env.DOMAIN,
    `www.${env.DOMAIN}`,
    ...extraDomains().flatMap((d) => [d, `www.${d}`]),
  ]
  const response = await safeFetch(url, {
    maxBytes: MAX_FILE_BYTES + 1,
    timeoutMs: 15_000,
    blockedHosts,
    headers: { Accept: "application/pdf,*/*" },
  }).catch(() => null)
  if (!response || response.status !== 200)
    throw new LinkEditError("This address did not answer with a file.")
  const name = new URL(response.url).pathname.split("/").at(-1) ?? ""
  return { name, data: response.body }
}

export const platformHandlers = tsr.router(platformContract, {
  listProjects: async () => {
    const auth = await authorizeApi(canRead)
    if (!auth.ok) return auth.response
    return { status: 200, body: await urlService.getProjects() }
  },

  renameProject: async ({ body }) => {
    // A project holds links and pages; bio pages/folders require bio:write too.
    const auth = await authorizeApi(canWriteUrls)
    if (!auth.ok) return auth.response
    const renamed = await urlService.renameProject(
      body.from,
      body.to,
      body.merge,
      canWriteBio(auth.caller.roles)
    )
    if (renamed === "forbidden") return FORBIDDEN_RESPONSE
    if (renamed === "taken")
      return { status: 409, body: { error: "This name is already in use." } }
    if (!renamed) return notFound("Project")
    return done
  },

  findDuplicates: async ({ query }) => {
    const auth = await authorizeApi(canReadUrls)
    if (!auth.ok) return auth.response
    return { status: 200, body: await urlService.findDuplicates(query.url) }
  },

  bulkEdit: async ({ body }) => {
    const auth = await authorizeApi(canWriteUrls)
    if (!auth.ok) return auth.response
    try {
      const { changed, affectedCodes, deletedCodes } =
        await urlService.bulkEdit(body)
      revalidateUrlCodes(affectedCodes)
      revalidateBio()
      if (body.remove && deletedCodes.length > 0) notifyDeleted(deletedCodes)
      return { status: 200, body: { changed } }
    } catch (error) {
      return linkFailure(error)
    }
  },

  listChanges: async ({ query }) => {
    const auth = await authorizeApi(canReadUrls)
    if (!auth.ok) return auth.response
    return { status: 200, body: await historyService.list(query) }
  },

  undoChange: async ({ params }) => {
    const auth = await authorizeApi(canWriteUrls)
    if (!auth.ok) return auth.response
    try {
      const codes = await historyService.undo(params.id)
      if (!codes) return notFound("Change")
      revalidateUrlCodes(codes)
      revalidateBio()
      const link = await urlService.getUrlByShortCode(codes[0])
      return link ? { status: 200, body: link } : notFound("Link")
    } catch (error) {
      return linkFailure(error)
    }
  },

  listMissing: async () => {
    const auth = await authorizeApi(canReadUrls)
    if (!auth.ok) return auth.response
    return { status: 200, body: await historyService.listMissing() }
  },

  dismissMissing: async ({ params }) => {
    const auth = await authorizeApi(canWriteUrls)
    if (!auth.ok) return auth.response
    return (await historyService.dismissMissing(params.code))
      ? done
      : notFound("Address")
  },

  listQrCodes: async ({ params }) => {
    const auth = await authorizeApi(canReadUrls)
    if (!auth.ok) return auth.response
    const codes = await libraryService.listQrCodes(params.shortCode)
    return codes ? { status: 200, body: codes } : notFound("URL")
  },

  addQrCode: async ({ params, body }) => {
    const auth = await authorizeApi(canWriteUrls)
    if (!auth.ok) return auth.response
    try {
      const code = await libraryService.addQrCode(
        params.shortCode,
        body.label,
        body.style
      )
      return code ? { status: 201, body: code } : notFound("URL")
    } catch (error) {
      return linkFailure(error)
    }
  },

  changeQrCode: async ({ params, body }) => {
    const auth = await authorizeApi(canWriteUrls)
    if (!auth.ok) return auth.response
    return (await libraryService.changeQrCode(
      params.id,
      body.label,
      body.style
    ))
      ? done
      : notFound("QR code")
  },

  removeQrCode: async ({ params }) => {
    const auth = await authorizeApi(canWriteUrls)
    if (!auth.ok) return auth.response
    return (await libraryService.removeQrCode(params.id))
      ? done
      : notFound("QR code")
  },

  listPresets: async () => {
    const auth = await authorizeApi(canRead)
    if (!auth.ok) return auth.response
    return { status: 200, body: await libraryService.listPresets() }
  },

  savePreset: async ({ params, body }) => {
    const auth = await authorizeApi(canWrite)
    if (!auth.ok) return auth.response
    try {
      await libraryService.savePreset(params.kind, params.name, body)
      return done
    } catch (error) {
      return linkFailure(error)
    }
  },

  removePreset: async ({ params }) => {
    const auth = await authorizeApi(canWrite)
    if (!auth.ok) return auth.response
    return (await libraryService.removePreset(params.kind, params.name))
      ? done
      : notFound("Preset")
  },

  listFiles: async () => {
    const auth = await authorizeApi(canRead)
    if (!auth.ok) return auth.response
    return { status: 200, body: await libraryService.listFiles() }
  },

  createFile: async ({ body }) => {
    const auth = await authorizeApi(canWrite)
    if (!auth.ok) return auth.response
    try {
      const { name, data } =
        "from_url" in body
          ? await fetchPdf(body.from_url)
          : { name: body.filename, data: Buffer.from(body.data, "base64") }
      return {
        status: 201,
        body: { url: await libraryService.createFile(name, data) },
      }
    } catch (error) {
      return linkFailure(error)
    }
  },

  removeFile: async ({ params }) => {
    const auth = await authorizeApi(canWrite)
    if (!auth.ok) return auth.response
    return (await libraryService.removeFile(params.name))
      ? done
      : notFound("File")
  },

  getOverview: async ({ query }) => {
    const auth = await authorizeApi(canReadUrls)
    if (!auth.ok) return auth.response
    return {
      status: 200,
      body: await insightsService.getOverview({
        ...query,
        bots: query.bots === "true",
      }),
    }
  },

  recordConversion: async ({ body }) => {
    const auth = await authorizeApi(canReportConversions)
    if (!auth.ok) return auth.response
    return (await insightsService.recordConversion(body.ref, body.event))
      ? done
      : {
          status: 404,
          body: { error: "No link that tracks conversions has this reference" },
        }
  },

  listReports: async () => {
    const auth = await authorizeApi(canReadUrls)
    if (!auth.ok) return auth.response
    return { status: 200, body: await insightsService.listReports() }
  },

  createReport: async ({ body }) => {
    const auth = await authorizeApi(canWriteUrls)
    if (!auth.ok) return auth.response
    const { token, record } = await insightsService.createReport(body)
    return {
      status: 201,
      body: { url: `https://${env.DOMAIN}/report/${token}`, record },
    }
  },

  removeReport: async ({ params }) => {
    const auth = await authorizeApi(canWriteUrls)
    if (!auth.ok) return auth.response
    return (await insightsService.removeReport(params.id))
      ? done
      : notFound("Report")
  },

  // A webhook sends data to another server, so it needs an admin, like tokens.
  listWebhooks: async () => {
    const auth = await authorizeApi(canManageTokens)
    if (!auth.ok) return auth.response
    return { status: 200, body: await webhookService.list() }
  },

  createWebhook: async ({ body }) => {
    const auth = await authorizeApi(canManageTokens)
    if (!auth.ok) return auth.response
    return { status: 201, body: await webhookService.create(body) }
  },

  testWebhook: async ({ params }) => {
    const auth = await authorizeApi(canManageTokens)
    if (!auth.ok) return auth.response
    const result = await webhookService.test(params.id)
    return result ? { status: 200, body: result } : notFound("Webhook")
  },

  removeWebhook: async ({ params }) => {
    const auth = await authorizeApi(canManageTokens)
    if (!auth.ok) return auth.response
    return (await webhookService.remove(params.id)) ? done : notFound("Webhook")
  },
})
