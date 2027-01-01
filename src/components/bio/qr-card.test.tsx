import jsQR from "jsqr"
import { renderToStaticMarkup } from "react-dom/server"
import sharp from "sharp"
import { beforeAll, describe, expect, it } from "vitest"
import { localizeBio } from "@/lib/bio-language"
import { QR_FRAMES, QR_LOOK_NAMES, qrStyleSchema } from "@/lib/qr-config"
import {
  bioBlockLookSchema,
  bioBlockPatchSchema,
  bioBlockRecordFields,
  bioBlockSchema,
  bioStyleSchema,
} from "@/lib/validations"
import { BioPageView, type BioPageViewProps } from "./bio-page-view"

type Block = BioPageViewProps["blocks"][number]

const page: BioPageViewProps["page"] = {
  display_name: "Ada",
  slug: "meet",
  lang: "en",
  bio: "",
  badge_text: null,
  layout_mode: "bento",
  theme_preset: "minimal-dark",
  avatar_url: "/bio-assets/me.png",
  avatar_cutout_url: null,
  avatar_alt: "",
  vcard: null,
  accent_color: null,
  style: bioStyleSchema.parse({ share: false, share_photo: false }),
}
const qrBlock = (patch: Partial<Block> = {}): Block => ({
  id: 1,
  position: 0,
  block_type: "qr",
  bento_size: "2x1",
  is_featured: false,
  title: "",
  subtitle: null,
  content: null,
  short_code: null,
  icon_key: null,
  url_id: null,
  direct_url: null,
  image_url: null,
  image_alt: null,
  color: null,
  look: null,
  event_at: null,
  period: null,
  extra: null,
  ...patch,
})
describe("the share button", () => {
  const share = (style: object, blocks: Block[] = []) =>
    renderToStaticMarkup(
      <BioPageView
        page={{ ...page, style: bioStyleSchema.parse(style) }}
        domain="vigab.test"
        blocks={blocks}
      />
    )

  it("is a word, or a QR code icon even without social links", () => {
    const word = share({ share: true, share_photo: false })
    expect(word).toContain(">Share</button>")
    expect(word).not.toContain('data-icon-only="true"')

    const icon = share({
      share: true,
      share_button: "icon",
      share_photo: false,
    })
    expect(icon).not.toMatch(/data-icon-only[^>]*>Share</)
    expect(icon).toContain('aria-label="Show the QR code and share"')
    expect(icon).toContain('data-icon-only="true"')
    expect(icon).toContain("<dialog")
  })

  it("stays away when sharing is off", () => {
    expect(
      share({ share: false, share_button: "icon", share_photo: false })
    ).not.toContain("Show the QR code")
  })
})

const draw = (patch?: Partial<Block>, props: Partial<BioPageViewProps> = {}) =>
  renderToStaticMarkup(
    <BioPageView
      page={page}
      domain="vigab.test"
      blocks={[qrBlock(patch)]}
      {...props}
    />
  )
const codes = (html: string) =>
  html.match(/<svg[^>]*role="img".*?<\/svg>/g) ?? []

let photo = ""
beforeAll(async () => {
  // Stripes, which look like squares of the code when they are in the way.
  const stripes = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96">${Array.from({ length: 12 }, (_, i) => `<path d="M${i * 8} 0h4v96h-4z"/>`).join("")}</svg>`
  const png = await sharp(Buffer.from(stripes))
    .flatten({ background: "#ffffff" })
    .png()
    .toBuffer()
  photo = `data:image/png;base64,${png.toString("base64")}`
})

/**
 * What a phone reads from the drawing on the page. Like a camera that moves, it
 * tries a few distances, never quite in focus. With a frame around the code the
 * drawing is larger, by `scale`, so that the code itself is not smaller.
 */
async function scan(svg = "", scale = 1) {
  const file = Buffer.from(svg.replace(/(<image href=")[^"]+/, `$1${photo}`))
  for (const distance of [160, 120, 200, 300, 480]) {
    const size = Math.round(distance * scale)
    const picture = await sharp(file)
      // A code without its own white background could not be read.
      .flatten({ background: "#000000" })
      .resize(size, size, { fit: "contain", background: "#000000" })
      .png()
      .toBuffer()
    const { data } = await sharp(picture)
      .blur(distance / 100)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const found = jsQR(new Uint8ClampedArray(data), size, size, {
      inversionAttempts: "dontInvert",
    })
    if (found) return found.data
  }
  return null
}

describe("QR code card", () => {
  it("opens the page it is on, with or without the photo", async () => {
    const [plain] = codes(draw())
    expect(plain).not.toContain("<image")
    expect(await scan(plain)).toBe("https://vigab.test/meet?src=qr")

    const [pictured] = codes(draw({ extra: { qr_photo: true } }))
    expect(pictured).toContain("<image")
    expect(await scan(pictured)).toBe("https://vigab.test/meet?src=qr")

    const [root] = codes(
      draw({ extra: { qr_photo: true } }, { page: { ...page, slug: null } })
    )
    expect(await scan(root)).toBe("https://vigab.test/?src=qr")
  })

  it("opens a short link or any address", async () => {
    const link = { url_id: 7, short_code: "events/2027" }
    expect(await scan(codes(draw(link))[0])).toBe(
      "https://vigab.test/events/2027?src=qr"
    )
    const direct_url = "https://example.com/tickets?day=1&seat=è"
    expect(await scan(codes(draw({ direct_url }))[0])).toBe(direct_url)
  })

  it.each(["page", ...QR_LOOK_NAMES])(
    "can be scanned in the look %s, square and on white",
    async (qr_style) => {
      for (const qr_photo of [false, true]) {
        const [svg = ""] = codes(draw({ extra: { qr_style, qr_photo } }))
        const [, width, height] =
          svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/) ?? []
        expect(width).toBe(height)
        expect(svg).toContain('fill="#ffffff"')
        expect(svg).not.toContain("<text")
        expect(await scan(svg)).toBe("https://vigab.test/meet?src=qr")
      }
    }
  )

  it.each(QR_FRAMES)(
    "can be scanned in the frame %s, with the words written on it",
    async (frame) => {
      const qr_style = qrStyleSchema.parse({ frame, caption: "Inquadrami" })
      for (const qr_photo of [false, true]) {
        const html = draw({ extra: { qr_style, qr_photo } })
        const [svg = ""] = codes(html)
        expect(html.includes('data-framed="true"')).toBe(frame !== "none")
        expect(svg.includes(">Inquadrami</text>")).toBe(frame !== "none")
        const height = (code = "") =>
          Number(code.match(/viewBox="0 0 [\d.]+ ([\d.]+)"/)?.[1])
        const bare = height(codes(draw({ extra: { qr_photo } }))[0])
        expect(await scan(svg, height(svg) / bare)).toBe(
          "https://vigab.test/meet?src=qr"
        )
      }
    }
  )

  it("says what it opens in the language of the page", () => {
    expect(draw()).toContain('aria-label="QR code that opens vigab.test/meet"')
    expect(draw({}, { page: { ...page, lang: "it" } })).toContain(
      'aria-label="Codice QR che apre vigab.test/meet"'
    )
  })

  it("translates its words", () => {
    const block = {
      ...qrBlock({ title: "Inquadrami", subtitle: "Resta in contatto" }),
      translation: {
        title: "Scan me",
        subtitle: "Keep in touch",
        content: "",
        image_alt: "",
        period: "",
      },
    }
    const translation = { lang: "en", bio: "", badge_text: "", avatar_alt: "" }
    const { blocks } = localizeBio(
      { page: { ...page, lang: "it", translation }, blocks: [block] },
      "en"
    )
    const html = draw({}, { blocks })
    expect(html).toContain("Scan me")
    expect(html).toContain("Keep in touch")
  })

  it("follows the screens of the card, without sharing colors by id", () => {
    const look = (value: object) => ({
      look: bioBlockLookSchema.parse(value),
      extra: { qr_style: "ink" },
    })
    const desktop = draw(look({ show: "desktop" }))
    expect(codes(desktop)).toHaveLength(1)
    expect(desktop).toContain('data-screen="desktop tablet"')

    // The copy for the other screen is hidden, and its gradient with it.
    const both = codes(draw(look({ phone: { size: "2x2" } })))
    expect(both).toHaveLength(2)
    const ids = both.map((svg) => svg.match(/Gradient id="([^"]+)"/)?.[1])
    expect(new Set(ids).size).toBe(2)
  })

  it("draws nothing without somewhere to go", () => {
    expect(codes(draw({ url_id: 7 }))).toEqual([])
    expect(codes(draw({ direct_url: "javascript:alert(1)" }))).toEqual([])
    expect(
      codes(draw({ direct_url: `https://a.test/${"x".repeat(3000)}` }))
    ).toEqual([])
    expect(codes(draw({}, { domain: undefined }))).toEqual([])
  })
})

describe("QR code block", () => {
  const valid = (patch: object) =>
    bioBlockSchema.safeParse({ block_type: "qr", ...patch }).success

  it("accepts the options of the card and refuses the others", () => {
    expect(valid({})).toBe(true)
    expect(valid({ url_id: 3 })).toBe(true)
    expect(valid({ direct_url: "https://example.com/" })).toBe(true)
    expect(valid({ direct_url: "https://example.com/", url_id: 3 })).toBe(false)
    expect(valid({ direct_url: `https://a.test/${"è".repeat(200)}` })).toBe(
      false
    )
    for (const [size, ok] of [
      ["1x1", true],
      ["2x1", true],
      ["2x2", true],
      ["1x2", false],
      ["4x1", false],
      ["2x0", false],
    ] as const) {
      expect([size, valid({ bento_size: size })]).toEqual([size, ok])
      expect([size, valid({ look: { phone: { size } } })]).toEqual([size, ok])
    }
    expect(valid({ look: { show: "desktop" } })).toBe(true)
    expect(valid({ content: "x" })).toBe(false)
    expect(valid({ image_url: "/bio-assets/a.png" })).toBe(false)
  })

  it("takes the looks of QR studio that can be scanned", () => {
    for (const qr_style of ["page", ...QR_LOOK_NAMES])
      expect(valid({ extra: { qr_style, qr_photo: true } })).toBe(true)
    expect(valid({ extra: { qr_style: { color: "#123456" } } })).toBe(true)
    expect(valid({ extra: { qr_style: { color: "#ffe066" } } })).toBe(false)
    expect(valid({ extra: { qr_style: "unknown" } })).toBe(false)
    expect(bioBlockPatchSchema.safeParse({ block_type: "qr" }).success).toBe(
      true
    )
  })

  it("still opens a page with a look from a newer release", () => {
    const stored = bioBlockRecordFields.shape.extra.parse({
      qr_style: "from-the-future",
      qr_photo: true,
    })
    expect(stored).toEqual({ qr_photo: true })
  })
})
