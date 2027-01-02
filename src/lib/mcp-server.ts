import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { MAX_UPLOAD_BYTES, UPLOAD_SIDE } from "./bio-assets"
import { bioDocumentSchema } from "./bio-contract"
import { QR_LOOK_NAMES } from "./qr-config"
import { GetUrlsQueryParams } from "./schemas"
import {
  BIO_QR_MAX_BYTES,
  BIO_QR_SIZES,
  bioBlockPatchSchema,
  bioFolderMoveSchema,
  bioFolderNameSchema,
  bioFolderSchema,
  bioFoldersSchema,
  bioIdSchema,
  bioMoveFields,
  bioPagePatchSchema,
  bioPageQuerySchema,
  bioSettingsPatchSchema,
  bioSlugSchema,
  bulkEditSchema,
  createUrlSchema,
  destinationSchema,
  linkAccessSchema,
  linkPreviewSchema,
  linkSettingsSchema,
  newShortCodeValidator,
  projectName,
  qrCodeSchema,
  shortCodeValidator,
  tagSchema,
} from "./validations"

export type ApiCall = (
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown
) => Promise<Response>

const code = shortCodeValidator.describe("Short code or alias of the link")
const primaryCode = shortCodeValidator.describe(
  "Primary short code of the link (not an alias)"
)
// "." and ".." would be resolved as path segments and hit another route.
const tagName = tagSchema.shape.tagName.refine(
  (tag) => tag !== "." && tag !== "..",
  "Invalid tag name"
)
// Unlike the API, an empty slug means the main page: clients may send one.
const page = z
  .string()
  .max(25)
  .optional()
  .describe(bioPageQuerySchema.shape.page.description ?? "")
/** Query string that picks a bio page. */
const on = (slug?: string) => (slug ? `?page=${encodeURIComponent(slug)}` : "")
const blockId = bioIdSchema.describe("Block id, from get_bio")

const changeId = z.number().int().positive()

/** Path with its query; empty values are left out. */
function withQuery(
  path: string,
  query: Record<string, string | number | boolean | undefined>
) {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(query))
    if (value !== undefined) params.set(name, String(value))
  return params.size ? `${path}?${params}` : path
}

const link = (shortCode: string) => `/urls/${encodeURIComponent(shortCode)}`

async function result(response: Response) {
  const text = response.status === 204 ? "Done" : await response.text()
  return {
    content: [{ type: "text" as const, text }],
    isError: !response.ok,
  }
}

const period = z
  .union([z.literal("all"), z.number().int().min(1).max(365)])
  .default(30)
  .describe('How many days back from today, or "all" since the first link')
const READ = { readOnlyHint: true }
const WRITE = { readOnlyHint: false, destructiveHint: false }
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true }

/** MCP tools over the REST API: validation and cache handling stay there. */
export function createMcpServer(api: ApiCall, domain: string) {
  const server = new McpServer(
    { name: "vigab.cc", version: "1.0.0" },
    {
      instructions: `Manage the short links and the bio page of ${domain}. Short URLs are https://${domain}/<code>. The main bio page is https://${domain}/, others are https://${domain}/p/<slug>.`,
    }
  )

  function tool<Shape extends z.ZodRawShape>(
    name: string,
    description: string,
    annotations: typeof READ | typeof WRITE | typeof DESTRUCTIVE,
    inputSchema: Shape,
    run: (input: z.objectOutputType<Shape, z.ZodTypeAny>) => Promise<Response>
  ) {
    server.registerTool(
      name,
      { description, annotations, inputSchema: z.object(inputSchema).strict() },
      // biome-ignore lint/suspicious/noExplicitAny: the SDK validates input
      async (input: any) => result(await run(input))
    )
  }

  // ── Short links ──────────────────────────────────────────────────────────

  tool(
    "list_links",
    "List and search short links, paginated. customOnly keeps starred links, brokenOnly those whose destination stopped answering.",
    READ,
    GetUrlsQueryParams.shape,
    (input) => {
      const query = new URLSearchParams()
      for (const [key, value] of Object.entries(input)) {
        // The API coerces any non-empty string to true, so never send "false".
        if (value !== undefined && value !== false)
          query.set(key, String(value))
      }
      return api("GET", `/urls?${query}`)
    }
  )
  tool("get_link", "Get one short link.", READ, { shortCode: code }, (i) =>
    api("GET", link(i.shortCode))
  )
  tool(
    "create_link",
    "Create a short link. Without shortCode one is generated.",
    WRITE,
    createUrlSchema.shape,
    (input) => api("POST", "/urls", input)
  )
  tool(
    "update_link",
    "Change where a short link points.",
    DESTRUCTIVE,
    { shortCode: primaryCode, url: destinationSchema },
    ({ shortCode, url }) => api("PUT", link(shortCode), { url })
  )
  tool(
    "star_link",
    "Star or unstar a short link.",
    WRITE,
    { shortCode: primaryCode, is_starred: z.boolean() },
    ({ shortCode, is_starred }) => api("PATCH", link(shortCode), { is_starred })
  )
  tool(
    "set_link_access",
    "Change when and how a link can be opened: online window, click limit, password and fallback destination. Only the given fields change; null removes one. expires_in_minutes counts from now, 0 turns the link off.",
    WRITE,
    { shortCode: primaryCode, ...linkAccessSchema.shape },
    ({ shortCode, ...access }) => api("PATCH", link(shortCode), access)
  )
  tool(
    "set_link_preview",
    "Set the title, description and image that chats and social networks show for a link. Only the given fields change; null removes one.",
    WRITE,
    { shortCode: primaryCode, ...linkPreviewSchema.shape },
    ({ shortCode, ...preview }) => api("PATCH", link(shortCode), preview)
  )
  tool(
    "set_link_targets",
    "Replace the rules that send some visitors to another destination, by country (ISO two-letter codes), device, system, language, source, weekday, hours or dates. The first match wins; everyone else gets the normal destination. An empty list removes them.",
    WRITE,
    {
      shortCode: primaryCode,
      targets: linkSettingsSchema.shape.targets.unwrap(),
    },
    ({ shortCode, targets }) => api("PATCH", link(shortCode), { targets })
  )
  tool(
    "set_link_options",
    "Change how a link is organized and what happens on the way: project, private notes, archive, a backup destination for when the normal one is broken, a page shown before the redirect (notice), destinations that share the clicks by weight (variants, at least two, [] removes them) and conversion tracking. Only the given fields change; null removes one.",
    WRITE,
    {
      shortCode: primaryCode,
      ...linkSettingsSchema.pick({
        project: true,
        notes: true,
        archived: true,
        backup_url: true,
        notice: true,
        variants: true,
        track_conversions: true,
      }).shape,
    },
    ({ shortCode, ...options }) => api("PATCH", link(shortCode), options)
  )
  tool(
    "edit_links",
    "Change many links at once: add or remove tags, set the project, archive, replace a piece of their destinations, or delete them.",
    DESTRUCTIVE,
    bulkEditSchema.shape,
    (input) => api("POST", "/bulk", input)
  )
  tool(
    "find_duplicate_links",
    "Find links that already lead to an address, before creating another.",
    READ,
    { url: destinationSchema },
    ({ url }) => api("GET", withQuery("/duplicates", { url }))
  )
  tool(
    "delete_link",
    "Delete a short link with its aliases, tags and analytics. undo_change brings back the link, not its analytics.",
    DESTRUCTIVE,
    { shortCode: primaryCode },
    (i) => api("DELETE", link(i.shortCode))
  )
  tool("list_tags", "List all tags in use.", READ, {}, () =>
    api("GET", "/tags")
  )
  tool(
    "add_tag",
    "Add a tag to a link.",
    WRITE,
    { shortCode: code, tagName },
    (i) => api("POST", `${link(i.shortCode)}/tags`, { tagName: i.tagName })
  )
  tool(
    "remove_tag",
    "Remove a tag from a link.",
    DESTRUCTIVE,
    { shortCode: code, tagName },
    (i) =>
      api(
        "DELETE",
        `${link(i.shortCode)}/tags/${encodeURIComponent(i.tagName)}`
      )
  )
  tool(
    "add_alias",
    "Add another code for a link. If the alias is an existing short link, it is merged into this one.",
    DESTRUCTIVE,
    { shortCode: code, aliasCode: newShortCodeValidator },
    (i) =>
      api("POST", `${link(i.shortCode)}/aliases`, { aliasCode: i.aliasCode })
  )
  tool(
    "remove_alias",
    "Remove an alias; its short URL stops working.",
    DESTRUCTIVE,
    { shortCode: code, aliasCode: shortCodeValidator },
    (i) =>
      api(
        "DELETE",
        `${link(i.shortCode)}/aliases/${encodeURIComponent(i.aliasCode)}`
      )
  )
  tool(
    "promote_alias",
    "Make an alias the primary short code of its link.",
    WRITE,
    { shortCode: code, aliasCode: shortCodeValidator },
    (i) =>
      api(
        "POST",
        `${link(i.shortCode)}/aliases/${encodeURIComponent(i.aliasCode)}/promote`,
        {}
      )
  )
  tool(
    "get_link_analytics",
    "Get aggregated clicks, unique visitors, countries, referring sites and devices of a link.",
    READ,
    { shortCode: code },
    (i) => api("GET", `${link(i.shortCode)}/analytics`)
  )

  tool(
    "get_overview",
    "Get clicks, scans, conversions and top links of all links or one project, next to the period before.",
    READ,
    {
      days: period,
      project: projectName.optional(),
    },
    (input) => api("GET", withQuery("/overview", input))
  )
  tool(
    "export_statistics",
    "Get everything that was counted in a period in one answer: the overview, then every link and bio page with days, countries, sites, devices and sources. Best for an analysis; it can be long, so use get_overview for a quick look.",
    READ,
    {
      days: period,
      project: projectName.optional(),
    },
    (input) => api("GET", withQuery("/export/statistics", input))
  )
  tool(
    "list_changes",
    "List changes and deletions of links, newest first: what changed, when and who did it.",
    READ,
    { shortCode: code.optional(), before: changeId.optional() },
    (input) => api("GET", withQuery("/history", input))
  )
  tool(
    "undo_change",
    "Take back a change of a link, or bring back a deleted one. The id is from list_changes.",
    DESTRUCTIVE,
    { id: changeId },
    ({ id }) => api("POST", `/history/${id}/undo`, {})
  )
  tool(
    "list_missing_codes",
    "List addresses people asked for that lead nowhere, such as a misprinted code.",
    READ,
    {},
    () => api("GET", "/missing-codes")
  )
  tool(
    "list_projects",
    "List projects with how many links and bio pages they hold.",
    READ,
    {},
    () => api("GET", "/projects")
  )
  tool(
    "list_qr_codes",
    "List the QR codes of a link, one for each place where it is printed, with their scans.",
    READ,
    { shortCode: code },
    (i) => api("GET", `${link(i.shortCode)}/qr-codes`)
  )
  tool(
    "add_qr_code",
    "Add a QR code of a link for one place, such as a poster, counted on its own.",
    WRITE,
    { shortCode: code, ...qrCodeSchema.shape },
    ({ shortCode, ...input }) =>
      api("POST", `${link(shortCode)}/qr-codes`, input)
  )

  // ── Bio page ─────────────────────────────────────────────────────────────

  tool(
    "list_bio_pages",
    "List the bio pages with their slug, publication and views. The main one has no slug.",
    READ,
    {},
    () => api("GET", "/bio/pages")
  )
  tool(
    "create_bio_page",
    "Create a draft bio page at /p/<slug>: empty with the profile and look of the main one, whose photo it follows (main_photo), a copy of another page (from: its slug, null for the main one), or from a whole document.",
    WRITE,
    {
      slug: bioSlugSchema,
      from: z.string().max(25).nullable().optional(),
      document: bioDocumentSchema.optional(),
      project: projectName.nullable().optional(),
    },
    (input) => api("POST", "/bio/pages", input)
  )
  tool(
    "move_bio_pages",
    "Change many bio pages at once: put them in a project, which the editor shows as a folder (null takes them out of theirs), or make them show the photo of the main page (main_photo). Only what is given changes. The main page has update_bio_settings.",
    DESTRUCTIVE,
    bioMoveFields.shape,
    (input) => api("PATCH", "/bio/pages", input)
  )
  tool(
    "list_bio_folders",
    "List the projects that hold bio pages, in the order of the editor, also empty ones.",
    READ,
    {},
    () => api("GET", "/bio/folders")
  )
  tool(
    "set_bio_folders",
    "Set the order of the projects of the bio pages. New names make empty projects, and empty ones left out are removed; those with pages always stay.",
    DESTRUCTIVE,
    bioFoldersSchema.shape,
    (input) => api("PUT", "/bio/folders", input)
  )
  tool(
    "create_bio_folder",
    "Make a project for bio pages, last in the list, and put pages in it. One that is there already is kept.",
    WRITE,
    bioFolderSchema.shape,
    (input) => api("POST", "/bio/folders", input)
  )
  tool(
    "move_bio_folder",
    "Put a project of the bio pages before another one, or last.",
    WRITE,
    bioFolderMoveSchema.shape,
    (input) => api("PATCH", "/bio/folders", input)
  )
  tool(
    "sort_bio_folder",
    "Sort the bio pages of a project by address, instead of the order they were given.",
    WRITE,
    bioFolderNameSchema.shape,
    (input) => api("POST", "/bio/folders/sort", input)
  )
  tool(
    "remove_bio_folder",
    "Take all bio pages out of a project and remove it from the list. The pages stay, and so do its short links.",
    DESTRUCTIVE,
    bioFolderNameSchema.shape,
    (input) => api("POST", "/bio/folders/remove", input)
  )
  tool(
    "rename_bio_page",
    "Change the address of a bio page. The old address stops working.",
    DESTRUCTIVE,
    {
      slug: z
        .string()
        .min(1)
        .max(25)
        .refine((s) => s !== "." && s !== "..", "Invalid page slug"),
      newSlug: bioSlugSchema,
    },
    ({ slug, newSlug }) =>
      api("PATCH", `/bio/pages/${encodeURIComponent(slug)}`, { slug: newSlug })
  )
  tool(
    "delete_bio_page",
    "Delete a bio page and all its blocks. The main page cannot be deleted.",
    DESTRUCTIVE,
    {
      slug: z
        .string()
        .min(1)
        .max(25)
        .refine((s) => s !== "." && s !== "..", "Invalid page slug"),
    },
    ({ slug }) => api("DELETE", `/bio/pages/${encodeURIComponent(slug)}`)
  )
  tool(
    "get_bio",
    "Get a bio page and all its blocks in display order.",
    READ,
    { page },
    (i) => api("GET", `/bio/page${on(i.page)}`)
  )
  tool(
    "get_bio_stats",
    "Get views and clicks of all bio pages over the last 30 days.",
    READ,
    {},
    () => api("GET", "/bio/stats")
  )
  tool(
    "get_bio_traffic",
    "Get views of all bio pages over the last 30 days by day, source, device and country. Sources are sites, or the name in ?src= of the address.",
    READ,
    {},
    () => api("GET", "/bio/traffic")
  )
  tool(
    "get_bio_block_clicks",
    "Get clicks per bio block over the last 30 days, by block id.",
    READ,
    {},
    () => api("GET", "/bio/block-clicks")
  )
  tool(
    "get_bio_link_clicks",
    "Get clicks coming from the bio page over the last 30 days, per link id.",
    READ,
    { ids: z.array(bioIdSchema).describe("Link ids (url_id)") },
    ({ ids }) => api("POST", "/bio/clicks", { ids })
  )
  tool(
    "update_bio_page",
    "Change the profile, look or publication of a bio page. Only the given fields change; creating the main page needs display_name.",
    DESTRUCTIVE,
    { ...bioPagePatchSchema.shape, page },
    ({ page, ...input }) => api("PATCH", `/bio/page${on(page)}`, input)
  )
  tool(
    "get_bio_settings",
    "Get who can open a bio page, where it leads for a while, its project and its waiting draft.",
    READ,
    { page },
    (i) => api("GET", `/bio/settings${on(i.page)}`)
  )
  tool(
    "update_bio_settings",
    "Hide a bio page from search engines, protect it with a password, send its visitors elsewhere until a date (takeover), put it in a project, or let anyone get the photo without background of the main page at /avatar-png (cutout_public). Only the given fields change; null removes one.",
    DESTRUCTIVE,
    { ...bioSettingsPatchSchema.shape, page },
    ({ page, ...input }) => api("PATCH", `/bio/settings${on(page)}`, input)
  )
  tool(
    "keep_bio_draft",
    "Keep a new version of a bio page apart from the one visitors see. publish_at puts it online by itself at that moment; null waits. Replaces a draft that is already waiting. Start from get_bio, and keep the block ids that stay.",
    DESTRUCTIVE,
    {
      ...bioDocumentSchema.shape,
      publish_at: z.string().datetime({ offset: true }).nullable(),
      page_slug: page,
    },
    ({ page_slug, ...input }) => api("PUT", `/bio/draft${on(page_slug)}`, input)
  )
  tool(
    "discard_bio_draft",
    "Discard the waiting draft of a bio page and its schedule.",
    DESTRUCTIVE,
    { page },
    (i) => api("DELETE", `/bio/draft${on(i.page)}`)
  )
  tool(
    "list_bio_versions",
    "List earlier versions of a bio page, newest first.",
    READ,
    { page },
    (i) => api("GET", `/bio/versions${on(i.page)}`)
  )
  tool(
    "get_bio_version",
    "Get an earlier version of a bio page. keep_bio_draft can bring it back.",
    READ,
    { id: bioIdSchema },
    ({ id }) => api("GET", `/bio/versions/${id}`)
  )
  tool(
    "add_bio_block",
    `Append a block. link and social need url_id (a short link id) or direct_url; image needs image_url; embed needs direct_url with a player, calendar, map or board that opens inside the page (YouTube, Vimeo, Twitch, Spotify, SoundCloud, Apple Music, Cal.com, Calendly, Google Maps, OpenStreetMap, CodePen, Figma, Google Slides); feed needs direct_url with an RSS or Atom feed; countdown and event need event_at, and an event can have extra.ends_at, extra.location and extra.time_zone; faq, gallery and list need extra.items (question and answer, picture, or row with its price in detail); carousel (a 3D ring) and compare (before and after, exactly two) need extra.items with image_url; scratch hides content under foil; marquee runs the 1-20 lines of content past, with subtitle left or right for the direction; contributions uses title for GitHub login and subtitle for flat or skyline; location uses title for city, subtitle for latitude,longitude rounded to tenths and content for IANA time zone; stats content has 2-4 lines Label=42, Label=stars:owner/repo, Label=repos:login or Label=clicks (requires look.publish_clicks); now shows content and last update; tech content is comma-separated React, TypeScript, Python, Docker, PostgreSQL, GitHub, Next.js, Rust, Node.js, Go; activity content is owner/repo for public releases; terminal content uses one line per command, e.g. projects=My projects, cv=..., contact=..., help=...; experience has title (role), subtitle (organization), period like "2024 – now" and content. qr is a QR code that is always visible: without url_id or direct_url it opens the page it is on, with ?src=qr so scans are counted, else that short link (scans counted too) or address (at most ${BIO_QR_MAX_BYTES} bytes); title and subtitle are the words beside it (a 1x1 card shows only the title), extra.qr_style is page (the colors of the page, the default), ${QR_LOOK_NAMES.join(", ")} or a whole QR studio style (its frame and caption are drawn around the code), extra.qr_photo puts the profile photo in the middle, and bento_size, look.phone.size and look.tablet.size can only be ${BIO_QR_SIZES.join(", ")}. link and embed can show an image_url, and look.object document shows an A4 first-page image, stack uses look.second and look.third for additional images, look.phone_image overrides the phone cover, look.centered puts the object of a 2x1 or 4x1 card in the middle and larger (only for short words). bento_size is columns x rows of the grid, with 2x0 and 4x0 thin strips. look.phone and look.tablet change size, cards, corners or object on phones (under 640px) or tablets (640-1023px) only, look.show keeps a card to phones or larger screens, look.tablet.show (on, off) decides for tablets alone, and look.effect makes it move. extra also says who sees a block (contexts: only with ?via=<name>, lang).`,
    WRITE,
    {
      ...bioBlockPatchSchema.shape,
      page,
      block_type: bioBlockPatchSchema.shape.block_type.unwrap(),
    },
    ({ page, ...input }) => api("POST", `/bio/blocks${on(page)}`, input)
  )
  tool(
    "create_bio_upload",
    `Upload an image file you have on disk, at full quality and without base64. Returns a curl command: put the path of a PNG, JPEG or WebP file in it (at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MiB) and run it in your shell. It answers {"url":"/bio-assets/..."}, to use as avatar_url, avatar_cutout_url or image_url. Send the original file: the server shrinks it to ${UPLOAD_SIDE} pixels per side, keeping proportions and transparency. The command works once, for a few minutes: call this again for each image.`,
    WRITE,
    {},
    () => api("POST", "/bio/uploads", {})
  )
  tool(
    "upload_bio_image",
    "Only for small images, or without a shell: for a local file use create_bio_upload, which needs no base64 and keeps the quality. Upload raw base64 PNG, JPEG or WebP (1 MiB, 4096 pixels per side) with editor permissions. Returns a local image URL.",
    WRITE,
    { data: z.string().max(1400000) },
    ({ data }) => api("POST", "/bio/assets", { data })
  )
  tool(
    "fetch_bio_cover",
    "Store a copy of the picture of a web page, YouTube video or Spotify song and return its path, to use as image_url of a link or embed block.",
    WRITE,
    { url: z.string().max(2048) },
    ({ url }) => api("POST", "/bio/covers", { url })
  )
  tool(
    "update_bio_block",
    "See add_bio_block for widget settings and create_bio_upload for local picture URLs. Change some fields of a block, e.g. is_active to hide it, or look to give one card its own style and a 3D object. look and extra replace the previous ones, so send all of their fields: for a qr block, extra.qr_style and extra.qr_photo together. To make a qr block open its own page again, set url_id and direct_url to null.",
    DESTRUCTIVE,
    { id: blockId, ...bioBlockPatchSchema.shape },
    ({ id, ...patch }) => api("PATCH", `/bio/blocks/${id}`, patch)
  )
  tool(
    "delete_bio_block",
    "Delete a block.",
    DESTRUCTIVE,
    { id: blockId },
    ({ id }) => api("DELETE", `/bio/blocks/${id}`)
  )
  tool(
    "reorder_bio_blocks",
    "Set the display order. ids must list every block of the page exactly once.",
    WRITE,
    { ids: z.array(bioIdSchema), page },
    ({ ids, page }) => api("PUT", `/bio/blocks/order${on(page)}`, { ids })
  )

  return server
}
