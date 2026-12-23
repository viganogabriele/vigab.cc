import { afterEach, beforeEach, expect, it, vi } from "vitest"

vi.mock("@/env", () => ({ env: { GITHUB_TOKEN: "test" } }))
vi.mock("next/cache", () => ({ unstable_cache: (load: unknown) => load }))
vi.mock("./feed", () => ({ fetchFeed: vi.fn() }))

import { loadBioLiveData } from "./bio-live"
import { type FeedItem, fetchFeed } from "./feed"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

it("does not hold the page back for a site that hangs", async () => {
  const item = { title: "Post", url: "https://ok.example/1", published: null }
  let answer = (_: FeedItem[]) => {}
  vi.mocked(fetchFeed).mockImplementation((url) =>
    url.includes("slow")
      ? new Promise((resolve) => {
          answer = resolve
        })
      : Promise.resolve([item])
  )
  const live = loadBioLiveData([
    {
      id: 1,
      block_type: "feed",
      direct_url: "https://ok.example/feed",
      extra: null,
    },
    {
      id: 2,
      block_type: "feed",
      direct_url: "https://slow.example/feed",
      extra: null,
    },
  ])
  const shown = vi.fn()
  const finished = vi.fn()
  void live.data.then(shown)
  void live.done.then(finished)

  await vi.advanceTimersByTimeAsync(1199)
  expect(shown).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(shown).toHaveBeenCalledExactlyOnceWith({ 1: { items: [item] } })

  // The request goes on after the page was sent, so the cache gets filled.
  expect(finished).not.toHaveBeenCalled()
  answer([item])
  await vi.advanceTimersByTimeAsync(0)
  expect(finished).toHaveBeenCalledOnce()
})
vi.mock("./safe-fetch", () => ({ safeFetch: vi.fn() }))
it("keeps the page available when GitHub is down", async () => {
  const { safeFetch } = await import("./safe-fetch")
  vi.mocked(safeFetch).mockRejectedValueOnce(Error("offline"))
  expect(
    await loadBioLiveData([
      { id: 3, block_type: "contributions", title: "test", direct_url: null },
    ]).data
  ).toEqual({})
  expect(safeFetch).toHaveBeenCalledOnce()
})
it("keeps manual statistics, hides clicks by default and ignores malformed releases", async () => {
  const { safeFetch } = await import("./safe-fetch")
  vi.mocked(safeFetch)
    .mockResolvedValueOnce({
      status: 200,
      body: Buffer.from("{}"),
      headers: {},
      url: "",
    })
    .mockRejectedValueOnce(Error("offline"))
  const result = await loadBioLiveData([
    { id: 1, block_type: "activity", direct_url: null, content: "org/public" },
    {
      id: 2,
      block_type: "stats",
      direct_url: null,
      content: "One=10\nTwo=12\nPrivate=clicks\nRepos=repos:org",
    },
  ]).data
  expect(result).toEqual({
    2: {
      stats: [
        { label: "One", value: 10 },
        { label: "Two", value: 12 },
      ],
    },
  })
})
