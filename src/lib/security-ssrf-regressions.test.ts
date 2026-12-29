import { describe, expect, it } from "vitest"
import { feedItems, feedLinkOf } from "./feed"
import { BlockedUrlError, safeFetch } from "./safe-fetch"

describe("security, SSRF and feed regressions", () => {
  it("normalizes blockedHosts case/trailing-dot while keeping IPv6 checks intact", async () => {
    await expect(
      safeFetch("https://Example.COM./path", {
        blockedHosts: ["example.com"],
        timeoutMs: 1000,
      })
    ).rejects.toBeInstanceOf(BlockedUrlError)

    await expect(
      safeFetch("http://[::1]/", { timeoutMs: 1000 })
    ).rejects.toBeInstanceOf(BlockedUrlError)
  })

  it("parses RSS 1.0, mixed-case tags, self-closing tags, MIME params and escaped < > in titles", () => {
    const rss1 = `<?xml version="1.0"?>
      <rdf:RDF>
        <channel>
          <title>Channel Title</title>
          <link>https://example.com/</link>
          <items><rdf:Seq><rdf:li resource="https://example.com/post-1"/></rdf:Seq></items>
        </channel>
        <item>
          <title>1 &lt; 2 and 3 &gt; 1</title>
          <link>https://example.com/post-1</link>
          <pubdate>2026-05-01T10:00:00Z</pubdate>
        </item>
      </rdf:RDF>`
    expect(feedItems(rss1, "https://example.com/", 5)).toEqual([
      {
        title: "1 < 2 and 3 > 1",
        url: "https://example.com/post-1",
        published: "2026-05-01T10:00:00.000Z",
      },
    ])

    const atom = `<feed>
      <entry>
        <title/>
        <title>Second</title>
        <link REL="ALTERNATE" href="https://example.com/a"/>
      </entry>
    </feed>`
    expect(feedItems(atom, "https://example.com/", 5)).toEqual([
      { title: "Second", url: "https://example.com/a", published: null },
    ])

    expect(
      feedLinkOf(
        '<link rel="alternate" type="application/rss+xml; charset=utf-8" href="/feed.xml">',
        "https://example.com/blog"
      )
    ).toBe("https://example.com/feed.xml")
  })
})
