import { z } from "zod"
import {
  API_SCOPES,
  type bioBlockPatchSchema,
  bioBlockRecordFields,
  type bioBlockSchema,
  bioIdSchema,
  type bioPageSchema,
  linkTargetSchema,
  makeBioBlockSchema,
  storedBioPageSchema,
} from "./validations"

export const URLRecord = z.object({
  id: z.coerce.number(),
  is_custom: z.boolean(),
  is_starred: z.boolean().default(false),
  tags: z.array(z.string()).optional().default([]),
  original_url: z.string().url(),
  short_code: z.string().max(25),
  created_at: z.coerce.date(),
  updated_at: z.coerce.date(),
  click_count: z.number().int().nonnegative(),
  last_clicked_at: z.coerce.date().nullable().optional().default(null),
  aliases: z.array(z.string()).optional().default([]),
  active_from: z.coerce.date().nullable().default(null),
  expires_at: z.coerce.date().nullable().default(null),
  /** Where the link goes while it is not available. */
  fallback_url: z.string().nullable().default(null),
  max_clicks: z.number().int().positive().nullable().default(null),
  /** Clicks taken since the limit was set. */
  limited_clicks: z.number().int().nonnegative().default(0),
  has_password: z.boolean().default(false),
  /** Last daily check of the destination. */
  checked_at: z.coerce.date().nullable().default(null),
  check_status: z.number().int().nullable().default(null),
  /** Why the last check failed; null when the destination answered. */
  check_error: z.string().nullable().default(null),
  /** Failed checks in a row. Two or more mean the link is broken. */
  check_failures: z.number().int().nonnegative().default(0),
  /** Card shown by chats and social networks. */
  og_title: z.string().nullable().default(null),
  og_description: z.string().nullable().default(null),
  og_image: z.string().nullable().default(null),
  /** Other destinations by country and device; the first match wins. */
  targets: z.array(linkTargetSchema).default([]),
  /** Bio blocks that use this link. `page` is null for the main page. */
  bio: z
    .array(z.object({ page: z.string().nullable(), visible: z.boolean() }))
    .default([]),
})
export const URLRecords = z.array(URLRecord)

export const AliasRecord = z.object({
  id: z.coerce.number(),
  url_id: z.coerce.number(),
  alias_code: z.string().max(25),
  created_at: z.coerce.date(),
})
export const AliasRecords = z.array(AliasRecord)

export const ApiTokenRecord = z.object({
  id: z.number().int(),
  name: z.string(),
  /** Last characters of the token, to tell tokens apart. */
  hint: z.string(),
  scopes: z.array(z.enum(API_SCOPES)),
  created_at: z.coerce.date(),
  expires_at: z.coerce.date().nullable(),
  last_used_at: z.coerce.date().nullable(),
})
export type ApiTokenRecord = z.infer<typeof ApiTokenRecord>

export type UrlRecord = z.infer<typeof URLRecord>
export type UrlRecords = z.infer<typeof URLRecords>
export type AliasRecord = z.infer<typeof AliasRecord>
export type AliasRecords = z.infer<typeof AliasRecords>

// ── Analytics (privacy-preserving, aggregated) ───────────────────────────────

export const AnalyticsBucketPoint = z.object({
  bucketStart: z.coerce.date(),
  clicks: z.number().int().nonnegative(),
  unique: z.number().int().nonnegative(),
})

export const AnalyticsCountryPoint = z.object({
  countryCode: z.string(),
  clicks: z.number().int().nonnegative(),
})

export const AnalyticsBreakdownPoint = z.object({
  value: z.string(),
  clicks: z.number().int().nonnegative(),
})

export const AnalyticsScope = z.object({
  // "link" (whole link), "primary" (short_code route), "source:bio",
  // "source:qr", or an alias code
  key: z.string(),
  // -3 = QR source, -2 = bio source, -1 = link, 0 = primary short_code, >0 = url_aliases.id
  aliasId: z.number().int(),
  label: z.string(),
  /** Clicks in the charts and breakdowns below. */
  totalClicks: z.number().int().nonnegative(),
  /** Every click ever, also from before the detailed counts existed. */
  lifetimeClicks: z.number().int().nonnegative(),
  uniqueToday: z.number().int().nonnegative(),
  hourly: z.array(AnalyticsBucketPoint),
  daily: z.array(AnalyticsBucketPoint),
  monthly: z.array(AnalyticsBucketPoint),
  countries: z.array(AnalyticsCountryPoint),
  /** Host names, or "Direct" and "Other". */
  referrers: z.array(AnalyticsBreakdownPoint),
  /** "Mobile", "Tablet", "Desktop", "Bot" or "Unknown". */
  devices: z.array(AnalyticsBreakdownPoint),
})

export const AnalyticsResult = z.object({
  shortCode: z.string(),
  generatedAt: z.coerce.date(),
  scopes: z.array(AnalyticsScope),
})

export type AnalyticsBucketPoint = z.infer<typeof AnalyticsBucketPoint>
export type AnalyticsCountryPoint = z.infer<typeof AnalyticsCountryPoint>
export type AnalyticsScope = z.infer<typeof AnalyticsScope>
export type AnalyticsResult = z.infer<typeof AnalyticsResult>

export const PaginatedUrlsResponse = z.object({
  urls: z.array(URLRecord),
  pagination: z.object({
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
    total: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
  }),
})

export const ImportResult = z.object({
  created: z.array(z.string()),
  errors: z.array(z.object({ line: z.number().int(), error: z.string() })),
})
export type ImportResult = z.infer<typeof ImportResult>

/** In a query string "false" is text, which plain coercion reads as true. */
const queryFlag = z.preprocess(
  (value) => (value === "false" || value === "0" ? false : value),
  z.coerce.boolean().optional().default(false)
)

export const GetUrlsQueryParams = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(10),
  search: z.string().optional(),
  sortBy: z
    .enum(["created_at", "updated_at", "click_count", "short_code"])
    .optional()
    .default("created_at"),
  sortOrder: z.enum(["asc", "desc"]).optional().default("desc"),
  // filters by is_starred
  customOnly: queryFlag,
  // filter by a single tag name (URL appears if it owns that tag)
  tag: z.string().optional(),
  // only links whose destination failed the last daily checks
  brokenOnly: queryFlag,
  // "included" is any use; "visible" and "hidden" tell whether visitors see it
  bio: z.enum(["included", "excluded", "visible", "hidden"]).optional(),
})

export type PaginatedUrlsResponse = z.infer<typeof PaginatedUrlsResponse>
export type GetUrlsQueryParams = z.infer<typeof GetUrlsQueryParams>
export type UrlsQueryParams = Partial<GetUrlsQueryParams>

const bioMetadata = z.object({
  id: bioIdSchema,
  created_at: z.coerce.date(),
  updated_at: z.coerce.date(),
})
// Records and responses are not strict: the release still running, and editors
// already open, must be able to read rows with the columns of the next one.
export const BioPageRecord = storedBioPageSchema.extend({
  ...bioMetadata.shape,
  is_root: z.boolean(),
  slug: z.string().nullable(),
})
export const BioBlockRecord = makeBioBlockSchema(
  {
    ...bioMetadata.shape,
    page_id: bioIdSchema,
    position: z.number().int(),
    short_code: z.string().nullable().optional(),
    /**
     * When the short link of a card works, on public pages only. Missing when
     * the card stays visible anyway; see `selectVisibleBlocks`.
     */
    link_window: z
      .object({
        from: z.coerce.date().nullable(),
        until: z.coerce.date().nullable(),
      })
      .nullish(),
  },
  bioBlockRecordFields
)
export type BioPage = z.infer<typeof BioPageRecord>
export type BioBlock = z.infer<typeof BioBlockRecord>
export type BioPageInput = z.input<typeof bioPageSchema>
export type BioBlockInput = z.input<typeof bioBlockSchema>
export type BioBlockPatch = z.input<typeof bioBlockPatchSchema>
/** A page with its blocks, in display order. */
export type RootBioPage = { page: BioPage; blocks: BioBlock[] }
