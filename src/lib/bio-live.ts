import { unstable_cache } from "next/cache"
import { env } from "@/env"
import { calendar } from "./contributions"
import { type FeedItem, fetchFeed } from "./feed"
import { githubRepository } from "./repository"
import { safeFetch } from "./safe-fetch"
import type { BioBlock } from "./schemas"

export type RepositoryFacts = { stars: number; language: string | null }
/** What other sites say about a block, by block id. */
export type BioLiveData = Record<
  number,
  {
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
    Partial<Pick<BioBlock, "extra" | "title">>)[]
): { data: Promise<BioLiveData>; done: Promise<unknown> } {
  const data: BioLiveData = {}
  const done = Promise.all(
    blocks.map(async ({ id, block_type, direct_url, extra, title }) => {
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
    })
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
