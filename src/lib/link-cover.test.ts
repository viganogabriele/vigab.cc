import sharp from "sharp"
import { expect, it, vi } from "vitest"

vi.mock("@/env", () => ({ env: { DOMAIN: "Example.Test:443" } }))

import { bioAssetType } from "./bio-assets"
import { CoverError, fetchCover, sharedImage } from "./link-cover"
import type { SafeResponse } from "./safe-fetch"

const picture = await sharp({
  create: { width: 1600, height: 900, channels: 3, background: "#336699" },
})
  .jpeg()
  .toBuffer()

/** Answers only the addresses it knows, and notes what was asked. */
function site(pages: Record<string, string | Buffer>) {
  const asked: string[] = []
  const fetcher = async (url: string): Promise<SafeResponse> => {
    asked.push(url)
    const body = pages[url]
    return {
      status: body === undefined ? 404 : 200,
      url,
      headers: {},
      body: Buffer.from(body ?? ""),
    }
  }
  return { asked, fetcher }
}

it("finds the picture a page offers, whatever the order of the attributes", () => {
  const read = (html: string) => sharedImage(html, "https://a.test/post/")
  expect(read(`<meta content='/x.png?a=1&amp;b=2' property="og:image">`)).toBe(
    "https://a.test/x.png?a=1&b=2"
  )
  expect(read('<meta name="twitter:image" content="t.jpg">')).toBe(
    "https://a.test/post/t.jpg"
  )
  expect(read("<meta property=og:image content=/cover.jpg>")).toBe(
    "https://a.test/cover.jpg"
  )
  expect(read('<meta property="og:title" content="No">')).toBeNull()
  expect(read(`<meta ${"a".repeat(200_000)}`)).toBeNull()
})

it("falls back to the smaller cover of a video, and shrinks what it stores", async () => {
  const { asked, fetcher } = site({
    "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg": picture,
  })
  const cover = await fetchCover("https://youtu.be/dQw4w9WgXcQ", fetcher)
  expect(asked).toHaveLength(2)
  expect(bioAssetType(cover)).toBe("webp")
  expect((await sharp(cover).metadata()).width).toBe(1280)
})

it("asks Spotify for its cover", async () => {
  const url = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC"
  const { fetcher } = site({
    [`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`]:
      JSON.stringify({ thumbnail_url: "https://i.scdn.co/image/a" }),
    "https://i.scdn.co/image/a": picture,
  })
  expect(bioAssetType(await fetchCover(url, fetcher))).toBe("webp")
})

it("explains when there is no picture, and never stores something else", async () => {
  const { fetcher } = site({
    "https://a.test/": '<meta property="og:image" content="/logo.svg">',
    "https://a.test/logo.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>",
    "https://b.test/": "<p>Nothing</p>",
  })
  for (const url of ["https://a.test/", "https://b.test/", "https://c.test/"])
    await expect(fetchCover(url, fetcher)).rejects.toThrow(CoverError)
})

it("blocks the configured hostname without its port on every request", async () => {
  const url = "https://a.test/"
  const { fetcher } = site({
    [url]: '<meta property=og:image content="/pic">',
    "https://a.test/pic": picture,
  })
  await fetchCover(url, (address, options) => {
    expect(options?.blockedHosts).toEqual(
      expect.arrayContaining(["example.test", "www.example.test"])
    )
    return fetcher(address)
  })
})
