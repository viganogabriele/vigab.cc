import { mkdir, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import type { Pool } from "pg"
import sharp from "sharp"
import { beforeEach, describe, expect, it, vi } from "vitest"

const { entries, poolHolder } = vi.hoisted(() => ({
  entries: new Map<string, string>(),
  poolHolder: { current: null as Pool | null },
}))

vi.mock("next/cache", () => ({
  revalidateTag: () => entries.clear(),
  unstable_cache:
    (cb: (...args: unknown[]) => Promise<unknown>, parts: string[]) =>
    async (...args: unknown[]) => {
      const key = JSON.stringify([parts, args])
      const hit = entries.get(key)
      if (hit) return JSON.parse(hit)
      const value = await cb(...args)
      entries.set(key, JSON.stringify(value))
      return value
    },
}))

vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getPool: () => ({
    query: (sql: string, params?: unknown[]) =>
      poolHolder.current?.query(sql, params),
    connect: () => poolHolder.current?.connect(),
  }),
}))

import { GET as getWebFinger } from "@/app/.well-known/webfinger/route"
import { GET as getAvatar } from "@/app/(bio)/avatar/route"
import { GET as getAvatarPng } from "@/app/(bio)/avatar-png/route"
import { GET as getCard } from "@/app/(bio)/card.svg/route"
import { GET as getProfile } from "@/app/(bio)/profile.json/route"
import { revalidateBio } from "@/lib/bio-cache"
import { parseAvatarSize } from "@/lib/bio-profile"
import { bioService } from "@/lib/bio-service"
import { photoDisposition } from "@/lib/photo-response"
import { resetDatabase } from "@/lib/test-postgres"
import { UrlService } from "@/lib/url-service"

const bytes = async (response: Response) =>
  Buffer.from(await response.arrayBuffer())

async function makePng(color: { r: number; g: number; b: number }) {
  return sharp({
    create: { width: 320, height: 320, channels: 3, background: color },
  })
    .png()
    .toBuffer()
}

async function publishRoot(
  fields: Parameters<typeof bioService.upsertBioPage>[0] = {
    display_name: "Ada <Lovelace>",
  }
) {
  const avatar = await bioService.createAsset(
    await makePng({ r: 20, g: 120, b: 200 })
  )
  const page = await bioService.upsertBioPage({
    is_published: true,
    bio: "Mathematician & programmer writing notes on engines.",
    badge_text: "Founder",
    avatar_url: avatar,
    avatar_alt: "Ada portrait",
    vcard: {
      email: "ada@vigab.cc",
      phone: "",
      organization: "Analytical Co",
      title: "Engineer",
    },
    translation: {
      lang: "en",
      bio: "English bio line",
      badge_text: "Maker",
    },
    ...fields,
  })
  revalidateBio()
  return page
}

beforeEach(async () => {
  poolHolder.current = await resetDatabase()
  entries.clear()
})

describe("parseAvatarSize", () => {
  it("snaps requested sizes to discrete buckets and ignores invalid input", () => {
    expect(parseAvatarSize(null)).toBeNull()
    expect(parseAvatarSize("")).toBeNull()
    expect(parseAvatarSize("0")).toBeNull()
    expect(parseAvatarSize("-10")).toBeNull()
    expect(parseAvatarSize("abc")).toBeNull()
    expect(parseAvatarSize("32")).toBe(64)
    expect(parseAvatarSize("64")).toBe(64)
    expect(parseAvatarSize("100")).toBe(128)
    expect(parseAvatarSize("256")).toBe(256)
    expect(parseAvatarSize("512")).toBe(512)
    expect(parseAvatarSize("513")).toBe(1024)
    expect(parseAvatarSize("1400")).toBe(2048)
    expect(parseAvatarSize("9999")).toBe(4096)
  })
})

describe("/avatar", () => {
  it("serves the root avatar with ETag, resizing, and updates when replaced", async () => {
    expect(
      (await getAvatar(new Request("https://vigab.cc/avatar"))).status
    ).toBe(404)

    await publishRoot()
    const first = await getAvatar(new Request("https://vigab.cc/avatar"))
    expect(first.status).toBe(200)
    expect(first.headers.get("content-type")).toBe("image/png")
    expect(first.headers.get("access-control-allow-origin")).toBe("*")
    const etag = first.headers.get("etag") ?? ""
    expect(etag).toBeTruthy()
    expect(await sharp(await bytes(first)).metadata()).toMatchObject({
      width: 320,
      height: 320,
    })

    const cached = await getAvatar(
      new Request("https://vigab.cc/avatar", {
        headers: { "if-none-match": `W/${etag}` },
      })
    )
    expect(cached.status).toBe(304)

    const resized = await getAvatar(
      new Request("https://vigab.cc/avatar?s=100")
    )
    expect(resized.status).toBe(200)
    expect(await sharp(await bytes(resized)).metadata()).toMatchObject({
      format: "png",
      width: 128,
      height: 128,
    })

    const nextAsset = await bioService.createAsset(
      await makePng({ r: 220, g: 40, b: 40 })
    )
    await bioService.patchBioPage({ avatar_url: nextAsset })
    revalidateBio()
    const updated = await getAvatar(new Request("https://vigab.cc/avatar"))
    expect(updated.headers.get("etag")).not.toBe(etag)

    await bioService.patchSettings({ password: "secret-password" })
    revalidateBio()
    expect(
      (await getAvatar(new Request("https://vigab.cc/avatar"))).status
    ).toBe(404)
  })

  it("supports nested bundled avatars and updates ETag when bytes change", async () => {
    const dir = path.join(
      process.cwd(),
      "public/bio-assets/__test_nested_avatar"
    )
    const file = path.join(dir, "me.png")
    await mkdir(dir, { recursive: true })
    try {
      await writeFile(file, await makePng({ r: 10, g: 20, b: 30 }))
      await publishRoot({
        display_name: "Ada",
        avatar_url: "/bio-assets/__test_nested_avatar/me.png",
      })

      const first = await getAvatar(new Request("https://vigab.cc/avatar"))
      expect(first.status).toBe(200)
      const firstEtag = first.headers.get("etag") ?? ""
      expect(firstEtag).toBeTruthy()

      const cardBefore = await (
        await getCard(new Request("https://vigab.cc/card.svg"))
      ).text()
      expect(cardBefore).toContain("data:image/png;base64,")

      // Replace file bytes under the same bundled path.
      await writeFile(file, await makePng({ r: 240, g: 200, b: 10 }))

      const second = await getAvatar(
        new Request("https://vigab.cc/avatar", {
          headers: { "if-none-match": firstEtag },
        })
      )
      expect(second.status).toBe(200)
      expect(second.headers.get("etag")).not.toBe(firstEtag)

      const cardAfter = await (
        await getCard(new Request("https://vigab.cc/card.svg"))
      ).text()
      expect(cardAfter).not.toBe(cardBefore)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

/** A wide picture, clear on the left and red on the right. */
async function makeCutout(format: "png" | "webp", width = 1400, height = 700) {
  const half = await sharp({
    create: {
      width: width / 2,
      height,
      channels: 4,
      background: { r: 200, g: 30, b: 30, alpha: 1 },
    },
  })
    .png()
    .toBuffer()
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: half, left: width / 2, top: 0 }])
    .toFormat(format)
    .toBuffer()
}

const photo = (query = "", headers?: HeadersInit) =>
  getAvatarPng(new Request(`https://vigab.cc/avatar-png${query}`, { headers }))
const avatar = (query = "") =>
  getAvatar(new Request(`https://vigab.cc/avatar${query}`))
const sizeOf = async (response: Response) => {
  const { format, width, height } = await sharp(
    await bytes(response)
  ).metadata()
  return [format, width, height]
}

async function publishCutout(data: Buffer, on = true) {
  await publishRoot({
    display_name: "Gabriele Viganò",
    avatar_cutout_url: await bioService.createAsset(data),
  })
  await bioService.patchSettings({ cutout_public: on })
  revalidateBio()
}

describe("/avatar sizes and download", () => {
  it("goes up to the size of the file and never enlarges", async () => {
    await publishRoot({
      display_name: "Ada",
      avatar_url: await bioService.createAsset(await makeCutout("webp")),
    })
    expect(await sizeOf(await avatar())).toEqual(["webp", 1400, 700])
    expect(await sizeOf(await avatar("?s=256"))).toEqual(["png", 256, 256])
    expect(await sizeOf(await avatar("?s=512"))).toEqual(["png", 512, 512])
    expect(await sizeOf(await avatar("?s=1400"))).toEqual(["png", 700, 700])
  })

  it("names the file after the person, with the type that is served", async () => {
    await publishRoot({
      display_name: "Gabriele Viganò",
      avatar_url: await bioService.createAsset(await makeCutout("webp")),
    })
    expect((await avatar()).headers.get("content-disposition")).toBeNull()
    expect((await avatar("?download")).headers.get("content-disposition")).toBe(
      'attachment; filename="gabriele-vigano.webp"'
    )
    expect(
      (await avatar("?download&s=64")).headers.get("content-disposition")
    ).toBe('attachment; filename="gabriele-vigano.png"')
  })
})

describe("photoDisposition", () => {
  it.each([
    ["Gabriele Viganò", "gabriele-vigano"],
    ["Łukasz O’Brien-Strauß", "lukasz-obrien-strauss"],
    ['  "A"\r\nB; ', "a-b"],
    ["🙂", "avatar"],
  ])("makes a plain name of %j", (name, file) => {
    expect(photoDisposition(name, "png")).toBe(
      `attachment; filename="${file}.png"`
    )
  })

  it.each([
    ["山田 太郎", "avatar", "山田-太郎"],
    ["Анна Smith", "smith", "анна-smith"],
    ["ガブリ", "avatar", "ガブリ"],
  ])("keeps the letters of %s", (name, plain, full) => {
    expect(photoDisposition(name, "png")).toBe(
      `attachment; filename="${plain}.png"; filename*=UTF-8''${encodeURIComponent(`${full}.png`)}`
    )
  })
})

describe("/avatar-png", () => {
  it("is closed until its owner opens it, and closes again", async () => {
    await publishCutout(await makeCutout("webp"), false)
    expect((await photo()).status).toBe(404)
    await bioService.patchSettings({ cutout_public: true })
    revalidateBio()
    const open = await photo()
    expect(open.status).toBe(200)
    await bioService.patchSettings({ cutout_public: false })
    revalidateBio()
    // Also for who has a copy and only asks whether it is still good.
    const etag = open.headers.get("etag") ?? ""
    expect((await photo("", { "if-none-match": etag })).status).toBe(404)
  })

  it("answers 404 without the photo, offline or with a password", async () => {
    await publishRoot()
    await bioService.patchSettings({ cutout_public: true })
    revalidateBio()
    expect((await photo()).status).toBe(404)

    await publishCutout(await makeCutout("png"))
    expect((await photo()).status).toBe(200)
    await bioService.patchSettings({ password: "secret-password" })
    revalidateBio()
    expect((await photo()).status).toBe(404)
    await bioService.patchSettings({ password: null })
    await bioService.patchBioPage({ is_published: false })
    revalidateBio()
    expect((await photo()).status).toBe(404)
  })

  it("turns a WebP into a whole PNG that is still transparent", async () => {
    await publishCutout(await makeCutout("webp"))
    const response = await photo("?download")
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "image/png",
      "access-control-allow-origin": "*",
      "x-content-type-options": "nosniff",
      "cache-control": "public, max-age=300, s-maxage=300",
      "content-disposition": 'attachment; filename="gabriele-vigano.png"',
    })
    const { data, info } = await sharp(await bytes(response))
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(info).toMatchObject({ width: 1400, height: 700, channels: 4 })
    expect(data[3]).toBe(0)
    expect(data[1399 * 4 + 3]).toBe(255)

    const etag = response.headers.get("etag") ?? ""
    expect((await photo("", { "if-none-match": etag })).status).toBe(304)
    expect((await photo("?s=64", { "if-none-match": etag })).status).toBe(200)
  })

  it("serves a PNG as it was saved", async () => {
    const data = await makeCutout("png")
    await publishCutout(data)
    expect((await bytes(await photo())).equals(data)).toBe(true)
  })

  it("gets smaller without being cropped, never larger", async () => {
    await publishCutout(await makeCutout("webp"))
    expect(await sizeOf(await photo("?s=500"))).toEqual(["png", 512, 256])
    expect(await sizeOf(await photo("?s=1000"))).toEqual(["png", 1024, 512])
    expect(await sizeOf(await photo("?s=4000"))).toEqual(["png", 1400, 700])
  })

  it("is listed in the public profile only while it is open", async () => {
    const profile = async () =>
      (await getProfile(new Request("https://vigab.cc/profile.json"))).json()
    await publishCutout(await makeCutout("webp"), false)
    expect(await profile()).not.toHaveProperty("avatar_png")
    await bioService.patchSettings({ cutout_public: true })
    revalidateBio()
    expect(await profile()).toMatchObject({
      avatar_png: "https://vigab.cc/avatar-png",
    })
  })
})

describe("/profile.json", () => {
  it("exposes localized public profile data and respects visibility", async () => {
    const pool = poolHolder.current
    if (!pool) throw new Error("Expected test database pool")
    const urls = new UrlService({ pool })
    const short = await urls.createShortUrl(
      "https://example.com/project",
      "proj"
    )
    await publishRoot()
    for (const block of [
      {
        block_type: "social" as const,
        title: "Mastodon",
        direct_url: "https://mastodon.social/@ada",
        icon_key: "mastodon" as const,
        is_active: true,
        is_featured: false,
        bento_size: "1x1" as const,
      },
      {
        block_type: "social" as const,
        title: "Short link social",
        url_id: short.id,
        icon_key: "github" as const,
        is_active: true,
        is_featured: false,
        bento_size: "1x1" as const,
      },
      {
        block_type: "link" as const,
        title: "My project",
        subtitle: "Built in 2026",
        url_id: short.id,
        is_active: true,
        is_featured: true,
        bento_size: "2x1" as const,
      },
      {
        block_type: "link" as const,
        title: "Hidden link",
        direct_url: "https://secret.example",
        is_active: false,
        is_featured: false,
        bento_size: "2x1" as const,
      },
    ])
      await bioService.createBlock(block)
    revalidateBio()

    const res = await getProfile(new Request("https://vigab.cc/profile.json"))
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe(
      "application/json; charset=utf-8"
    )
    expect(res.headers.get("access-control-allow-origin")).toBe("*")
    const body = await res.json()
    expect(body).toMatchObject({
      name: "Ada <Lovelace>",
      badge: "Founder",
      bio: "Mathematician & programmer writing notes on engines.",
      url: "https://vigab.cc/",
      lang: "it",
      languages: ["it", "en"],
      avatar: "https://vigab.cc/avatar",
      avatar_alt: "Ada portrait",
      vcard: "https://vigab.cc/contact.vcf",
      card: "https://vigab.cc/card.svg",
      job_title: "Engineer",
      organization: "Analytical Co",
      socials: [
        {
          title: "Mastodon",
          icon: "mastodon",
          url: "https://mastodon.social/@ada",
          verified: true,
        },
        {
          title: "Short link social",
          icon: "github",
          url: "https://vigab.cc/proj",
          verified: false,
        },
      ],
      links: [
        {
          title: "My project",
          subtitle: "Built in 2026",
          url: "https://vigab.cc/proj",
          featured: true,
        },
      ],
    })

    const enRes = await getProfile(
      new Request("https://vigab.cc/profile.json?lang=en")
    )
    const enBody = await enRes.json()
    expect(enBody.lang).toBe("en")
    expect(enBody.bio).toBe("English bio line")
    expect(enBody.badge).toBe("Maker")

    await bioService.patchSettings({ visibility: "unlisted" })
    revalidateBio()
    expect(
      (await getProfile(new Request("https://vigab.cc/profile.json"))).status
    ).toBe(404)
  })
})

describe("/.well-known/webfinger", () => {
  it("answers for the site URL and same-domain vCard email only", async () => {
    await publishRoot()

    const missing = await getWebFinger(
      new Request("https://vigab.cc/.well-known/webfinger")
    )
    expect(missing.status).toBe(400)

    const byUrl = await getWebFinger(
      new Request(
        "https://vigab.cc/.well-known/webfinger?resource=https://vigab.cc"
      )
    )
    expect(byUrl.status).toBe(200)
    expect(byUrl.headers.get("content-type")).toBe(
      "application/jrd+json; charset=utf-8"
    )
    expect(await byUrl.json()).toEqual({
      subject: "https://vigab.cc/",
      links: [
        {
          rel: "http://webfinger.net/rel/profile-page",
          type: "text/html",
          href: "https://vigab.cc/",
        },
        {
          rel: "http://webfinger.net/rel/avatar",
          href: "https://vigab.cc/avatar",
        },
        {
          rel: "self",
          type: "application/json",
          href: "https://vigab.cc/profile.json",
        },
        {
          rel: "vcard",
          type: "text/vcard",
          href: "https://vigab.cc/contact.vcf",
        },
      ],
    })

    const byAcct = await getWebFinger(
      new Request(
        "https://vigab.cc/.well-known/webfinger?resource=acct:ADA@vigab.cc"
      )
    )
    expect(byAcct.status).toBe(200)
    expect(await byAcct.json()).toMatchObject({
      subject: "acct:ada@vigab.cc",
      aliases: ["https://vigab.cc/"],
    })

    const unknown = await getWebFinger(
      new Request(
        "https://vigab.cc/.well-known/webfinger?resource=acct:other@vigab.cc"
      )
    )
    expect(unknown.status).toBe(404)

    // External email domains must not be answered for on this host.
    await bioService.patchBioPage({
      vcard: {
        email: "ada@external.example",
        phone: "",
        organization: "",
        title: "",
        linkedin: "",
        github: "",
        note: "",
      },
    })
    revalidateBio()
    expect(
      (
        await getWebFinger(
          new Request(
            "https://vigab.cc/.well-known/webfinger?resource=acct:ada@external.example"
          )
        )
      ).status
    ).toBe(404)
  })
})

describe("/card.svg", () => {
  it("renders a safe, self-contained SVG card with inline avatar and plain colors", async () => {
    const readAsset = vi.spyOn(bioService, "getAsset")
    await publishRoot({
      display_name: "Ada \u0001<Lovelace>",
      style: { base_color: "#112233" },
    })

    const res = await getCard(new Request("https://vigab.cc/card.svg"))
    expect(res.status).toBe(200)
    expect(res.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8")
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=300, s-maxage=300"
    )
    expect(res.headers.get("content-security-policy")).toBe(
      "default-src 'none'; img-src data:"
    )
    const svg = await res.text()
    expect(svg).toContain("<svg ")
    expect(svg).toContain("Ada &lt;Lovelace&gt;")
    expect(svg).not.toContain("\u0001")
    expect(svg).toContain("data:image/png;base64,")
    expect(svg).toContain("vigab.cc")
    expect(svg).not.toContain("color-mix(")

    // Second hit uses the Data Cache.
    await getCard(new Request("https://vigab.cc/card.svg"))
    expect(readAsset).toHaveBeenCalledTimes(1)

    // Supports explicit light/dark theme override and localization.
    const lightEn = await (
      await getCard(
        new Request("https://vigab.cc/card.svg?theme=light&lang=en")
      )
    ).text()
    expect(lightEn).toContain("English bio line")
    expect(lightEn).toContain("Maker")

    // Transient asset failure renders without avatar, skips Data Cache, and sends no-store.
    entries.clear()
    readAsset.mockRejectedValueOnce(new Error("db hiccup"))
    const fallbackRes = await getCard(new Request("https://vigab.cc/card.svg"))
    expect(fallbackRes.headers.get("cache-control")).toBe("no-store")
    const fallback = await fallbackRes.text()
    expect(fallback).not.toContain("data:image/png;base64,")
    const recoveredRes = await getCard(new Request("https://vigab.cc/card.svg"))
    expect(recoveredRes.headers.get("cache-control")).toBe(
      "public, max-age=300, s-maxage=300"
    )
    const recovered = await recoveredRes.text()
    expect(recovered).toContain("data:image/png;base64,")
    readAsset.mockRestore()
  })
})
