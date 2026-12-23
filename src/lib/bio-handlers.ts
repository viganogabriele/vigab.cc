import { tsr } from "@ts-rest/serverless/next"
import { analyticsService } from "./analytics-service"
import { authorizeApi, FORBIDDEN_RESPONSE } from "./api-auth"
import { canReadBio, canReadUrls, canWriteBio, canWriteUrls } from "./auth"
import { revalidateBio } from "./bio-cache"
import type { BioBlockApiResponse } from "./bio-contract"
import { BioError, type BioService, bioService } from "./bio-service"
import { contract } from "./contract"
import { FeedError, fetchLatestItem } from "./feed"
import { CoverError, fetchCover } from "./link-cover"
import type { BioBlock } from "./schemas"
import { revalidateUrlCodes } from "./url-cache"

function mapBioError<S extends 400 | 404 | 409>(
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
    // Only these two have words of their own here.
    content: ["countdown", "experience"].includes(block.block_type)
      ? block.content
      : null,
    hasShortLink: true,
  }
}

export function createBioHandlers(service: BioService = bioService) {
  /**
   * Whether this change starts to publish clicks. A block that does already
   * can still be saved by someone who cannot see them.
   */
  async function publishesClicks(
    blocks: { id: number | null; look?: { publish_clicks?: boolean } | null }[]
  ) {
    const wanted = blocks.filter(({ look }) => look?.publish_clicks)
    if (!wanted.length) return false
    const already = await service.listClickPublishers()
    return wanted.some(({ id }) => id === null || !already.has(id))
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
        const page = await service.createPage(body.slug)
        revalidateUrlCodes([body.slug])
        revalidateBio()
        return { status: 201, body: page }
      } catch (error) {
        return mapBioError(error, [400, 409])
      }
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
        return { status: 200, body: await fetchLatestItem(query.url) }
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
        const page = await service.patchBioPage(body, query.page)
        revalidateBio()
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
        (body.blocks.some((block) => block.fields.url_id != null) ||
          (await publishesClicks(
            body.blocks.map(({ id, fields }) => ({ id, look: fields.look }))
          )))
      ) {
        return FORBIDDEN_RESPONSE
      }
      try {
        const root = await service.saveDocument(body, query.page)
        revalidateBio()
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
        return mapBioError(error, [400, 404, 409])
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
      if (
        (body.url_id != null || body.look?.publish_clicks) &&
        !canReadUrls(auth.caller.roles)
      ) {
        return FORBIDDEN_RESPONSE
      }
      try {
        const block = await service.createBlock(body, query.page)
        revalidateBio()
        return { status: 201, body: block }
      } catch (error) {
        return mapBioError(error, [400, 404])
      }
    },

    updateBlock: async ({ params, body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      if (
        !canReadUrls(auth.caller.roles) &&
        (body.url_id != null ||
          (await publishesClicks([{ id: params.id, look: body.look }])))
      ) {
        return FORBIDDEN_RESPONSE
      }
      try {
        const block = await service.updateBlock(params.id, body)
        revalidateBio()
        return {
          status: 200,
          body: serializeBioBlock(block, canReadUrls(auth.caller.roles)),
        }
      } catch (error) {
        return mapBioError(error, [400, 404])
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
