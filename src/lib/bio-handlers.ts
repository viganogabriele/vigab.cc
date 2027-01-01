import { tsr } from "@ts-rest/serverless/next"
import { analyticsService } from "./analytics-service"
import { authorizeApi, FORBIDDEN_RESPONSE } from "./api-auth"
import { canReadBio, canReadUrls, canWriteBio, canWriteUrls } from "./auth"
import { revalidateBio } from "./bio-cache"
import type { BioBlockApiResponse, StoredBioDocument } from "./bio-contract"
import { notifyPublished } from "./bio-events"
import { BioError, type BioService, bioService } from "./bio-service"
import { createUploadTicket } from "./bio-upload"
import { contract } from "./contract"
import { FeedError, fetchFeed } from "./feed"
import { CoverError, fetchCover } from "./link-cover"
import type { BioBlock } from "./schemas"
import { revalidateUrlCodes } from "./url-cache"

function mapBioError<S extends 400 | 403 | 404 | 409>(
  error: unknown,
  allowedStatuses: readonly S[]
): { status: S; body: { error: string } } {
  if (
    error instanceof BioError &&
    (allowedStatuses as readonly number[]).includes(error.status)
  ) {
    return {
      status: error.status as S,
      body: { error: error.message },
    }
  }
  throw error
}

/**
 * Redacts short-link metadata (`url_id`, `short_code`) for callers lacking
 * `urls:read`, returning an opaque `{ hasShortLink: true }` marker instead.
 */
export function serializeBioBlock(
  block: BioBlock,
  canSeeUrls: boolean
): BioBlockApiResponse {
  if (canSeeUrls || block.url_id === null) {
    return block
  }
  const { url_id: _urlId, short_code: _shortCode, ...rest } = block
  return {
    ...rest,
    direct_url: null,
    // Only these have words of their own here.
    content: ["countdown", "experience", "event"].includes(block.block_type)
      ? block.content
      : null,
    hasShortLink: true,
  }
}

/** Drafts and versions without the short links this caller cannot see. */
const withoutLinks = (document: StoredBioDocument): StoredBioDocument => ({
  ...document,
  blocks: document.blocks.map(({ id, fields: { url_id, ...fields } }) => ({
    id,
    fields: { ...fields, ...(url_id === null && { url_id }) },
  })),
})
const usesLinks = (blocks: readonly { fields: { url_id?: number | null } }[]) =>
  blocks.some(({ fields }) => fields.url_id != null)

export function createBioHandlers(service: BioService = bioService) {
  /** Editors must see a scheduled change whose moment has passed as saved. */
  const settleSchedule = async () => {
    const slugs = await service.publishDue()
    if (!slugs.length) return
    revalidateBio()
    for (const slug of slugs) notifyPublished(slug)
  }

  return tsr.router(contract.bio, {
    stats: async () => {
      const auth = await authorizeApi(canReadBio)
      if (!auth.ok) return auth.response
      const stats = await analyticsService.getBioStats()
      return {
        status: 200,
        body: canReadUrls(auth.caller.roles)
          ? stats
          : { ...stats, clicks: null },
      }
    },
    traffic: async () => {
      const auth = await authorizeApi(canReadBio)
      if (!auth.ok) return auth.response
      return { status: 200, body: await analyticsService.getBioTraffic() }
    },
    blockClicks: async () => {
      const auth = await authorizeApi(canReadBio)
      if (!auth.ok) return auth.response
      return {
        status: 200,
        body: await analyticsService.getBlockClickCounts(
          canReadUrls(auth.caller.roles)
        ),
      }
    },
    clickCounts: async ({ body }) => {
      const auth = await authorizeApi(canReadUrls)
      if (!auth.ok) return auth.response
      return {
        status: 200,
        body: Object.fromEntries(
          await analyticsService.getBioClickCounts([...new Set(body.ids)])
        ),
      }
    },
    listPages: async () => {
      const auth = await authorizeApi(canReadBio)
      if (!auth.ok) return auth.response
      return { status: 200, body: await service.listPages() }
    },

    createPage: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        const { slug, from, document, project } = body
        const publishClicks = canReadUrls(auth.caller.roles)
        if (
          !publishClicks &&
          usesLinks(
            document?.blocks ??
              (from === undefined
                ? []
                : ((await service.getBioPage(from))?.blocks ?? []).map(
                    (fields) => ({ fields })
                  ))
          )
        )
          return FORBIDDEN_RESPONSE
        const page = await service.createPage(
          slug,
          { from, document, project },
          { publishClicks }
        )
        revalidateUrlCodes([body.slug])
        revalidateBio()
        return { status: 201, body: page }
      } catch (error) {
        return mapBioError(error, [400, 403, 404, 409])
      }
    },

    movePages: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        await service.movePages(body.slugs, body.project, body.before)
        revalidateBio()
        return { status: 204, body: undefined }
      } catch (error) {
        return mapBioError(error, [404])
      }
    },

    listFolders: async () => {
      const auth = await authorizeApi(canReadBio)
      if (!auth.ok) return auth.response
      return { status: 200, body: await service.listFolders() }
    },

    setFolders: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      await service.setFolders(body.names)
      return { status: 204, body: undefined }
    },

    createFolder: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        await service.createFolder(body.name, body.slugs)
        return { status: 204, body: undefined }
      } catch (error) {
        return mapBioError(error, [404])
      }
    },

    moveFolder: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        await service.moveFolder(body.name, body.before)
        return { status: 204, body: undefined }
      } catch (error) {
        return mapBioError(error, [404])
      }
    },

    sortFolder: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        await service.sortFolder(body.name)
        return { status: 204, body: undefined }
      } catch (error) {
        return mapBioError(error, [404])
      }
    },

    removeFolder: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        return { status: 200, body: await service.removeFolder(body.name) }
      } catch (error) {
        return mapBioError(error, [404])
      }
    },

    restoreFolder: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      await service.restoreFolder(body)
      return { status: 204, body: undefined }
    },

    renamePage: async ({ params, body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        const page = await service.renamePage(params.slug, body.slug)
        revalidateUrlCodes([params.slug, body.slug])
        revalidateBio()
        return { status: 200, body: page }
      } catch (error) {
        return mapBioError(error, [400, 404, 409])
      }
    },

    deletePage: async ({ params }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        await service.deletePage(params.slug)
        revalidateUrlCodes([params.slug])
        revalidateBio()
        return { status: 204, body: undefined }
      } catch (error) {
        return mapBioError(error, [404])
      }
    },

    previewFeed: async ({ query }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        const [newest] = await fetchFeed(query.url)
        return { status: 200, body: newest }
      } catch (error) {
        return {
          status: 400,
          body: {
            error:
              error instanceof FeedError
                ? error.message
                : "This feed could not be read.",
          },
        }
      }
    },

    getPage: async ({ query }) => {
      const auth = await authorizeApi(canReadBio)
      if (!auth.ok) return auth.response
      await settleSchedule()
      const root = await service.getBioPage(query.page)
      if (!root) {
        return { status: 404, body: { error: "Bio page not found" } }
      }
      const allowUrlDetails = canReadUrls(auth.caller.roles)
      return {
        status: 200,
        body: {
          page: root.page,
          blocks: root.blocks.map((block) =>
            serializeBioBlock(block, allowUrlDetails)
          ),
        },
      }
    },

    upsertPage: async ({ body, query }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        const page = await service.upsertBioPage(body, query.page)
        revalidateBio()
        return { status: 200, body: page }
      } catch (error) {
        return mapBioError(error, [400, 404])
      }
    },

    patchPage: async ({ body, query }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        const wasOnline = await service.isOnline(query.page)
        const page = await service.patchBioPage(body, query.page)
        revalidateBio()
        if (page.is_published && !wasOnline) notifyPublished(page.slug)
        return { status: 200, body: page }
      } catch (error) {
        return mapBioError(error, [400, 404])
      }
    },

    saveDocument: async ({ body, query }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      const allowUrlDetails = canReadUrls(auth.caller.roles)
      if (
        !allowUrlDetails &&
        body.blocks.some((block) => block.fields.url_id != null)
      ) {
        return FORBIDDEN_RESPONSE
      }
      try {
        const wasOnline = await service.isOnline(query.page)
        const root = await service.saveDocument(body, query.page, {
          publishClicks: allowUrlDetails,
        })
        revalidateBio()
        if (root.page.is_published && !wasOnline)
          notifyPublished(root.page.slug)
        return {
          status: 200,
          body: {
            page: root.page,
            blocks: root.blocks.map((block) =>
              serializeBioBlock(block, allowUrlDetails)
            ),
          },
        }
      } catch (error) {
        return mapBioError(error, [400, 403, 404, 409])
      }
    },

    getSettings: async ({ query }) => {
      const auth = await authorizeApi(canReadBio)
      if (!auth.ok) return auth.response
      await settleSchedule()
      const settings = await service.getSettings(query.page)
      return settings
        ? { status: 200, body: settings }
        : { status: 404, body: { error: "Bio page not found" } }
    },

    patchSettings: async ({ body, query }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        const settings = await service.patchSettings(body, query.page)
        revalidateBio()
        return { status: 200, body: settings }
      } catch (error) {
        return mapBioError(error, [400, 404])
      }
    },

    getDraft: async ({ query }) => {
      const auth = await authorizeApi(canReadBio)
      if (!auth.ok) return auth.response
      const draft = await service.getDraft(query.page)
      if (!draft)
        return { status: 404, body: { error: "This page has no draft" } }
      return {
        status: 200,
        body: canReadUrls(auth.caller.roles) ? draft : withoutLinks(draft),
      }
    },

    putDraft: async ({ body, query }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      const publishClicks = canReadUrls(auth.caller.roles)
      if (!publishClicks && usesLinks(body.blocks)) return FORBIDDEN_RESPONSE
      try {
        const { publish_at, ...document } = body
        const settings = await service.putDraft(
          document,
          publish_at,
          query.page,
          { publishClicks }
        )
        revalidateBio()
        return { status: 200, body: settings }
      } catch (error) {
        return mapBioError(error, [400, 403, 404])
      }
    },

    deleteDraft: async ({ query }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        await service.deleteDraft(query.page)
        revalidateBio()
        return { status: 204, body: undefined }
      } catch (error) {
        return mapBioError(error, [404])
      }
    },

    listVersions: async ({ query }) => {
      const auth = await authorizeApi(canReadBio)
      if (!auth.ok) return auth.response
      return { status: 200, body: await service.listVersions(query.page) }
    },

    getVersion: async ({ params }) => {
      const auth = await authorizeApi(canReadBio)
      if (!auth.ok) return auth.response
      const version = await service.getVersion(params.id)
      if (!version) return { status: 404, body: { error: "Version not found" } }
      return {
        status: 200,
        body: canReadUrls(auth.caller.roles) ? version : withoutLinks(version),
      }
    },

    uploadAsset: async ({ body }) => {
      // Short links use uploads for their preview image.
      const auth = await authorizeApi(
        (roles) => canWriteBio(roles) || canWriteUrls(roles)
      )
      if (!auth.ok) return auth.response
      try {
        const url = await service.createAsset(Buffer.from(body.data, "base64"))
        return { status: 201, body: { url } }
      } catch (error) {
        return mapBioError(error, [400])
      }
    },

    createUpload: async () => {
      // The same people as `uploadAsset`.
      const auth = await authorizeApi(
        (roles) => canWriteBio(roles) || canWriteUrls(roles)
      )
      if (!auth.ok) return auth.response
      const ticket = createUploadTicket()
      return ticket
        ? { status: 201, body: ticket }
        : {
            status: 503,
            body: { error: "Uploads need a real SESSION_SECRET" },
          }
    },

    fetchCover: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        const url = await service.createAsset(await fetchCover(body.url))
        return { status: 201, body: { url } }
      } catch (error) {
        if (error instanceof CoverError)
          return { status: 400, body: { error: error.message } }
        return mapBioError(error, [400])
      }
    },

    createBlock: async ({ body, query }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      const publishClicks = canReadUrls(auth.caller.roles)
      if (body.url_id != null && !publishClicks) {
        return FORBIDDEN_RESPONSE
      }
      try {
        const block = await service.createBlock(body, query.page, {
          publishClicks,
        })
        revalidateBio()
        return { status: 201, body: block }
      } catch (error) {
        return mapBioError(error, [400, 403, 404])
      }
    },

    updateBlock: async ({ params, body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      const allowUrlDetails = canReadUrls(auth.caller.roles)
      if (body.url_id != null && !allowUrlDetails) {
        return FORBIDDEN_RESPONSE
      }
      try {
        const block = await service.updateBlock(params.id, body, {
          publishClicks: allowUrlDetails,
        })
        revalidateBio()
        return {
          status: 200,
          body: serializeBioBlock(block, allowUrlDetails),
        }
      } catch (error) {
        return mapBioError(error, [400, 403, 404])
      }
    },

    deleteBlock: async ({ params }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        await service.deleteBlock(params.id)
        revalidateBio()
        return { status: 204, body: undefined }
      } catch (error) {
        return mapBioError(error, [404])
      }
    },

    reorderBlocks: async ({ body, query }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        await service.reorderBlocks(body, query.page)
        revalidateBio()
        return { status: 204, body: undefined }
      } catch (error) {
        return mapBioError(error, [400, 404])
      }
    },
  })
}

export const bioHandlers = createBioHandlers()
