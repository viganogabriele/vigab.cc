import { unstable_cache } from "next/cache"
import { z } from "zod"
import { env } from "@/env"
import { calendar } from "./contributions"
import { type FeedItem, fetchFeed } from "./feed"
import { githubRepository } from "./repository"
import { safeFetch } from "./safe-fetch"
import type { BioBlock } from "./schemas"
import { entries, repositoryName, validStats } from "./widget-data"

export type RepositoryFacts = { stars: number; language: string | null }
/** What other sites say about a block, by block id. */
export type BioLiveData = Record<
  number,
  {
    stats?: { label: string; value: number }[]
    releases?: { name: string; date: string }[]
    contributions?: ReturnType<typeof calendar>
    items?: FeedItem[]
    repository?: RepositoryFacts
  }
>

const HOUR = 3600
/** How long a page waits for data that is not cached yet. */
const PATIENCE_MS = 1200
const RETRY_MS = 5 * 60_000

async function fetchRepository(path: string): Promise<RepositoryFacts> {
  const response = await safeFetch(`https://api.github.com/repos/${path}`, {
    headers: {
      accept: "application/vnd.github+json",
      "user-agent": "bio-page",
      ...(env.GITHUB_TOKEN && {
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
      }),
    },
    timeoutMs: 5000,
    maxBytes: 256 * 1024,
  })
  const data = response.status === 200 && JSON.parse(String(response.body))
  if (!data || typeof data.stargazers_count !== "number")
    throw new Error(`GitHub answered with status ${response.status}`)
  return {
    stars: data.stargazers_count,
    language: typeof data.language === "string" ? data.language : null,
  }
}

// A failed refresh keeps the stale value: only results are ever cached.
const cachedRepository = unstable_cache(fetchRepository, ["bio-repository"], {
  revalidate: 6 * HOUR,
})
/** Entries read from every feed: as many as a card can show. */
const MAX_ENTRIES = 6
const cachedItems = unstable_cache(
  (url: string) => fetchFeed(url, MAX_ENTRIES),
  ["bio-feed-v2"],
  { revalidate: HOUR }
)

// Without this, every view of the page would wait for a site that is down.
const failures = new Map<string, number>()

async function quietly<T>(key: string, load: () => Promise<T>) {
  if ((failures.get(key) ?? 0) > Date.now()) return undefined
  try {
    const value = await load()
    failures.delete(key)
    return value
  } catch {
    if (failures.size > 500) failures.clear()
    failures.set(key, Date.now() + RETRY_MS)
    return undefined
  }
}

/** Load what the blocks need. `done` settles when everything is cached. */
export function loadBioLiveData(
  blocks: readonly (Pick<BioBlock, "id" | "block_type" | "direct_url"> &
    Partial<Pick<BioBlock, "extra" | "title" | "content" | "look">>)[]
): { data: Promise<BioLiveData>; done: Promise<unknown> } {
  const data: BioLiveData = {}
  const done = Promise.all(
    blocks.map(
      async ({ id, block_type, direct_url, extra, title, content, look }) => {
        if (
          block_type === "activity" &&
          content &&
          repositoryName.test(content)
        ) {
          const path = `repos/${content}/releases?per_page=3`
          const releases = await quietly(path, () => publicData(path))
          if (Array.isArray(releases)) data[id] = { releases }
        }
        if (block_type === "stats" && content && validStats(content)) {
          const rows = await Promise.all(
            entries(content).map(async ({ label, value }) => {
              if (/^\d+$/.test(value)) return { label, value: Number(value) }
              if (value === "clicks" && !look?.publish_clicks) return null
              const path = value.startsWith("repos:")
                ? `users/${value.slice(6)}`
                : `repos/${value.slice(6)}`
              const n =
                value === "clicks"
                  ? await quietly("clicks", async () =>
                      (
                        await import("./url-service")
                      ).urlService.totalBioClicks()
                    )
                  : await quietly(path, () => publicData(path))
              return typeof n === "number" ? { label, value: n } : null
            })
          )
          data[id] = { stats: rows.filter((r) => r !== null) }
        }
        if (block_type === "contributions" && title && env.GITHUB_TOKEN) {
          const contributions = await quietly(`calendar:${title}`, () =>
            cachedCalendar(title)
          )
          if (contributions) data[id] = { contributions }
        }
        if (!direct_url) return
        if (block_type === "feed") {
          const items = await quietly(direct_url, () => cachedItems(direct_url))
          if (items) data[id] = { items: items.slice(0, extra?.count ?? 1) }
        }
        const path = block_type === "link" && githubRepository(direct_url)
        if (path) {
          const repository = await quietly(path, () => cachedRepository(path))
          if (repository) data[id] = { repository }
        }
      }
    )
  )
  let timer: ReturnType<typeof setTimeout>
  const patience = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, PATIENCE_MS)
  })
  return {
    done,
    data: Promise.race([done, patience]).then(() => {
      clearTimeout(timer)
      return { ...data }
    }),
  }
}

/** The calendar needs a token: GraphQL refuses anonymous requests. */
const cachedCalendar = unstable_cache(
  async (login: string) => {
    const response = await safeFetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        "user-agent": "bio-page",
        "content-type": "application/json",
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
      },
      body: JSON.stringify({
        query:
          "query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}",
        variables: { login },
      }),
      timeoutMs: 5000,
      maxBytes: 128 * 1024,
    })
    if (response.status !== 200) throw Error("Calendar unavailable")
    return calendar(JSON.parse(String(response.body)))
  },
  ["bio-calendar"],
  { revalidate: 4 * HOUR }
)

// These requests are deliberately anonymous, even when a private token is installed.
const publicData = unstable_cache(
  async (path: string) => {
    const response = await safeFetch(`https://api.github.com/${path}`, {
      headers: { "user-agent": "bio-page" },
      maxRedirects: 0,
      maxBytes: 512 * 1024,
      timeoutMs: 5000,
    })
    if (response.status !== 200) throw Error("Unavailable")
    const json = JSON.parse(String(response.body))
    if (path.includes("/releases?"))
      return z
        .array(
          z.object({
            tag_name: z.string().min(1).max(128),
            published_at: z.string().datetime(),
            draft: z.literal(false),
          })
        )
        .min(1)
        .parse(json)
        .map((r) => ({ name: r.tag_name, date: r.published_at.slice(0, 10) }))
    return z
      .number()
      .int()
      .nonnegative()
      .parse(
        path.startsWith("users/") ? json.public_repos : json.stargazers_count
      )
  },
  ["bio-public-github"],
  { revalidate: HOUR }
)
