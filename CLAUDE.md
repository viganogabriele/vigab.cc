# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Purpose

`vigab.cc` is a private URL-shortener. It stores destination URLs in PostgreSQL, redirects `/<shortCode>` (or an alias) to the destination, tracks clicks with privacy-preserving analytics, and provides an authenticated dashboard for managing URLs, aliases, tags, stars, and QR-code downloads.

## Commands

```bash
pnpm install                 # install dependencies (pnpm@10.18.1 required)
pnpm dev                     # Next dev/Turbopack on 127.0.0.1:6111 (LAN: pnpm dev -H 0.0.0.0)
pnpm build                   # production build
pnpm check                   # Biome lint/format check
pnpm check:fix               # apply Biome fixes
pnpm exec biome ci .         # CI's Biome command
pnpm test                    # vitest run against embedded PostgreSQL (PGlite)
pnpm test:watch              # vitest watch mode
pnpm db:migrate              # apply the idempotent schema to the configured DB
```

CI runs `pnpm exec biome ci .`, `pnpm test` and `pnpm run build` with `SKIP_ENV_VALIDATION=true`. On Vercel the build command is `pnpm vercel-build`, which runs `pnpm db:migrate` after a successful production build; preview builds never migrate.

## Architecture

### Entry points

```text
src/app/[shortCode]/route.ts          short links; all the logic is in src/lib/open-link.ts
src/app/[shortCode]/[...path]/route.ts codes with a path, such as /events/2027
src/app/admin/page.tsx                session-gated dashboard
src/app/api/[...ts-rest]/route.ts     authenticated REST implementation, base path /api
src/app/auth/login/route.ts           OIDC PKCE S256 login redirect
src/app/auth/openiddict/route.ts      OIDC callback (also aliased at /auth/callback)
src/app/auth/logout/route.ts          session logout
src/app/session/route.ts              session inspection endpoint
src/app/(bio)/page.tsx          public bio page, also served at /links
src/app/bio-assets/[name]/route.ts    uploaded bio images, read from PostgreSQL
src/app/api/mcp/route.ts              MCP endpoint; tools in src/lib/mcp-server.ts
src/app/api/bio-upload/route.ts       raw bytes of one image, with a token of `POST /bio/uploads`
src/app/api/cron/check-links/route.ts daily job, needs CRON_SECRET (schedule in vercel.json)
src/app/bio-clicks/[id]/route.ts      click beacon of the public bio page
src/app/bio-views/[id]/route.ts       view beacon of a bio page opened from another one
src/app/api/route.tsx                 Scalar API docs at /api
src/app/openapi.json/route.ts         OpenAPI doc generated from contract
src/app/(bio)/contact.vcf/route.ts   public contact card, only when enabled in the editor
src/app/(bio)/preview.png/route.ts   link preview image of the bio page (`bio-image.tsx` draws it)
src/app/(bio)/p/[slug]/page.tsx      other bio pages; /<slug> redirects here
src/app/(bio)/public-page.tsx        what every public bio page shares
src/app/sitemap.ts, robots.ts        published bio pages only
src/app/(bio)/unlock.ts, opened.ts    password of a bio page and its cookie (`lock-cookie.ts`)
src/app/bio-events/[id]/route.ts      calendar file of an event card
src/app/files/[name]/route.ts         uploaded PDFs
src/app/(bio)/avatar/route.ts         photo of the main page at a fixed address
src/app/(bio)/avatar-png/route.ts     the one without background, only when made public
src/app/report/[token]/page.tsx       read-only report, without an account
src/app/badge/[...code]/route.ts      SVG badge for a README
tools/                                command line, browser extension, Raycast, phone shortcuts
```

The script of the `/api` docs page is pinned to an exact version with Subresource Integrity: to update it, change `SCALAR_VERSION` and `SCALAR_INTEGRITY` in `route.tsx` together, as its comment explains.

### Library

```text
src/lib/contract.ts          ts-rest routes — the API source of truth
src/lib/url-service.ts       all DB operations on urls/url_aliases/url_tags
src/lib/open-link.ts         cached lookup, redirect, pages before it, click recording after response
src/lib/platform-contract.ts, platform-handlers.ts  everything of the API that is not a single link or the bio
src/lib/platform-schema.ts, bio-schema.ts  parts of DATABASE_BOOTSTRAP_SQL
src/lib/library-service.ts   presets, PDFs and the codes printed for each place
src/lib/history-service.ts   changes of links, undo, addresses that do not exist
src/lib/insights-service.ts  numbers of all links together, shared reports
src/lib/webhook-service.ts   webhooks: format per service, signature, retries (`link-events.ts`, `bio-events.ts`)
src/lib/daily-jobs.ts        everything the daily cron job does
src/lib/domains.ts, codes.ts other domains (`EXTRA_DOMAINS`) and how codes store them
src/lib/actor.ts             who makes a change, for the history
src/lib/visits.ts            the cookie that leaves your own visits out
src/lib/analytics-service.ts click recording + aggregated analytics queries
src/lib/analytics-schema.ts  Zod schemas for analytics tables
src/lib/click-dimensions.ts  referring host and kind of device of a click
src/lib/safe-fetch.ts        the only way to fetch URLs written by users (SSRF rules)
src/lib/link-checker.ts      daily check of the destinations
src/lib/geo.ts               country detection from request IP
src/lib/db.ts                pg.Pool singleton (serverless-tuned); ensureDatabaseInitialized()
src/lib/db-schema.ts         DATABASE_BOOTSTRAP_SQL: the whole idempotent schema
src/lib/link-access.ts       online window, click limit and password rules (client-safe)
src/lib/availability.ts      shortcuts, sentences and checks of online dates (client-safe)
src/lib/link-pages.ts        self-contained HTML pages answered by the redirect route
src/lib/url-cache.ts         Data Cache for redirect lookups + per-code invalidation
src/lib/auth.ts              OIDC (openid-client v6 + iron-session v9) and role/permission mapping
src/lib/api-auth.ts          REST API session/role authorization helper
src/lib/token-service.ts     API tokens: create, list, revoke, authenticate
src/lib/schemas.ts           Zod types for DB rows and API responses
src/lib/validations.ts       Zod input schemas (create, patch, tags)
src/lib/bio-service.ts       all DB operations on bio pages, blocks and uploads
src/lib/bio-upload.ts        one-time upload permissions, and shrinking what they bring
src/lib/bio-photo.ts          the photo of the main page on the pages that follow it
src/lib/photo-response.ts    what `/avatar` and `/avatar-png` answer: sizes, file name, ETag
src/lib/bio-folders.ts       order of the projects of bio pages and of the pages in them
src/lib/bio-embeds.ts        which YouTube, Spotify and Cal.com links can be embedded
src/lib/bio-language.ts      language choice and translated texts of a bio page
src/lib/bio-live.ts          cached feed entries and GitHub stars of the public page
src/lib/feed.ts              RSS/Atom reader
src/lib/link-cover.ts        copies the cover picture of a link into the uploads
src/lib/links-csv.ts         CSV export and import of links (`csv.ts` holds the format)
src/lib/qr-config.ts         QR option source of truth: schema, ready looks
src/lib/qr-render.ts         our own SVG renderer, on the server and in the browser
src/lib/qr-content.ts        codes without a link: Wi-Fi, contact, message
src/lib/qr-files.ts, pdf.ts  PNG and PDF, only in the browser
src/env.ts                   @t3-oss/env-nextjs validated env definition
src/hooks/urls.ts            TanStack Query hooks for the dashboard
```

### Change cascade

When changing an API: update `contract.ts` → `validations.ts`/`schemas.ts` → `url-service.ts` or `analytics-service.ts` → `src/app/api/[...ts-rest]/route.ts` → `mcp-server.ts`. Schema changes go in `DATABASE_BOOTSTRAP_SQL` (`db-schema.ts`, with `bio-schema.ts` and `platform-schema.ts`) as idempotent SQL. Every mutation that changes which code resolves where must call `revalidateUrlCodes()` with the affected codes.

## Database

Uses `pg.Pool` with raw SQL; no ORM. Connection: `DB_URL` (or `DATABASE_URL`), or component vars `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASS`/`DB_NAME`.

Tables and their cascade behaviour:

- `urls` — primary records; `url_aliases.url_id` and `url_tags.url_id` cascade on delete.
- `url_password_attempts` — password rate limit per 15-minute window; visitors are daily HMACs, purged after a day.
- `api_tokens` — SHA-256 of each API token with its scopes; revoking deletes the row.
- `url_aliases` — alias codes pointing to a `urls` row.
- `url_tags` — tags per URL.
- `bio_pages` / `bio_blocks` — the bio pages (`style` JSONB holds the look options, `translation` the texts in a second language) and their ordered blocks. The main page has `is_root` and no `slug`.
- `bio_folders` — order of the projects in the page picker, also those without pages; `bio_pages.position` is the place inside one (0: by address).
- `bio_assets` — uploaded bio images (max 1 MiB and 4096 px per side); `unused_since` is set by the first upload that finds one unused, and uploads delete it a day after that. Code that saves an image address must call `keepAssets()` first.
- `click_analytics_buckets` — aggregated click + unique-visitor counts per (url_id, alias_id, bucket_type, bucket_start). `alias_id = -3` tracks scans of our QR codes, `-2` clicks from the bio page, `-1` is the link-wide scope, `0` is the primary code, and `>0` is a specific alias id.
- `click_country_analytics` — per-day country breakdown (no PII stored).
- `click_dimension_analytics` — per-day clicks by referring host name (at most 50 per scope, then `Other`) and by kind of device.
- `bio_block_clicks` — daily clicks per bio block, sent by `ClickTracker`. The total of the page adds only `is_direct` rows, because short links count their own clicks (`alias_id = -2`).
- `bio_view_dimensions` — the same daily views by `source` (`?src=`/`utm_source` of the address, else the referring host; at most 50 a day, then `Other`), `device` and `country`.
- `bio_page_views` / `bio_page_view_dedup` — daily bio page view totals and their same-day dedup hashes (purged with the click ones).
- `daily_unique_click_dedup` — transient HMAC hashes used for same-day unique dedup; purged after `DEDUP_RETENTION_DAYS` (1 day) by the first event of a UTC day on each instance (`purgeOncePerDay()`), by the cron job, and outside Vercel by `startDailyPurge()` after every UTC midnight. IPs and User-Agents are **never written to any table**.

- `link_changes` — history of links, written only by the triggers on `urls` (columns in `TRACKED_LINK_COLUMNS`). No foreign key: a deleted link is brought back from here. Kept for a year. The author comes from `vigab.actor`, set by the service from `actor`.
- `missing_codes` — addresses that lead nowhere, at most 500, by day.
- `qr_codes` — one code per place of a link; its address ends in `?src=qr-<key>` and its scans go to `alias_id = -3` and to their own source.
- `link_conversions` — daily totals per link, variant and event.
- `presets` (UTM, QR styles, bio looks), `files` (PDFs up to 3 MB), `shared_reports` (hash of the token), `webhooks` / `webhook_deliveries`.
- `bio_versions` — the last 200 versions of each page (`MAX_VERSIONS`), which the editor previews without opening them (`editor/versions.tsx`). `bio_pages.draft` is the waiting draft, `publish_at` its date.

Analytics tables must not store a time finer than their bucket. `updated_at` on `click_analytics_buckets` and `click_country_analytics` is unused and waits to be dropped one release after the code stopped writing it: `pnpm db:migrate` runs while the previous deployment still serves clicks, so a column it writes can only be dropped in the next release.

Schema changes go in `DATABASE_BOOTSTRAP_SQL` in `db-schema.ts` as idempotent SQL; there is no migration history. It runs via `pnpm db:migrate` (production Vercel builds run it after `next build`) and, outside Vercel, once at startup from `src/instrumentation.ts`. It waits at most 5 s for a lock (`SET LOCAL lock_timeout`), then rolls back: `db:migrate` tries 4 times and then fails, while startup retries, starts the server anyway and keeps retrying every minute. Code must therefore not query new tables during `next build`. `SKIP_ENV_VALIDATION` also skips startup initialization (suitable for builds, not runtime).

## Authentication and authorization

OIDC with PKCE `S256` (`openid-client` v6) and encrypted cookies (`iron-session` v9, default TTL 1 day via `SESSION_TTL_DAYS`) in `src/lib/auth.ts`. Supports both public and confidential clients (`OIDC_CLIENT_SECRET` optional), and maps `ROLES_CLAIM` (default `groups`) onto `admin`, `urls`, `bio`, and `viewer` roles. `ALLOWED_EMAILS` restricts which accounts can receive any role (and grants `admin` when no `ROLE_*` variables are set); `ALLOWED_SUBS` is the same gate on the OIDC `sub`, and both must match when both are set. With no policy configured nobody receives a role. Roles are stored in the session at sign-in, so the TTL bounds how long a role revoked in the IdP keeps working; the two allowlists are checked again on every request (`getSessionRoles()`). There is no server-side session list: changing `SESSION_SECRET` ends all sessions.

`isPlaceholderSecret()` makes published example secrets count as not configured, where they are used and not in `env.ts`, so redirects keep working. Mutating `/api/*` requests identified by the session cookie must come from this site (`isOwnOrigin()` in the REST route); API tokens and MCP calls are exempt.

For local dashboard work without OIDC, set `ALLOW_ANONYMOUS_LOCAL_ADMIN=true` while `NODE_ENV=development`. Both conditions are required; in production `/admin`, Server Actions (`src/lib/actions.ts`), and `/api/*` (`src/app/api/[...ts-rest]/route.ts`) always require an authenticated session with the appropriate `urls:read` / `urls:write` permissions and fail closed if OIDC is unconfigured.

`/api/*` also accepts API tokens (`Authorization: Bearer vgb_…`), limited to the scopes `urls:*` and `bio:*`. `withToken()` in the REST route verifies them and runs the handler inside `verifiedCaller`, so they never work on `/admin`, Server Actions or `/api/mcp`. Managing tokens needs `tokens:manage` (admins only), which no token can hold.

`/api/mcp` is an OAuth resource server (`mcp-auth.ts`, metadata at `/.well-known/oauth-protected-resource`): it accepts only OIDC access tokens whose audience is `https://<DOMAIN>/api/mcp`, resolves roles from userinfo with the same access policy as sign-in, and calls the REST handlers in-process through `verifiedCaller`.

## Routing and URL behaviour

- Static Next routes take precedence over `[shortCode]`.
- `getUrlByShortCode()` accepts both primary codes and alias codes.
- `/<slug>` of a bio page redirects to `/p/<slug>`, because a route handler cannot render a page. Slugs, short codes and aliases share one namespace: check all three before assigning one.
- `resolveClickTargetCached()` also remembers which codes are bio addresses (as `null`), so changing a slug must call `revalidateUrlCodes()` too. It never stores unknown codes, and it asks the database itself when an entry is older than the TTL, because Next keeps an expired entry when its refresh throws.
- `/` serves the published bio page (404 while it is a draft); `/links` is the same page.
- Short URLs are always `https://${DOMAIN}/${short_code}`. `DOMAIN` is known only to the server and only at runtime (the Docker image is built without it): server code reads `env.DOMAIN`, client components call `useDomain()`, filled by `DomainProvider` in `src/app/admin/layout.tsx`. Never import `@/env` in client code, and never add a `NEXT_PUBLIC_` domain. Without `DOMAIN` at build time the root layout renders every page on request, so no prerendered page keeps a wrong domain.
- Codes can hold a path (`events/2027`). A code of another domain only is stored as `host:code`: always show it with `displayCode()` and build its address with `makeShortUrl()` / `makeAliasUrl()`. On another domain `findTarget()` tries `host:code` first, then the plain code.
- Custom codes: 2–25 chars `[a-zA-Z0-9_-]` in each part; `admin`, `api`, `auth`, `privacy`, `session`, `_next` are reserved for new codes/aliases/renames (`RESERVED_SHORT_CODES` in `validations.ts`). Generated codes: 8-char nanoid. Alias codes use the same validation and are checked against both primary codes and other aliases. Generated codes are redrawn up to 5 times on collision.
- Access rules live on `urls` and apply to the primary code and every alias: `active_from`/`expires_at`, `max_clicks`, `password_hash`, and `fallback_url` for when the link is not available. The cached target carries only the rules: check dates per request, take limited clicks with `consumeLimitedClick()` before redirecting, and never reveal the destination of a protected or limited link to `HEAD`, crawlers or prefetches.
- `urls.targets` holds destination rules by country and device: always resolve through `chooseDestination()`, which also picks one of `urls.variants` (same visitor, same variant, nothing stored). `notice` is a page before the redirect, `backup_url` replaces a destination the daily check found broken. `og_*` is the link's own card, answered by `socialPage()` only to `isPreviewCrawler()` requests, without counting a click and without the destination of protected or limited links.
- The query string of a short URL is forwarded to the destination (`forwardQuery()` in `redirect-url.ts`), except our own `?src=bio` / `?src=qr` / `?src=qr-<key>` marker, which picks the analytics source scope. Links with `track_conversions` add `?vgb=<code>~<variant>`, which `POST /conversions` accepts back.
- An address that leads nowhere answers 404 where it is, without a redirect, so a typo can be corrected. `missing-page.ts` holds the one 404 page, drawn by `missingPage()` in the redirect route and by `not-found.tsx` everywhere else.
- `/<code>+` previews the destination without counting a click; it hides protected, limited and offline ones.
- `PUT`/`PATCH`/`DELETE` on `/urls/:shortCode` targets the **primary** code; they do not work via alias.
- `UrlRecord.bio` lists the bio blocks that use a link and whether visitors see them. It is read from `bio_blocks` every time: never mark bio links with a tag. `BIO_VISIBLE` in `url-service.ts` must follow the same rules as `selectVisibleBlocks()`.
- `urls.check_*` hold the last daily check. A link is broken after 2 failures in a row (`isBroken()`); changing the destination resets them.
- The dashboard's link editor sends only what changed to `editUrlAction`, which applies it in one transaction (`urlService.editUrl()`). Server Actions must return expected errors, not throw them: Next hides thrown messages in production.
- Global response headers live in `src/lib/security-headers.ts`. The link pages set their own stricter `Content-Security-Policy` and `Referrer-Policy`, which a global header of the same name would replace: never add those two for `/:path*`.
- Click recording is fire-and-forget (`recordClickSafely` never throws; errors only log).

## Analytics

`AnalyticsService` (singleton `analyticsService`) is the only path for recording and querying clicks. It uses HMAC-SHA256 keyed with `ANALYTICS_HASH_SECRET` (falls back to `SESSION_SECRET`) to produce a daily rotating visitor hash — no cookies, no fingerprinting. `geo.ts` reads the country from `GEO_COUNTRY_HEADER`, else `CF-IPCountry`, then `X-Vercel-IP-Country`; each is trustworthy only behind the platform that writes it. Get the visitor's address only through `extractIp()` in `request-ip.ts`.

The visitor hash includes the client-chosen User-Agent, so at most `MAX_DAILY_VISITORS` (10,000) hashes are stored per link scope or bio page and day. Past that clicks and views still count, but unique counts stay at the limit. The check reads the unique count of the day inside the recording statement: keep that count at least as high as the number of stored hashes.

`lifetimeClicks` of a scope comes from the counters on `urls`/`url_aliases` and includes clicks older than the buckets; `totalClicks` is what the charts cover. `AnalyticsDialog` is the only place for the clicks of a link, its aliases and its sources.

Tests live next to the code (`*.test.ts`). DB-backed tests use PGlite through `resetDatabase()` in `src/lib/test-postgres.ts`, which loads the real `DATABASE_BOOTSTRAP_SQL`.

## Bio

- `BioPageView` renders both `/links` and the editor preview, so it must stay free of server-only code.
- `BioPageView` gets `live` data only on the public page; without it (editor) feeds show a sample. `loadBioLiveData()` never throws, waits at most 1.2 s, and caches only good answers.
- `stats` shows the clicks of all links only with `look.publish_clicks`, which needs `urls:read` to be turned on. Requests for `stats` and `activity` never send `GITHUB_TOKEN`, so they cannot publish something private.
- `bio_blocks.updated_at` moves only when the block itself changes, not with its position or a save of the page: `now` cards show it.
- `embed` blocks must not contact the provider before a click.
- Blocks that give `title`, `subtitle` or `content` another meaning (`contributions`: GitHub username, `flat`/`skyline`; `location`: city, `latitude,longitude` rounded to 0.1°, time zone; `stats`, `now`, `tech`, `activity`, `terminal`: see `widget-data.ts`) have their own fields in `editor/widget-fields.tsx` and their check in `blockProblem()`.
- Bio records and responses leave out fields they do not know, because production migrates while the previous release still runs; input schemas stay `.strict()`, which `columns()` relies on. In `BioBlockResponse` the opaque record goes first.
- `avatar_cutout_url` is the photo without background, shown only as the profile photo, with `style.photo: "cutout"` and a main photo (`pagePhoto()`), so saved looks carry the choice. Whatever crops the photo or publishes it elsewhere (QR codes, backdrop, link preview, `/avatar`, `card.svg`, profile and search data) uses `avatar_url`.
- `header: "portrait"` makes the photo half of the page on large screens, with the name over the chest. `portrait_size` is how much it takes (`small` is for pages about something else than the person), `portrait_back` and `portrait_color` are the shape behind a photo without background. On a light page the photo fades sooner, because the name over it is dark.
- `create_bio_upload` (`POST /bio/uploads`) gives a signed token for `/api/bio-upload`. It stays in the `Authorization` header because logs keep addresses. Its id becomes the name of the image, which makes it work once without a table: unused images must outlive the token.
- `/avatar-png` is the only address that gives `avatar_cutout_url` to anyone, and only with `cutout_public`. That is a setting of the main page (`PATCH /bio/settings`), not part of the document, so a draft, an old version or an imported file cannot turn it on. It is never cropped, and `?s=` never enlarges on either address.
- `main_photo` makes a page show the photo, cutout and description of the main one. It is resolved when the page is read (`withShownPhoto()` in `bio-cache.ts`), never copied, so its own `avatar_*` stay stored and come back when it is turned off. Read the photo of a page for visitors through `getPublicBioCached()` or `getBioPageCached()`, and in the editor through `shownPage()` of `useMainPhoto()`: `BioService` and the API give the stored fields. When visitors cannot open the main page (offline, or with a password, also if they typed it), or it has no photo, these pages have none: a protected photo must not come out elsewhere, and an old one must not come back by itself. `previewVersion()` holds the photo of these pages, because it changes without a save of theirs. New pages made from the main one start with it on; existing ones with it off.
- `/bio/*` endpoints act on the main page unless `?page=<slug>` is given.
- Themes live in `BIO_THEME_DETAILS` (`bio-presentation.ts`); look options in `bioStyleSchema` (`validations.ts`), where `auto` means "what the theme chooses". The database constraint on theme names is built from `BIO_THEMES`. `style.scheme` is `theme` (as the theme was drawn), `light`, `dark`, or `auto`, which follows the setting of the visitor: `BIO_OTHER_PALETTES` holds the other side of every theme, and `resolveBioLook()` takes the `side` the editor previews.
- The editor (`src/components/bio/editor/`) edits one local draft with undo history (`model.ts`) and saves it through `PUT /bio/document`, a single transaction that returns 409 when `revision` is stale. Publishing and taking a page offline are actions that save at once, not changes of the draft.
- The dashboard loads `BioEditor`, `Insights` and most dialogs with `next/dynamic`, so nothing it imports statically may import them. The bio query it prefetches is in `editor/query.ts`.
- The Design tab shows one section at a time (`SectionTabs`: theme, colors, layout, backdrop, cards, motion, font), and so does the panel of a card (content, style, picture, dates). Keep every section short enough for a laptop screen without scrolling; only the open one draws its previews. Options of the whole page (share, contact, languages) live in `extras.tsx`, below the blocks.
- The page picker (`page-picker.tsx`) shows the projects as folders (`toFolders()`): there is no other grouping of pages. `bio_folders` holds only their order and the empty ones; everything that changes it or a `position` is in `bio-folders.ts` and takes `lockFolders()` first. The picker sends what was done (`/bio/folders`, `/sort`, `/remove`, `/restore`), never the whole list, so two open tabs do not undo each other. `PATCH /bio/pages` moves many at once or chooses their photo (`main_photo`, which does touch `updated_at`), and with `before` also gives them a place, without touching `updated_at`. Dragging is decided by `dropAt()` and shown before it is saved (`use-page-order.ts`). The order is only for the editor, never for visitors.
- Every panel of the editor is a step of the browser history (`use-drill.ts`), so Back closes the panel instead of leaving the dashboard. Open and close panels only through `useDrill()`.
- A reload comes back to the same place: the section of the dashboard is in the address (`?section=`), the rest in `sessionStorage` (`place.ts`). Discard is a change like the others, so it can be undone.
- The editor's thumbnails (`mini-page.tsx`) are the real `BioPageView`, scaled down. Backgrounds that fill the screen use `--bio-viewport` instead of `100svh`, so they also fit the previews.
- `style.language: "auto"` hides the button that changes language: the page still follows the device.
- In the data for search engines (`personJsonLd()`) the person always comes from the main page, and the name of another page is only its title.
- Bump the key in `bio-cache.ts` when the shape of the cached page changes.
- Draft and scheduling: `PUT /bio/draft` keeps a document apart, `?draft=<token>` previews it, and visitors get a scheduled one from `publish_at` on, even before the daily job stores it.
- `getOpenedBio()` is the way to read a page for a visitor outside the page itself: it respects the password. An unlisted or locked page is left out of the sitemap, menus and search engines.
- `qr` blocks are always visible QR codes, drawn on the server by `renderQr()` (`qr-drawing.tsx`), so they add no script. Without `url_id` or `direct_url` they open their own page (`cardQrAddress()`); `extra.qr_style` is `page`, a look of QR studio or a whole style, and `extra.qr_photo` adds the photo. `cardQrStyle()` keeps them square and on white. `BioPageView` needs `domain` to draw them. Two codes on one page need different `scope`s: a hidden copy would take the gradient away from the other.
- What only some block types have lives in `bio_blocks.extra` (items, place, count, contexts). `contexts` shows a card only with a matching `?via=`; the choice is made on the server.
- The QR code of the page (`page-qr.ts`) is drawn on the server, in its accent, and shown by `share-sheet.tsx` with a native dialog. The apps under it are the choice of each page (`style.share_apps`), out of the ones in `share-apps.ts`. `style.share_button: "icon"` turns the "Share" button into a QR code icon at the end of the social links. Keep the script of the public page small: the sheet and the search are the only additions.
- On public pages, a link or social card disappears while its short link is outside its dates and has no fallback. `link_window` carries those dates to `selectVisibleBlocks()`; `LINK_ONLY` in `bio-service.ts` lists the block types. Every other card stays and only the editor warns.
- `bio_blocks.look` gives one card its own card style, corners and 3D object; `null` or `auto` means "like the page". Card styles are therefore keyed on `data-cards` of each `.card`, never of `.page`, and `.card[data-cards]` resets the variables so that the page's style does not leak in.
- `look.phone` and `look.tablet` change a card on those screens only (`auto` follows the desktop side), `look.show` keeps it to phones or to larger screens, `look.tablet.show` decides for tablets alone, `look.effect` makes it move. `cardVariants()` turns that into one card for each way it is drawn, with the list of its screens in `data-screen`, and the stylesheet hides the others: the server does not know the screen. Phone means a container under 640px, tablet from 640px to 1023px, as in the rest of the stylesheet.
- Cards, headings and icons are moved and resized on the preview itself (`use-arrange.ts`). It measures every place a card can go once, on the real page, when the card is picked up: it must know nothing of the grid. What is dragged is written on the node, never in React state. The order is one for all screens; a size changed on the phone or tablet preview is only for that screen. `Preview` gives every block an id that follows its `key`, because an id made from the position would draw every card again.
- `look.phone_image` replaces the picture on phones, `look.second` and `look.third` are the prints behind the first of a `stack`. An image address in a new place must be added to `images()` in `bio-service.ts` and to `USED_NAMES` in `bio-assets.ts`, or the upload is deleted.
- Sizes ending in `x0` are thin strips: no 3D object, no cover, one line of words.
- `carousel`, `compare`, `scratch` and `marquee` cards work without their script or show their words: the words under the foil are always in the page, the ring stands still, and phrases that repeat are `aria-hidden`. Their gestures never take a finger that scrolls the page, except on the foil.
- The `window` card style draws its title bar in the top border, so pictures and objects start under it. The steps of `pixel` are four shadows: do not give it a border or a radius.
- `card-object.tsx` draws the 3D objects (`BIO_OBJECTS`) in CSS only, with the card's picture or its icon on them. `link-cover.ts` copies the cover of a link (YouTube, Spotify, else `og:image`) into `bio_assets` through `POST /bio/covers`: the public page must never load it from the provider.
- `style.spacing: "compact"` fits the page on one screen where it can. Beside the profile (bento, 1024px and up, not with a poster or frame header) the cards share the height of the window: `--rows` comes from `bentoRows()`, `--cell` from the stylesheet, and icons, words and objects grow with `--cell`.
- Client components of the bio page must not import `bio-page-view.module.css`: that ships the map of class names to the browser as a script. They take their names through a `classes` prop.
- Styles must differ in structure, not only in color. A theme is a set of look options in `BIO_THEME_DETAILS`, which reach the stylesheet as `data-*` on `.page`; never style by theme name. `group` sorts it in the picker. Mixed colors go through `--light` (0 or 1), so one rule serves both sides.
- The PoliNetwork and Gabriele themes copy polinetwork.org and viganogabriele.com. All of it is in options any theme can use: `orbs`, `clear` and `network` for the first; `frame`, `blueprint`, `hairline` and `technical` for the second.
- `awaitPictures()` (`pictures-arrive.ts`, started by `ClickTracker`) marks every picture with `data-picture`, from which the stylesheet draws the skeleton. Its color is `--bio-blank`, never the color of the brand, which is only for objects without a picture. What waits must keep its final size and stop moving by itself.
- `location` and `contributions` get their size only from the stylesheet, so they are right before the scripts run. Do not measure them in JavaScript: only the canvas of the globe follows its own size, to be sharp.
- Only cards that open something (`:is(a, button).card`) may react to the pointer. A card that does nothing when pressed stays still.
- The frame of a 3D object is a border around its picture, never a shadow over it, and screens, laptops and phones show the whole picture (`contain`).
- The globe of `location` returns to its city by itself after it is spun. `contributions` opens on the view chosen in the editor, and visitors can switch between 2D and 3D; the card must keep its height.
- `card-art.tsx` draws the art of cards without a picture and `scene.tsx` the backgrounds with depth, both without images. `BRAND_COLORS` must keep a white icon at 3:1, which a test checks.
- `WhenArrived` holds hydration until the browser has read the whole page: React 19.2 fails (error 418) when the only child of an element is in a piece of the data that has not arrived yet. Keep it around everything a public page renders.
- A page fetched ahead whose connection drops halfway stays broken in the router cache, and opening it throws ("network error", "Connection closed."). `PageCrash` (`error.tsx`, `global-error.tsx`) then loads it again, at most once a minute (`page-recovery.ts`). Retry must be a full load: `reset()` and `<Link>` would draw the broken copy again.
- Wrap what a public page can do without (widgets, tracker, share sheet) in `Optional`, so a bug there leaves the links. It passes connection errors on to `PageCrash`.
- `PageTransitions` opens links between bio pages (`/`, `/links`, `/p/<slug>`) inside the site and fetches them ahead. The server renders pages nobody has opened yet, so it counts a view only for `isPageLoad()`; the others are counted by the beacon to `/bio-views/<id>`. `preloadPictures()` and `BioCard` must take `sizes` from `PICTURE_SIZES`, or pictures are downloaded twice.
- `page-move.ts` animates the change of page with one View Transition, whose styles are in `globals.css`. The old page stays alive until the new one is ready: `WhenArrived` holds the new page back (`holdPage()`) while the browser captures the old one, then calls `land()`. So every page that can be opened from a bio page needs `WhenArrived`, with a `look`. `sceneOf()` tells whether two pages look the same: if so the background, the photo and the profile stay and only the cards change (`same`); if not the pressed card opens into the page, and Back closes it into its card (`open`). `view-transition-name`s exist only during a move, and the timing of the entrances is shortened by `bringIn()`. Reduced motion gets a plain fade. `style.transition` replaces all of this with one the owner chose (`moveKind()` in `page-moves.ts`): the page that opens decides, and Back plays the same one in reverse, so every kind needs both directions in `globals.css`.
- `depth: "tilt"` is the only look option with its own script (`tilt.ts`), which `ClickTracker` loads after the page and only when motion is allowed. Animate only `transform` and `opacity`, and give everything that moves a still version.
- `pace.ts`, started by `ClickTracker`, counts the frames of the first seconds. Under 26 a second for two seconds in a row it gives up one thing at a time: `data-pace="light"` on `.page` (no `backdrop-filter`), `"lighter"` (background paused too), then `data-motion="false"`. So everything that moves must obey `data-motion`, also when it changes while the page is open, and a new blur must be off with `data-pace`.
- `backdrop-filter` over a background that moves is the most expensive thing on the page. Backgrounds without sharp edges never get it (the list is next to `--glass`): add a new soft background there. Also avoid blend modes over what moves, and `clip-path` or `mask` on an element with a 3D transform: put them on a child (`.cut`).
- `rest.ts` marks the cards out of sight with `data-away`, which pauses the animations inside them. The globe writes its dots into an `ImageData`: as shapes, or as copied images, they were the heaviest thing on the page.
- What client components of the public page import must not reach Zod: `streaks.ts` is apart from `contributions.ts` for this. `browserslist` in `package.json` keeps Turbopack from writing every rule of the stylesheet three times for browsers that cannot show the page anyway.
- `next/og` knows no OKLCH, `color-mix()` or variables, so `bio-image-art.tsx` repeats every background with plain colors: a new background needs a drawing there too. Bump `PREVIEW_VERSION` when the image changes.

## Environment

- Required for dashboard/API access (unless local anonymous dev bypass is active): `OIDC_URL`, `OIDC_CLIENT_ID`, `SESSION_SECRET` (min 32 chars). They are optional in the `env.ts` schema so builds and public redirects work without them; `/admin`, `/api`, and Server Actions fail closed at runtime when any is missing.
- Optional OIDC/roles: `OIDC_CLIENT_SECRET`, `OIDC_SCOPE` (default `openid profile email`), `OIDC_REDIRECT_URI`, `SESSION_TTL_DAYS` (default `1`), `ROLES_CLAIM` (default `groups`), `ROLE_ADMIN`, `ROLE_URLS`, `ROLE_BIO`, `ROLE_VIEWER`.
- Access policy (at least one required to sign in): `ALLOWED_EMAILS` (comma-separated), `ALLOWED_SUBS` (comma-separated OIDC `sub` values), `ROLE_*`. Operators read their own `sub` at `/session` while signed in. Recommend `ALLOWED_SUBS` when the IdP is shared with other people, because the email claim is not a stable identifier.
- Domain/port: `DOMAIN` (default `vigab.cc`), `EXTRA_DOMAINS` (comma-separated, short links only), `PORT` (default `6111`).
- Database: `DB_URL` or `DATABASE_URL`; or component vars (default `DB_PORT=5432`).
- Optional: `ANALYTICS_HASH_SECRET` (preferred over reusing `SESSION_SECRET`), `CRON_SECRET` (min 16 chars; `/api/cron/*` answers 401 without it, and on Vercel the promised deletion of visitor hashes depends on it when a site has no visits), `GITHUB_TOKEN` (required by `contributions` blocks, raises the rate limit for stars on repository cards), `CLIENT_IP_HEADER` (header with the visitor's address, used exclusively; unset means `X-Forwarded-For`, its last entry outside Vercel), `GEO_COUNTRY_HEADER` (header of the proxy that faces the visitor, used exclusively).

## Conventions

- `@/` imports for `src/`, strict TypeScript, 2-space / no-semicolon / Biome formatting, ES5 trailing commas.
- `cn()` for conditional Tailwind class composition; reuse shadcn primitives from `src/components/ui/`.
- Dashboard controls never come from the browser: use `Select`, `Checkbox`, `DateTimePicker`, `ColorPicker`, `Disclosure`, `Segmented`, `Popover` and `DropdownMenu` from `src/components/ui/`. Scrollbars are styled once in `globals.css`; do not set `scrollbar-width` on elements, it switches that style off.
- `AvailabilityField` is the only control for when something is online: shortcuts, a sentence that says the result, and dates that can be typed. Links and bio blocks both use it, and its words come from `describeAvailability()` in `availability.ts`. `LinkStatus` is the button that shows and changes it for one link, in the list (`compact`: only the dot, because a row of the list is one line) and in the bio editor.
- `DateTimePicker` takes typed dates ("tomorrow 18:00", "+3d", "25/12"): `parseWhen()` in `parse-when.ts`.
- A stored password is never shown, only that there is one. New ones need `MIN_PASSWORD_LENGTH` characters.
- Never use the middle dot to separate words, in the interface or in the pages: use a comma, or space.
- Choosing an option must not move or resize its neighbours: give controls a fixed width and disable them instead of removing them. `DashboardHeader` is shared by Short Links and Bio.
- On small screens keep only the primary action visible: secondary actions go in a menu, filters behind the filter button.
- Biome explicitly excludes `src/app/globals.css` and `src/components/ui/*` — edit intentionally, expect no auto-formatting.
- Client-only code must be in `"use client"` components. The dashboard fetches `/api/...` directly; there is no generated API client.
- Do not edit `.next/`, `next-env.d.ts`, or `tsconfig.tsbuildinfo`.

## Before finishing

- Update every affected contract, validation, handler, service, and UI path.
- For URL/alias changes: verify primary-code and alias behaviour, collision handling, and redirect/click effects.
- Schema changes must be idempotent and compatible with existing databases.
- Run `pnpm exec biome ci .` and `pnpm build` (or state why either cannot run).
