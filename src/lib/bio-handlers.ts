import { tsr } from "@ts-rest/serverless/next"
import { analyticsService } from "./analytics-service"
import { authorizeApi, FORBIDDEN_RESPONSE } from "./api-auth"
import { canReadBio, canReadUrls, canWriteBio } from "./auth"
import { revalidateBio } from "./bio-cache"
import type { BioBlockApiResponse } from "./bio-contract"
import { BioError, type BioService, bioService } from "./bio-service"
import { contract } from "./contract"
import type { BioBlock } from "./schemas"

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
    content: null,
    hasShortLink: true,
  }
}

export function createBioHandlers(service: BioService = bioService) {
  return tsr.router(contract.bio, {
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
    getPage: async () => {
      const auth = await authorizeApi(canReadBio)
      if (!auth.ok) return auth.response
      const root = await service.getRootBioPage(false)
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

    upsertPage: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        const page = await service.upsertRootBioPage(body)
        revalidateBio()
        return { status: 200, body: page }
      } catch (error) {
        return mapBioError(error, [400])
      }
    },

    createBlock: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      if (body.url_id != null && !canReadUrls(auth.caller.roles)) {
        return FORBIDDEN_RESPONSE
      }
      try {
        const block = await service.createBlock(body)
        revalidateBio()
        return { status: 201, body: block }
      } catch (error) {
        return mapBioError(error, [400, 404])
      }
    },

    updateBlock: async ({ params, body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      if (body.url_id != null && !canReadUrls(auth.caller.roles)) {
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

    reorderBlocks: async ({ body }) => {
      const auth = await authorizeApi(canWriteBio)
      if (!auth.ok) return auth.response
      try {
        await service.reorderBlocks(body)
        revalidateBio()
        return { status: 204, body: undefined }
      } catch (error) {
        return mapBioError(error, [400, 404])
      }
    },
  })
}

export const bioHandlers = createBioHandlers()
