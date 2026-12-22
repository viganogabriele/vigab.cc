import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { GetUrlsQueryParams } from "./schemas"
import {
  bioBlockPatchSchema,
  bioIdSchema,
  bioPagePatchSchema,
  bioPageQuerySchema,
  bioSlugSchema,
  createUrlSchema,
  destinationSchema,
  linkAccessSchema,
  linkPreviewSchema,
  linkSettingsSchema,
  newShortCodeValidator,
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

const link = (shortCode: string) => `/urls/${encodeURIComponent(shortCode)}`

async function result(response: Response) {
  const text = response.status === 204 ? "Done" : await response.text()
  return {
    content: [{ type: "text" as const, text }],
    isError: !response.ok,
  }
}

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
    "Replace the rules that send some visitors to another destination by country (ISO two-letter codes) and device. The first match wins; everyone else gets the normal destination. An empty list removes them.",
    WRITE,
    {
      shortCode: primaryCode,
      targets: linkSettingsSchema.shape.targets.unwrap(),
    },
    ({ shortCode, targets }) => api("PATCH", link(shortCode), { targets })
  )
  tool(
    "delete_link",
    "Permanently delete a short link with its aliases, tags and analytics.",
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
    (i) => api("DELETE", `${link(i.shortCode)}/aliases/${i.aliasCode}`)
  )
  tool(
    "promote_alias",
    "Make an alias the primary short code of its link.",
    WRITE,
    { shortCode: code, aliasCode: shortCodeValidator },
    (i) =>
      api("POST", `${link(i.shortCode)}/aliases/${i.aliasCode}/promote`, {})
  )
  tool(
    "get_link_analytics",
    "Get aggregated clicks, unique visitors, countries, referring sites and devices of a link.",
    READ,
    { shortCode: code },
    (i) => api("GET", `${link(i.shortCode)}/analytics`)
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
    "Create an empty draft bio page at /p/<slug>, with the profile and look of the main one.",
    WRITE,
    { slug: bioSlugSchema },
    (input) => api("POST", "/bio/pages", input)
  )
  tool(
    "rename_bio_page",
    "Change the address of a bio page. The old address stops working.",
    DESTRUCTIVE,
    { slug: z.string().max(25), newSlug: bioSlugSchema },
    ({ slug, newSlug }) =>
      api("PATCH", `/bio/pages/${encodeURIComponent(slug)}`, { slug: newSlug })
  )
  tool(
    "delete_bio_page",
    "Delete a bio page and all its blocks. The main page cannot be deleted.",
    DESTRUCTIVE,
    { slug: z.string().max(25) },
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
    "add_bio_block",
    'Append a block. link and social need url_id (a short link id) or direct_url; image needs image_url; embed needs direct_url with a YouTube, Spotify or Cal.com link; feed needs direct_url with an RSS or Atom feed; countdown needs event_at; contributions uses title for GitHub login and subtitle for flat or skyline; location uses title for city, subtitle for latitude,longitude rounded to tenths and content for IANA time zone; stats content has 2-4 lines Label=42, Label=stars:owner/repo, Label=repos:login or Label=clicks (requires look.publish_clicks); now shows content and last update; tech content is comma-separated React, TypeScript, Python, Docker, PostgreSQL, GitHub, Next.js, Rust, Node.js, Go; activity content is owner/repo for public releases; terminal content uses one line per command, e.g. projects=My projects, cv=..., contact=..., help=...; experience has title (role), subtitle (organization), period like "2024 – now" and content. link and embed can show an image_url, and look.object document shows an A4 first-page image, stack uses look.second and look.third for additional images, look.phone_image overrides the phone cover. bento_size is columns x rows of the grid, with 2x0 and 4x0 thin strips. look.phone changes size, cards, corners or object on phones only, look.show keeps a card to phones or larger screens, and look.effect makes it move.',
    WRITE,
    {
      ...bioBlockPatchSchema.shape,
      page,
      block_type: bioBlockPatchSchema.shape.block_type.unwrap(),
    },
    ({ page, ...input }) => api("POST", `/bio/blocks${on(page)}`, input)
  )
  tool(
    "upload_bio_image",
    "Upload raw base64 PNG, JPEG or WebP (1 MiB, 4096 pixels per side) with editor permissions. Returns a local image URL.",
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
    "See add_bio_block for widget settings and upload_bio_image for local picture URLs. Change some fields of a block, e.g. is_active to hide it, or look to give one card its own style and a 3D object (look replaces the previous one).",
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
