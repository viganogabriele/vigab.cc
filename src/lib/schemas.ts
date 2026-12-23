import { z } from "zod"
import { qrStyleSchema } from "./qr-config"
import {
  API_SCOPES,
  type bioBlockPatchSchema,
  bioBlockRecordFields,
  type bioBlockSchema,
  bioIdSchema,
  type bioPageSchema,
  linkNoticeSchema,
  linkVariantSchema,
  MAX_CODE_LENGTH,
  makeBioBlockSchema,
  PRESET_KINDS,
  projectName,
  storedBioPageSchema,
  storedLinkTargetSchema,
  WEBHOOK_EVENTS,
} from "./validations"

export const URLRecord = z.object({
  id: z.coerce.number(),
  is_custom: z.boolean(),
  is_starred: z.boolean().default(false),
  tags: z.array(z.string()).optional().default([]),
  original_url: z.string().url(),
  short_code: z.string().max(MAX_CODE_LENGTH),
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
  /** Other destinations for some visitors; the first match wins. */
  targets: z.array(storedLinkTargetSchema).default([]),
  /** Destinations that share the clicks no rule takes. */
  variants: z.array(linkVariantSchema).default([]),
  /** Page shown before the redirect, also the look of the password page. */
  notice: linkNoticeSchema.nullable().default(null),
  /** Opened while the daily check finds the destination broken. */
  backup_url: z.string().nullable().default(null),
  project: z.string().nullable().default(null),
  notes: z.string().nullable().default(null),
  archived_at: z.coerce.date().nullable().default(null),
  track_conversions: z.boolean().default(false),
  /** Bio blocks that use this link. `page` is null for the main page. */
  bio: z
    .array(z.object({ page: z.string().nullable(), visible: z.boolean() }))
    .default([]),
})
export const URLRecords = z.array(URLRecord)

export const AliasRecord = z.object({
  id: z.coerce.number(),
  url_id: z.coerce.number(),
  alias_code: z.string().max(MAX_CODE_LENGTH),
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
  /** Clicks sent to each variant. */
  variants: z.array(AnalyticsBreakdownPoint).default([]),
  /** Scans of each QR code that has its own key. */
  places: z.array(AnalyticsBreakdownPoint).default([]),
})

export const AnalyticsResult = z.object({
  shortCode: z.string(),
  createdAt: z.coerce.date(),
  generatedAt: z.coerce.date(),
  scopes: z.array(AnalyticsScope),
  /** What the destination reported back, by variant when there are some. */
  conversions: z
    .array(
      z.object({
        event: z.string(),
        variant: z.string(),
        total: z.number().int().nonnegative(),
      })
    )
    .default([]),
})

export type AnalyticsBucketPoint = z.infer<typeof AnalyticsBucketPoint>
export type AnalyticsCountryPoint = z.infer<typeof AnalyticsCountryPoint>
export type AnalyticsScope = z.infer<typeof AnalyticsScope>
export type AnalyticsResult = z.infer<typeof AnalyticsResult>

const breakdown = z.array(AnalyticsBreakdownPoint)

/** All links, or one project, over a period and the one before it. */
export const Overview = z.object({
  project: z.string().nullable(),
  days: z.number().int(),
  /** Everything since the first link, so there is no period before. */
  all_time: z.boolean().default(false),
  /** With `all_time`: clicks from before the daily counts existed. */
  undated: z.number().int().default(0),
  from: z.string(),
  to: z.string(),
  totals: z.object({
    clicks: z.number().int(),
    previous: z.number().int(),
    /** Sum of the unique visitors of each link and day. */
    uniques: z.number().int(),
    /** Requests that looked automated, whether or not they are included. */
    bots: z.number().int(),
    scans: z.number().int(),
    views: z.number().int(),
    previous_views: z.number().int(),
  }),
  daily: z.array(
    z.object({
      date: z.string(),
      clicks: z.number().int(),
      previous: z.number().int(),
    })
  ),
  links: z.array(
    z.object({
      short_code: z.string(),
      original_url: z.string(),
      project: z.string().nullable(),
      clicks: z.number().int(),
      previous: z.number().int(),
    })
  ),
  countries: breakdown,
  referrers: breakdown,
  devices: breakdown,
  conversions: breakdown,
  health: z.object({
    links: z.number().int(),
    broken: z.number().int(),
    /** Within a week. */
    expiring: z.number().int(),
    created: z.number().int(),
  }),
})
export type Overview = z.infer<typeof Overview>

/** Clicks or views by name, such as { "IT": 12 }. */
const counts = z.record(z.number().int())

/** Everything that was counted in a period, in one file made to be read by an AI. */
export const StatisticsExport = z.object({
  /** What the numbers mean, for a reader that knows nothing about this site. */
  about: z.array(z.string()),
  domain: z.string(),
  overview: Overview,
  links: z.array(
    z.object({
      short_code: z.string(),
      original_url: z.string(),
      project: z.string().nullable(),
      tags: z.array(z.string()),
      created: z.string(),
      archived: z.boolean(),
      lifetime_clicks: z.number().int(),
      clicks: z.number().int(),
      bots: z.number().int(),
      uniques: z.number().int(),
      daily: counts,
      addresses: counts,
      sources: counts,
      countries: counts,
      referrers: counts,
      devices: counts,
      variants: counts,
      places: counts,
      conversions: counts,
    })
  ),
  /** Null when the reader has no access to the bio. */
  bio_pages: z
    .array(
      z.object({
        slug: z.string().nullable(),
        name: z.string(),
        views: z.number().int(),
        uniques: z.number().int(),
        daily: counts,
        sources: counts,
        devices: counts,
        countries: counts,
        blocks: z.array(
          z.object({
            type: z.string(),
            title: z.string(),
            clicks: z.number().int(),
          })
        ),
      })
    )
    .nullable(),
})
export type StatisticsExport = z.infer<typeof StatisticsExport>

export const SharedReport = z.object({
  id: z.number().int(),
  name: z.string(),
  project: z.string().nullable(),
  created_at: z.coerce.date(),
  expires_at: z.coerce.date().nullable(),
})
export type SharedReport = z.infer<typeof SharedReport>

export const LinkChange = z.object({
  id: z.number().int(),
  short_code: z.string(),
  kind: z.enum(["updated", "deleted"]),
  /** Who did it, when known. */
  actor: z.string().nullable(),
  changed_at: z.coerce.date(),
  can_undo: z.boolean(),
  fields: z.array(
    z.object({ name: z.string(), before: z.unknown(), after: z.unknown() })
  ),
})
export type LinkChange = z.infer<typeof LinkChange>

export const MissingCode = z.object({
  code: z.string(),
  hits: z.number().int(),
  last_day: z.string(),
})
export type MissingCode = z.infer<typeof MissingCode>

export const Project = z.object({
  name: z.string(),
  links: z.number().int(),
  archived: z.number().int(),
  /** Bio pages. */
  pages: z.number().int(),
})
export type Project = z.infer<typeof Project>

export const Preset = z.object({
  kind: z.enum(PRESET_KINDS),
  name: z.string(),
  data: z.record(z.unknown()),
})
export type Preset = z.infer<typeof Preset>

export const FileRecord = z.object({
  name: z.string(),
  filename: z.string(),
  url: z.string(),
  size: z.number().int(),
  created_at: z.coerce.date(),
  /** Whether a link or a bio block leads to it. */
  used: z.boolean(),
})
export type FileRecord = z.infer<typeof FileRecord>

export const QrCodeRecord = z.object({
  id: z.number().int(),
  /** Goes into the address: `?src=qr&q=<key>`. */
  key: z.string(),
  label: z.string(),
  style: qrStyleSchema.nullable(),
  created_at: z.coerce.date(),
  scans: z.number().int(),
  /** Over the last 30 days. */
  recent_scans: z.number().int(),
})
export type QrCodeRecord = z.infer<typeof QrCodeRecord>

export const WebhookRecord = z.object({
  id: z.number().int(),
  url: z.string(),
  events: z.array(z.enum(WEBHOOK_EVENTS)),
  created_at: z.coerce.date(),
  last_at: z.coerce.date().nullable(),
  last_status: z.number().int().nullable(),
  last_error: z.string().nullable(),
  waiting: z.number().int(),
})
export type WebhookRecord = z.infer<typeof WebhookRecord>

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
  project: projectName.optional(),
  // without it, archived links are left out
  archived: z.enum(["only", "included"]).optional(),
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
