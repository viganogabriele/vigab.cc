import { beforeEach, describe, expect, it } from "vitest"
import { parseEmbed } from "./bio-embeds"
import { localizeBio, pickLanguage } from "./bio-language"
import {
  bioMetadata,
  jsonLdScript,
  PREVIEW_VERSION,
  personJsonLd,
} from "./bio-seo"
import { BioService } from "./bio-service"
import { feedItems, feedLinkOf, fetchFeed } from "./feed"
import type { safeFetch } from "./safe-fetch"
import type { BioBlockInput } from "./schemas"
import { resetDatabase } from "./test-postgres"
import { UrlService } from "./url-service"

describe("bio pages", () => {
  let bio: BioService
  let urls: UrlService
  beforeEach(async () => {
    const pool = await resetDatabase()
    bio = new BioService({ pool })
    urls = new UrlService({ pool })
    await bio.upsertBioPage({
      display_name: "Ada",
      theme_preset: "pearl",
      is_published: true,
    })
  })

  it("moves pages between projects, all or none", async () => {
    await bio.createPage("cv")
    await bio.createPage("anna", { project: "Others" })
    const projects = async () =>
      (await bio.listPages()).map((p) => [p.slug, p.project])
    const before = await bio.getBioPage("cv")

    await expect(
      bio.changePages({ slugs: ["cv", "gone"], project: "Mine" })
    ).rejects.toMatchObject({
      status: 404,
    })
    expect(await projects()).toEqual([
      [null, null],
      ["anna", "Others"],
      ["cv", null],
    ])

    await bio.changePages({ slugs: ["cv", "anna", "cv"], project: "Mine" })
    expect(await projects()).toEqual([
      [null, null],
      ["anna", "Mine"],
      ["cv", "Mine"],
    ])
    // An open editor can still save.
    expect((await bio.getBioPage("cv"))?.page.updated_at).toEqual(
      before?.page.updated_at
    )

    await bio.changePages({ slugs: ["anna"], project: null })
    expect((await projects())[1]).toEqual(["anna", null])
  })

  it("keeps the order of pages and folders", async () => {
    for (const slug of ["aa", "bb", "cc"]) await bio.createPage(slug)
    const order = async () =>
      (await bio.listPages()).slice(1).map((p) => [p.slug, p.project])

    await bio.changePages({ slugs: ["cc"], project: null, before: "aa" })
    expect((await order()).map(([slug]) => slug)).toEqual(["cc", "aa", "bb"])
    await bio.changePages({ slugs: ["cc"], project: null, before: null })
    expect((await order()).map(([slug]) => slug)).toEqual(["aa", "bb", "cc"])
    // The page to go before must be in the same project.
    await expect(
      bio.changePages({ slugs: ["aa"], project: "Work", before: "bb" })
    ).rejects.toMatchObject({
      status: 404,
    })
    expect((await order())[0]).toEqual(["aa", null])

    await bio.setFolders(["Zoo", "Art"])
    await expect(
      bio.changePages({ slugs: ["bb"], project: "Work", before: null })
    ).rejects.toMatchObject({
      status: 404,
    })
    await bio.createFolder("Work", ["bb"])
    expect(await bio.listFolders()).toEqual(["Zoo", "Art", "Work"])
    expect((await urls.getProjects()).find((p) => p.name === "Zoo")).toEqual({
      name: "Zoo",
      links: 0,
      archived: 0,
      pages: 0,
    })
    // An empty folder stays until it is removed.
    await bio.changePages({ slugs: ["bb"], project: null, before: null })
    expect(await bio.listFolders()).toEqual(["Zoo", "Art", "Work"])

    expect(await urls.renameProject("Zoo", "Zebra")).toBe(true)
    expect(await urls.renameProject("Zebra", "Zebra")).toBe(true)
    expect(await bio.listFolders()).toEqual(["Zebra", "Art", "Work"])
    expect(await urls.renameProject("Zebra", "Art")).toBe(true)
    expect(await urls.renameProject("Nothing", "Art")).toBe(false)
    await bio.setFolders(["Work"])
    expect(await bio.listFolders()).toEqual(["Work"])
  })

  it("changes one folder, whatever happened to the others", async () => {
    for (const slug of ["aa", "bb", "cc"]) await bio.createPage(slug)
    const inside = async (name: string | null) =>
      (await bio.listPages())
        .filter((page) => page.slug && page.project === name)
        .map((page) => page.slug)
    const gone = { status: 404 }

    await bio.createFolder("One", ["cc", "aa"])
    for (const name of ["Two", "Three"]) await bio.createFolder(name)
    // Making it again neither moves nor empties it.
    await bio.createFolder("One", ["bb"])
    expect(await bio.listFolders()).toEqual(["One", "Two", "Three"])
    expect(await inside("One")).toEqual(["cc", "aa", "bb"])
    await expect(bio.createFolder("Four", ["zz"])).rejects.toMatchObject(gone)

    await bio.moveFolder("Three", "One")
    expect(await bio.listFolders()).toEqual(["Three", "One", "Two"])
    await bio.moveFolder("Three", null)
    expect(await bio.listFolders()).toEqual(["One", "Two", "Three"])
    await expect(bio.moveFolder("Four", null)).rejects.toMatchObject(gone)
    await expect(bio.moveFolder("One", "Four")).rejects.toMatchObject(gone)

    const removed = await bio.removeFolder("One")
    expect(await inside(null)).toEqual(["cc", "aa", "bb"])
    await expect(bio.removeFolder("One")).rejects.toMatchObject(gone)
    // Before the undo: another folder, a page that left and a new address.
    await bio.createFolder("Four", ["aa"])
    await bio.renamePage("cc", "dd")
    await bio.restoreFolder(removed)
    expect(await bio.listFolders()).toEqual(["One", "Two", "Three", "Four"])
    expect(await inside("One")).toEqual(["dd", "bb"])
    expect(await inside("Four")).toEqual(["aa"])

    await bio.sortFolder("One")
    expect(await inside("One")).toEqual(["bb", "dd"])
    await expect(bio.sortFolder("Five")).rejects.toMatchObject(gone)

    expect(await urls.renameProject("One", "Two", false)).toBe("taken")
    expect(await urls.renameProject("One", "Uno", false)).toBe(true)
    expect(await bio.listFolders()).toEqual(["Uno", "Two", "Three", "Four"])
  })

  it("keeps a folder when its last page is deleted or moved", async () => {
    await bio.createPage("cv", { project: "Work" })
    await bio.createPage("anna", { project: "People" })
    await bio.deletePage("cv")
    await bio.patchSettings({ project: null }, "anna")
    expect(await bio.listFolders()).toEqual(["People", "Work"])
  })

  it("keeps each page to itself", async () => {
    const cv = await bio.createPage("cv")
    expect(cv).toMatchObject({
      slug: "cv",
      is_root: false,
      is_published: false,
      display_name: "Ada",
      theme_preset: "pearl",
    })
    const block = await bio.createBlock(
      { block_type: "text", title: "x" },
      "cv"
    )
    await bio.updateBlock(block.id, { title: "y" })
    await bio.patchBioPage({ bio: "My CV" }, "cv")

    const [main, other] = [await bio.getBioPage(), await bio.getBioPage("cv")]
    expect(main?.blocks).toEqual([])
    expect(main?.page.bio).toBe("")
    expect(other?.page.bio).toBe("My CV")
    expect(other?.blocks.map((b) => b.title)).toEqual(["y"])
    expect(await bio.getBioPage("cv", true)).toBeNull()
    expect((await bio.listPages()).map((p) => p.slug)).toEqual([null, "cv"])

    const saved = await bio
      .saveDocument(
        {
          revision: other?.page.updated_at.toISOString() ?? null,
          page: { ...cv, bio: "Saved" } as never,
          blocks: [],
        },
        "cv"
      )
      .catch((error) => error)
    // Unknown keys are refused, so a page record is not a page body.
    expect(saved).toMatchObject({ status: 400 })

    await bio.renamePage("cv", "resume")
    expect(await bio.getBioPage("cv")).toBeNull()
    await bio.deletePage("resume")
    await expect(bio.deletePage("resume")).rejects.toMatchObject({
      status: 404,
    })
    await expect(bio.patchBioPage({ bio: "" }, "resume")).rejects.toMatchObject(
      { status: 404 }
    )
    expect(await bio.getBioPage()).not.toBeNull()
  })

  it("never gives one address to a page and a link", async () => {
    await urls.createShortUrl("https://a.it", "taken", ["alias"])
    for (const slug of ["taken", "alias"])
      await expect(bio.createPage(slug)).rejects.toMatchObject({ status: 409 })
    await expect(bio.createPage("admin")).rejects.toMatchObject({ status: 400 })

    await bio.createPage("cv")
    await expect(bio.createPage("cv")).rejects.toMatchObject({ status: 409 })
    await expect(bio.renamePage("cv", "taken")).rejects.toMatchObject({
      status: 409,
    })
    await expect(urls.createShortUrl("https://a.it", "cv")).rejects.toThrow()
    const id = (await urls.getUrlByShortCode("taken"))?.id ?? 0
    for (const edit of [
      { shortCode: "cv" },
      { shortCode: "cv", removeCodes: ["taken"] },
      { addAliases: ["cv"] },
    ])
      await expect(urls.editUrl(id, edit)).rejects.toThrow("bio page")
    await expect(urls.addAlias(id, "cv")).rejects.toThrow("bio page")
  })

  it("checks what the new blocks need", async () => {
    const event_at = "2030-01-01T00:00:00Z"
    const refused = [
      { block_type: "embed", direct_url: "https://example.com" },
      { block_type: "feed", direct_url: "mailto:a@b.it" },
      { block_type: "feed" },
      { block_type: "countdown" },
      { block_type: "text", event_at },
    ] as const
    for (const block of refused)
      await expect(
        bio.createBlock(block as BioBlockInput)
      ).rejects.toMatchObject({
        status: 400,
      })
    await bio.createBlock({ block_type: "countdown", event_at })
    await bio.createBlock({
      block_type: "embed",
      direct_url: "https://youtu.be/dQw4w9WgXcQ",
      translation: { title: "Ciao" },
    })
    await bio.createBlock({
      block_type: "feed",
      direct_url: "https://a.it/feed",
    })
    const blocks = (await bio.getBioPage())?.blocks
    expect(blocks?.map((b) => b.block_type)).toEqual([
      "countdown",
      "embed",
      "feed",
    ])
    expect(blocks?.[1].translation?.title).toBe("Ciao")
  })
})

describe("embeds", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3", "dQw4w9WgXcQ?autoplay"],
    ["https://youtu.be/dQw4w9WgXcQ?si=x", "youtube-nocookie.com"],
    [
      "https://open.spotify.com/intl-it/track/4uLU6hMCjMI75M1A2tKUQC",
      "/embed/track/4uLU",
    ],
    ["https://cal.com/ada/30min?x=1", "https://cal.com/ada/30min"],
  ])("accepts %s", (url, part) => {
    expect(parseEmbed(url)?.src).toContain(part)
  })

  it.each([
    "https://www.youtube.com/@ada",
    "https://youtube.com.evil.it/watch?v=dQw4w9WgXcQ",
    "https://evilcal.com/ada",
    "http://cal.com/ada",
    "https://cal.com",
    "javascript:alert(1)",
    "",
  ])("refuses %s", (url) => {
    expect(parseEmbed(url)).toBeNull()
  })
})

describe("page language", () => {
  const translation = { lang: "en", bio: "Hi", badge_text: "", avatar_alt: "" }
  const page = { lang: "it", translation }

  it.each([
    [null, "it"],
    ["en-GB,en;q=0.9,it;q=0.8", "en"],
    ["en;q=0.5, it-IT", "it"],
    ["it;q=0, de", "en"],
    ["de-DE,de", "en"],
    ["*", "it"],
  ])("answers %s in %s", (header, lang) => {
    expect(pickLanguage(page, header)).toBe(lang)
  })

  it("lets the visitor choose, among what exists", () => {
    expect(pickLanguage(page, "it", "en")).toBe("en")
    expect(pickLanguage(page, "it", "fr")).toBe("it")
    expect(pickLanguage({ lang: "it", translation: null }, "en", "en")).toBe(
      "it"
    )
  })

  it("falls back word by word", () => {
    const words = { title: "Titolo", subtitle: "Sotto", content: null }
    const { page: shown, blocks } = localizeBio(
      {
        page: { ...page, bio: "Ciao", badge_text: "Libero", avatar_alt: "" },
        blocks: [
          {
            ...words,
            image_alt: null,
            period: null,
            translation: {
              title: "Title",
              subtitle: "",
              content: "",
              image_alt: "",
              period: "",
            },
          },
        ],
      },
      "en"
    )
    expect(shown).toMatchObject({
      lang: "en",
      other_lang: "it",
      bio: "Hi",
      badge_text: "Libero",
    })
    expect(blocks[0]).toMatchObject({ title: "Title", subtitle: "Sotto" })
  })
})

describe("feeds", () => {
  const rss = `<?xml version="1.0"?><rss><channel><title>Blog</title><link>https://a.it</link>
<item><title>Old</title><link>https://a.it/old</link><pubDate>Mon, 01 Jun 2026 10:00:00 GMT</pubDate></item>
<item><title><![CDATA[New & <b>bold</b>]]></title><link>/new?a=1&amp;b=2</link><pubDate>Tue, 02 Jun 2026 10:00:00 GMT</pubDate></item>
<item><title>Bad</title><link>javascript:alert(1)</link><pubDate>Wed, 03 Jun 2026 10:00:00 GMT</pubDate></item>
</channel></rss>`
  const atom = `<feed><entry><title type="html">v2 &amp;amp; more</title>
<link rel="edit" href="https://a.it/edit"/><link rel="alternate" href="https://a.it/v2"/>
<updated>2026-06-02T10:00:00Z</updated></entry></feed>`

  it("finds the newest safe entry", () => {
    expect(feedItems(rss, "https://a.it/feed")[0]).toEqual({
      title: "New & bold",
      url: "https://a.it/new?a=1&b=2",
      published: "2026-06-02T10:00:00.000Z",
    })
    expect(feedItems(atom, "https://a.it")[0]).toMatchObject({
      title: "v2 & more",
      url: "https://a.it/v2",
    })
    expect(feedItems("<rss></rss>", "https://a.it")).toEqual([])
  })

  it("reads the usual ways to write RSS and Atom", () => {
    const dated = `<rdf:RDF><item rdf:about="x"><title><![CDATA[Fish &amp; <em class="a">chips</em>]]></title>
<link>posts/1?a=1&amp;b=2</link><dc:date>2026-06-02T12:00:00+02:00</dc:date></item></rdf:RDF>`
    expect(feedItems(dated, "https://a.it/blog/feed")[0]).toEqual({
      title: "Fish & chips",
      url: "https://a.it/blog/posts/1?a=1&b=2",
      published: "2026-06-02T10:00:00.000Z",
    })
    const quoted = `<feed xmlns='http://www.w3.org/2005/Atom'><entry>
<title type='html'>&lt;b&gt;Big&lt;/b&gt; news</title>
<link rel='self' href='https://a.it/self'/>
<link
  rel='alternate'
  type='text/html'
  href='https://a.it/big?a=1&amp;b=2'
/>
<published>2026-06-02T10:00:00Z</published></entry></feed>`
    expect(feedItems(quoted, "https://a.it")[0]).toEqual({
      title: "Big news",
      url: "https://a.it/big?a=1&b=2",
      published: "2026-06-02T10:00:00.000Z",
    })
  })

  const item = (xml: string) => feedItems(xml, "https://a.it")[0]
  it.each<[string, (size: number) => unknown]>([
    [
      "text full of <",
      (size) =>
        item(`<item><link>/a</link><title>${"<".repeat(size)}</title></item>`),
    ],
    [
      "open link tags in an entry",
      (size) => item(`<item>${"<link ".repeat(size / 6)}</item>`),
    ],
    [
      "open link tags in a page",
      (size) => feedLinkOf("<link ".repeat(size / 6), "https://a.it"),
    ],
    [
      "open title tags",
      (size) =>
        item(`<item><link>/a</link>${"<title ".repeat(size / 7)}</item>`),
    ],
  ])("reads broken markup in linear time: %s", (_, parse) => {
    // The small one fails first: at 2 MB, quadratic work would take minutes.
    for (const size of [256 * 1024, 2 * 1024 * 1024]) {
      const start = performance.now()
      parse(size)
      expect(performance.now() - start).toBeLessThan(1000)
    }
  })

  it("follows the feed a page declares, and explains failures", async () => {
    const html = `<html><link rel="alternate" type="application/rss+xml" href="/rss"></html>`
    expect(feedLinkOf(html, "https://a.it/blog")).toBe("https://a.it/rss")
    const answers: Record<string, string> = {
      "https://a.it/": html,
      "https://a.it/rss": rss,
      "https://a.it/none": "<html></html>",
    }
    const fetch: typeof safeFetch = async (url) => ({
      status: url in answers ? 200 : 404,
      url,
      headers: {},
      body: Buffer.from(answers[url] ?? ""),
    })
    expect((await fetchFeed("https://a.it/", 1, fetch))[0]).toMatchObject({
      url: "https://a.it/new?a=1&b=2",
    })
    await expect(fetchFeed("https://a.it/none", 1, fetch)).rejects.toThrow(
      "No RSS"
    )
    await expect(fetchFeed("https://a.it/x", 1, fetch)).rejects.toThrow("404")
  })
})

describe("data for search engines", () => {
  const main = {
    display_name: "Ada",
    bio: "Notes on engines",
    avatar_url: "/bio-assets/a.png",
    lang: "it",
    slug: null,
    vcard: { title: "Analyst", organization: "Engines" },
  } as Parameters<typeof personJsonLd>[0]
  const projects = {
    display_name: "</script><b>",
    bio: "By Ada",
    avatar_url: "/bio-assets/b.png",
    lang: "it",
    slug: "projects",
    vcard: null,
  }
  const social = (direct_url: string) => ({
    block_type: "social" as const,
    url_id: null,
    direct_url,
  })
  const blocks = [
    social("https://github.com/a"),
    social("https://github.com/a"),
    social("mailto:a@b.it"),
    social("https://a.it/"),
    social("https://www.a.it/links"),
    { ...social(""), url_id: 1, direct_url: null, short_code: "x" },
  ]
  const ada = {
    "@type": "Person",
    "@id": "https://a.it/#person",
    name: "Ada",
    url: "https://a.it",
    description: "Notes on engines",
    image: "https://a.it/bio-assets/a.png",
    jobTitle: "Analyst",
    worksFor: { "@type": "Organization", name: "Engines" },
    sameAs: ["https://github.com/a"],
  }

  it("names the person of the main page", () => {
    expect(personJsonLd(main, blocks, "a.it")).toEqual({
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      url: "https://a.it/",
      inLanguage: "it",
      mainEntity: ada,
    })
  })

  it("names the same person on another page, which keeps its title", () => {
    const data = personJsonLd(projects, blocks, "a.it", main)
    expect(data).toEqual({
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      url: "https://a.it/p/projects",
      inLanguage: "it",
      name: "</script><b>",
      mainEntity: ada,
    })
    expect(jsonLdScript(data)).not.toContain("<")
  })

  it("invents no person while the main page is offline", () => {
    const data = personJsonLd(projects, blocks, "a.it", null)
    expect(data).toMatchObject({ "@type": "ProfilePage", name: "</script><b>" })
    expect(data.mainEntity).toBeUndefined()
  })

  it("leaves out profiles when all links stay on the site", () => {
    const data = personJsonLd(main, [social("https://a.it/")], "a.it")
    expect(data.mainEntity).toBeDefined()
    expect(data.mainEntity?.sameAs).toBeUndefined()
  })
})

it("gives chats and social networks a complete card", () => {
  const page = {
    display_name: "Ada",
    bio: "One\n\ntwo",
    lang: "it",
    other_lang: "en",
    slug: null,
    updated_at: new Date(1000),
  }
  expect(bioMetadata(page, "a.it", false)).toMatchObject({
    description: "One two",
    alternates: { canonical: "/", languages: { en: "/links?lang=en" } },
    openGraph: {
      siteName: "a.it",
      url: "/",
      locale: "it_IT",
      alternateLocale: "en_US",
      images: [
        { url: `/preview.png?lang=it&v=${PREVIEW_VERSION}-1000`, width: 1200 },
      ],
    },
    twitter: { card: "summary_large_image" },
  })
  const cv = { ...page, bio: "", slug: "cv", lang: "not a tag" }
  expect(bioMetadata(cv, "a.it", true)).toMatchObject({
    description: null,
    openGraph: { url: "/p/cv?lang=not%20a%20tag", description: "Ada" },
  })
  expect(bioMetadata(cv, "a.it", true).openGraph).toMatchObject({
    locale: undefined,
  })
})
