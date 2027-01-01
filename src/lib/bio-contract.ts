import { initContract } from "@ts-rest/core"
import z from "zod"
import { BioBlockRecord, BioPageRecord } from "./schemas"
import {
  BIO_BENTO_SIZES,
  bioBlockExtraSchema,
  bioBlockPatchSchema,
  bioBlockSchema,
  bioBlockTranslationSchema,
  bioDocumentBlocksSchema,
  bioFeedUrlSchema,
  bioFolderMoveSchema,
  bioFolderNameSchema,
  bioFolderSchema,
  bioFoldersSchema,
  bioIdSchema,
  bioMoveSchema,
  bioOrderSchema,
  bioPagePatchSchema,
  bioPageQuerySchema,
  bioPageSchema,
  bioSettingsPatchSchema,
  bioSlugSchema,
  isSafeHttpUrl,
  projectName,
  removedFolderSchema,
  storedBioBlockLookSchema,
  storedBioBlockPatchSchema,
  storedBioPageSchema,
} from "./validations"

const c = initContract()

const APIError = z.object({ error: z.string() })

type WithoutDefault<T extends z.ZodTypeAny> = T extends z.ZodDefault<
  infer Inner
>
  ? Inner
  : T

type BioPagePutShape = {
  [K in keyof typeof bioPageSchema.shape]: WithoutDefault<
    (typeof bioPageSchema.shape)[K]
  >
}

/**
 * Full-replacement body schema for `PUT /bio/page`. Strips all defaults from
 * `bioPageSchema` so partial payloads fail validation with 400 instead of
 * resetting omitted fields (such as `is_published`) back to their defaults.
 */
export const bioPagePutSchema = z
  .object(
    Object.fromEntries(
      Object.entries(bioPageSchema.shape).map(([key, schema]) => [
        key,
        schema instanceof z.ZodDefault ? schema.removeDefault() : schema,
      ])
    ) as BioPagePutShape
  )
  .strict()

export const bioBlockIdParamSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(2147483647)

const bioTimestamp = z.union([z.date(), z.string().datetime({ offset: true })])

/**
 * Redacted block representation returned to callers with `bio:read` but without
 * `urls:read` when a block references a short link: omits `url_id` and
 * `short_code` and exposes only the opaque `hasShortLink: true` flag.
 */
export const OpaqueBioBlockRecord = z.object({
  id: bioIdSchema,
  page_id: bioIdSchema,
  position: z.number().int(),
  created_at: z.coerce.date(),
  updated_at: z.coerce.date(),
  block_type: z.enum([
    "link",
    "social",
    "image",
    "countdown",
    "experience",
    "event",
    "qr",
  ]),
  bento_size: z.enum(BIO_BENTO_SIZES),
  is_active: z.boolean(),
  is_featured: z.boolean(),
  starts_at: bioTimestamp.nullable(),
  ends_at: bioTimestamp.nullable(),
  direct_url: z.null(),
  title: z.string().max(80),
  subtitle: z.string().max(140).nullable(),
  content: z.string().nullable(),
  icon_key: z.string().max(40).nullable(),
  image_url: z.string().nullable(),
  image_alt: z.string().max(140).nullable(),
  color: z.string().nullable(),
  look: storedBioBlockLookSchema.nullable(),
  event_at: bioTimestamp.nullable(),
  period: z.string().nullable(),
  translation: bioBlockTranslationSchema.strip().nullable(),
  extra: bioBlockExtraSchema.strip().nullable().default(null),
  hasShortLink: z.literal(true),
})

// The opaque one goes first: a plain record would match too, without the flag,
// and saving that block would then remove its short link.
export const BioBlockResponse = z.union([OpaqueBioBlockRecord, BioBlockRecord])

export const BioPageWithBlocksResponse = z.object({
  page: BioPageRecord,
  blocks: z.array(BioBlockResponse),
})

/**
 * A whole page on its own: what a draft, a version, a copy, a template and an
 * exported file are.
 */
export const bioDocumentSchema = z
  .object({ page: bioPagePutSchema, blocks: bioDocumentBlocksSchema })
  .strict()

export const bioDocumentPutSchema = bioDocumentSchema
  .extend({
    /** `page.updated_at` the edit started from; null when no page existed. */
    revision: z.string().datetime({ offset: true }).nullable(),
  })
  .strict()

/** A document as it is stored: it can come from another release. */
export const StoredBioDocument = z.object({
  page: storedBioPageSchema,
  blocks: z.array(
    z.object({ id: bioIdSchema.nullable(), fields: storedBioBlockPatchSchema })
  ),
})

/** What surrounds a page; see `bioSettingsPatchSchema`. */
export const BioPageSettings = z.object({
  visibility: z.enum(["public", "unlisted"]),
  has_password: z.boolean(),
  takeover: z
    .object({ url: z.string(), until: z.coerce.date().nullable() })
    .nullable(),
  project: z.string().nullable(),
  /** Whether `/avatar-png` gives the photo without background of the main page. */
  cutout_public: z.boolean(),
  has_draft: z.boolean(),
  /** When the draft replaces the page by itself. */
  publish_at: z.coerce.date().nullable(),
  /** Opens the draft without an account, as `?draft=`. */
  draft_token: z.string().nullable(),
})

export const BioVersion = z.object({
  id: z.number(),
  /** When this version was replaced by the next one. */
  saved_at: z.coerce.date(),
  /** Who replaced it. */
  actor: z.string().nullable(),
  blocks: z.number(),
})

export const BioPageSummary = z.object({
  id: bioIdSchema,
  /** Null for the main page. */
  slug: z.string().nullable(),
  display_name: z.string(),
  is_published: z.boolean(),
  updated_at: z.coerce.date(),
  /** Page views over the last 30 days. */
  views: z.number(),
  visibility: z.enum(["public", "unlisted"]),
  has_password: z.boolean(),
  has_draft: z.boolean(),
  publish_at: z.coerce.date().nullable(),
  project: z.string().nullable(),
  /** Whether it shows the photo of the main page. */
  main_photo: z.boolean(),
  /** Its name in the menu that joins the pages. */
  menu: z.string(),
})

export type BioPageSummary = z.infer<typeof BioPageSummary>

export type BioDocument = z.infer<typeof bioDocumentSchema>
export type StoredBioDocument = z.infer<typeof StoredBioDocument>
export type BioPageSettings = z.infer<typeof BioPageSettings>
export type BioVersion = z.infer<typeof BioVersion>
export type BioDocumentPutInput = z.infer<typeof bioDocumentPutSchema>
export type BioPagePutInput = z.infer<typeof bioPagePutSchema>
export type OpaqueBioBlock = z.infer<typeof OpaqueBioBlockRecord>
export type BioBlockApiResponse = z.infer<typeof BioBlockResponse>
export type BioPageWithBlocksApiResponse = z.infer<
  typeof BioPageWithBlocksResponse
>

const viewCounts = z.array(z.object({ value: z.string(), views: z.number() }))

export const bioContract = c.router({
  stats: {
    method: "GET",
    path: "/bio/stats",
    responses: {
      200: z.object({
        views: z.number(),
        unique_views: z.number(),
        /** Through short links. Null for callers without `urls:read`. */
        clicks: z.number().nullable(),
        /** On all other blocks. */
        direct_clicks: z.number(),
      }),
    },
    summary: "Get bio page views and clicks over the last 30 days",
  },
  traffic: {
    method: "GET",
    path: "/bio/traffic",
    responses: {
      200: z.object({
        /** Days without views are left out. */
        days: z.array(
          z.object({
            date: z.string(),
            views: z.number(),
            unique_views: z.number(),
          })
        ),
        /** A site, the `?src=` or `utm_source` of the address, or "Direct". */
        sources: viewCounts,
        devices: viewCounts,
        countries: viewCounts,
      }),
    },
    summary:
      "Get bio page views over the last 30 UTC days by day, source, device and country",
  },
  blockClicks: {
    method: "GET",
    path: "/bio/block-clicks",
    responses: { 200: z.record(z.string(), z.number()) },
    summary:
      "Get clicks per bio block over the last 30 UTC days; short link blocks need urls:read",
  },
  clickCounts: {
    method: "POST",
    path: "/bio/clicks",
    body: z.object({ ids: z.array(bioIdSchema) }),
    responses: {
      413: APIError,
      200: z.record(z.string(), z.number()),
      400: APIError,
    },
    summary: "Get bio clicks per URL over the last 30 UTC days",
  },
  listPages: {
    method: "GET",
    path: "/bio/pages",
    responses: { 200: z.array(BioPageSummary) },
    summary: "List the bio pages, the main one first",
  },
  createPage: {
    method: "POST",
    path: "/bio/pages",
    body: z
      .object({
        slug: bioSlugSchema,
        /** Slug of the page to copy with its blocks; null is the main one. */
        from: z.string().max(25).nullable().optional(),
        /** What to start from, such as an exported page. */
        document: bioDocumentSchema.optional(),
        project: projectName.nullable().optional(),
      })
      .strict(),
    responses: {
      413: APIError,
      201: BioPageRecord,
      400: APIError,
      404: APIError,
      409: APIError,
    },
    summary:
      "Create a draft page at /p/<slug>: with the profile and look of the main one and its photo, as a copy, or from a document",
  },
  movePages: {
    method: "PATCH",
    path: "/bio/pages",
    body: bioMoveSchema,
    responses: { 413: APIError, 204: z.void(), 400: APIError, 404: APIError },
    summary:
      "Put bio pages in a project, or take them out of theirs with null, and choose their place. Or choose for all of them whether they show the photo of the main page",
  },
  listFolders: {
    method: "GET",
    path: "/bio/folders",
    responses: { 200: z.array(z.string()) },
    summary: "List the projects of the bio pages in order, also empty ones",
  },
  setFolders: {
    method: "PUT",
    path: "/bio/folders",
    body: bioFoldersSchema,
    responses: { 413: APIError, 204: z.void(), 400: APIError },
    summary:
      "Set the order of the projects of the bio pages. New names make empty projects, and empty ones left out are removed",
  },
  createFolder: {
    method: "POST",
    path: "/bio/folders",
    body: bioFolderSchema,
    responses: { 413: APIError, 204: z.void(), 400: APIError, 404: APIError },
    summary:
      "Make a project for bio pages and put pages in it, in one step. One that is there already is kept",
  },
  moveFolder: {
    method: "PATCH",
    path: "/bio/folders",
    body: bioFolderMoveSchema,
    responses: { 413: APIError, 204: z.void(), 400: APIError, 404: APIError },
    summary: "Put a project of the bio pages before another one, or last",
  },
  sortFolder: {
    method: "POST",
    path: "/bio/folders/sort",
    body: bioFolderNameSchema,
    responses: { 413: APIError, 204: z.void(), 400: APIError, 404: APIError },
    summary: "Sort the bio pages of a project by address",
  },
  removeFolder: {
    method: "POST",
    path: "/bio/folders/remove",
    body: bioFolderNameSchema,
    responses: {
      413: APIError,
      200: removedFolderSchema,
      400: APIError,
      404: APIError,
    },
    summary:
      "Take all bio pages out of a project and remove it from the list. The answer can be sent to /bio/folders/restore",
  },
  restoreFolder: {
    method: "POST",
    path: "/bio/folders/restore",
    body: removedFolderSchema,
    responses: { 413: APIError, 204: z.void(), 400: APIError },
    summary:
      "Undo the removal of a project. Pages that are in another one by now stay there",
  },
  renamePage: {
    method: "PATCH",
    path: "/bio/pages/:slug",
    pathParams: z.object({ slug: z.string() }),
    body: z.object({ slug: bioSlugSchema }).strict(),
    responses: {
      413: APIError,
      200: BioPageRecord,
      400: APIError,
      404: APIError,
      409: APIError,
    },
    summary: "Change the address of a bio page",
  },
  deletePage: {
    method: "DELETE",
    path: "/bio/pages/:slug",
    pathParams: z.object({ slug: z.string() }),
    responses: { 204: z.void(), 404: APIError },
    summary: "Delete a bio page and its blocks; the main one stays",
  },
  previewFeed: {
    method: "GET",
    path: "/bio/feed",
    query: z.object({ url: bioFeedUrlSchema }),
    responses: {
      200: z.object({
        title: z.string(),
        url: z.string(),
        published: z.string().nullable(),
      }),
      400: APIError,
    },
    summary: "Read the newest entry of an RSS or Atom feed",
  },
  getPage: {
    method: "GET",
    path: "/bio/page",
    query: bioPageQuerySchema,
    responses: {
      200: BioPageWithBlocksResponse,
      404: APIError,
    },
    summary: "Get a bio page and all its blocks",
  },
  upsertPage: {
    method: "PUT",
    path: "/bio/page",
    query: bioPageQuerySchema,
    body: bioPagePutSchema,
    responses: {
      413: APIError,
      200: BioPageRecord,
      400: APIError,
      404: APIError,
    },
    summary: "Replace a bio page, creating the main one if missing",
  },
  patchPage: {
    method: "PATCH",
    path: "/bio/page",
    query: bioPageQuerySchema,
    body: bioPagePatchSchema,
    responses: {
      413: APIError,
      200: BioPageRecord,
      400: APIError,
      404: APIError,
    },
    summary:
      "Change only the given fields of a bio page, creating the main one if missing",
  },
  saveDocument: {
    method: "PUT",
    path: "/bio/document",
    query: bioPageQuerySchema,
    body: bioDocumentPutSchema,
    responses: {
      413: APIError,
      200: BioPageWithBlocksResponse,
      400: APIError,
      404: APIError,
      409: APIError,
    },
    summary: "Save a bio page and all its blocks in one transaction",
  },
  getSettings: {
    method: "GET",
    path: "/bio/settings",
    query: bioPageQuerySchema,
    responses: { 200: BioPageSettings, 404: APIError },
    summary: "Get who can open a bio page, its redirect and its draft",
  },
  patchSettings: {
    method: "PATCH",
    path: "/bio/settings",
    query: bioPageQuerySchema,
    body: bioSettingsPatchSchema,
    responses: {
      413: APIError,
      200: BioPageSettings,
      400: APIError,
      404: APIError,
    },
    summary:
      "Hide a bio page from search engines, protect it, send it elsewhere for a while, put it in a project, or publish the photo without background of the main one",
  },
  getDraft: {
    method: "GET",
    path: "/bio/draft",
    query: bioPageQuerySchema,
    responses: { 200: StoredBioDocument, 404: APIError },
    summary: "Get the changes kept apart from the page visitors see",
  },
  putDraft: {
    method: "PUT",
    path: "/bio/draft",
    query: bioPageQuerySchema,
    body: bioDocumentSchema
      .extend({
        /** When it replaces the page by itself; null waits for a save. */
        publish_at: z.string().datetime({ offset: true }).nullable(),
      })
      .strict(),
    responses: {
      413: APIError,
      200: BioPageSettings,
      400: APIError,
      404: APIError,
    },
    summary:
      "Keep changes apart from the page visitors see, or schedule when they replace it",
  },
  deleteDraft: {
    method: "DELETE",
    path: "/bio/draft",
    query: bioPageQuerySchema,
    responses: { 204: z.void(), 404: APIError },
    summary: "Discard the draft of a bio page and its schedule",
  },
  listVersions: {
    method: "GET",
    path: "/bio/versions",
    query: bioPageQuerySchema,
    responses: { 200: z.array(BioVersion), 404: APIError },
    summary: "List earlier versions of a bio page, newest first",
  },
  getVersion: {
    method: "GET",
    path: "/bio/versions/:id",
    pathParams: z.object({ id: bioBlockIdParamSchema }),
    responses: { 200: StoredBioDocument, 404: APIError },
    summary:
      "Get an earlier version of a bio page; save it as the document to bring it back",
  },
  uploadAsset: {
    method: "POST",
    path: "/bio/assets",
    body: z.object({ data: z.string().max(1_400_000) }).strict(),
    responses: {
      413: APIError,
      201: z.object({ url: z.string() }),
      400: APIError,
    },
    summary:
      "Upload a base64 WebP, PNG or JPEG image of at most 1 MiB and 4096 pixels per side",
  },
  createUpload: {
    method: "POST",
    path: "/bio/uploads",
    body: z.object({}).strict(),
    responses: {
      413: APIError,
      201: z.object({
        url: z.string(),
        method: z.literal("POST"),
        headers: z.object({ Authorization: z.string() }),
        expires_at: z.string(),
        max_bytes: z.number(),
        max_pixels: z.number(),
        resized_to: z.number(),
        curl: z.string(),
      }),
      503: APIError,
    },
    summary:
      "Get a permission to upload one image as raw bytes, without base64: it works once, for a few minutes, and the answer to the upload has the path of the image",
  },
  fetchCover: {
    method: "POST",
    path: "/bio/covers",
    body: z
      .object({
        url: z
          .string()
          .max(2048)
          .refine(isSafeHttpUrl, "Only web links have a picture"),
      })
      .strict(),
    responses: {
      413: APIError,
      201: z.object({ url: z.string() }),
      400: APIError,
    },
    summary:
      "Store a copy of the picture of a web page, video or song, to use as image_url of a block",
  },
  createBlock: {
    method: "POST",
    path: "/bio/blocks",
    query: bioPageQuerySchema,
    body: bioBlockSchema,
    responses: {
      413: APIError,
      201: BioBlockRecord,
      400: APIError,
      404: APIError,
    },
    summary: "Append a new block to a bio page",
  },
  updateBlock: {
    method: "PATCH",
    path: "/bio/blocks/:id",
    pathParams: z.object({ id: bioBlockIdParamSchema }),
    body: bioBlockPatchSchema,
    responses: {
      413: APIError,
      200: BioBlockResponse,
      400: APIError,
      404: APIError,
    },
    summary: "Partially update a bio block",
  },
  deleteBlock: {
    method: "DELETE",
    path: "/bio/blocks/:id",
    pathParams: z.object({ id: bioBlockIdParamSchema }),
    responses: {
      204: z.void(),
      404: APIError,
    },
    summary: "Delete a bio block",
  },
  reorderBlocks: {
    method: "PUT",
    path: "/bio/blocks/order",
    query: bioPageQuerySchema,
    body: bioOrderSchema,
    responses: { 413: APIError, 204: z.void(), 400: APIError, 404: APIError },
    summary: "Reorder all blocks of a bio page",
  },
})
