import { describe, expect, it } from "vitest"
import { getBioHref } from "@/components/bio/bio-presentation"
import { blockProblem, newBlock, pageBody } from "@/components/bio/editor/model"
import { exportDocument } from "@/components/bio/editor/templates"
import { initialBaseDepth } from "@/components/bio/editor/use-drill"
import { cardQrAddress } from "@/components/bio/page-qr"
import { personJsonLd } from "./bio-seo"
import { selectVisibleBlocks } from "./bio-visibility"
import { makeAliasUrl } from "./utils"
import { bioSlugSchema, newShortCodeValidator } from "./validations"

describe("bio pages and editor regressions", () => {
  it("restricts bio slugs to single 2-25 char segments and reserves bio-views folder", () => {
    expect(bioSlugSchema.safeParse("cv").success).toBe(true)
    expect(bioSlugSchema.safeParse("events/2027").success).toBe(false)
    expect(bioSlugSchema.safeParse("go.example.com:cv").success).toBe(false)
    expect(bioSlugSchema.safeParse("a".repeat(26)).success).toBe(false)
    expect(newShortCodeValidator.safeParse("bio-views/1").success).toBe(false)
  })

  it("preserves icon_key when exporting saved bio blocks and accepts schemeless embed URLs", () => {
    const savedBlock = {
      ...newBlock({
        block_type: "social",
        title: "GitHub",
        direct_url: "https://github.com/octocat",
        icon_key: "github",
      }),
      id: 42,
    }
    const doc = {
      page: pageBody({ display_name: "Alice" }),
      blocks: [savedBlock],
    }
    const exported = exportDocument(doc, () => null)
    expect(exported.blocks[0]?.fields.icon_key).toBe("github")

    const embedBlock = newBlock({
      block_type: "embed",
      direct_url: "youtu.be/dQw4w9WgXcQ",
    })
    expect(blockProblem(embedBlock)).toBeNull()
  })

  it("keeps extra-domain short links visible on public bio pages and QR cards", () => {
    const block = {
      is_active: true,
      starts_at: null,
      ends_at: null,
      url_id: 7,
      short_code: "go.example.com:promo",
      direct_url: null,
      link_window: null,
    }
    expect(selectVisibleBlocks([block], new Date())).toHaveLength(1)
    expect(getBioHref(block)).toBe("https://go.example.com/promo?src=bio")
    expect(cardQrAddress(block, { domain: "vigab.cc", slug: null })).toBe(
      "https://go.example.com/promo?src=qr"
    )
    expect(makeAliasUrl("vigab.cc", "go.example.com:promo")).toBe(
      "https://go.example.com/promo"
    )
  })

  it("excludes extra-domain short links from profile JSON-LD sameAs", () => {
    const ld = personJsonLd(
      {
        display_name: "Alice",
        bio: "",
        avatar_url: null,
        vcard: null,
        lang: "en",
        slug: null,
      },
      [
        {
          block_type: "social",
          url_id: 7,
          short_code: "go.example.com:gh",
          direct_url: null,
        },
        {
          block_type: "social",
          url_id: null,
          short_code: null,
          direct_url: "https://github.com/octocat",
        },
      ],
      "vigab.cc"
    )
    expect(ld.mainEntity?.sameAs).toEqual(["https://github.com/octocat"])
  })

  it("computes drill base depth relative to restored path length", () => {
    expect(initialBaseDepth(2, 1)).toBe(1)
    expect(initialBaseDepth(1, 0)).toBe(1)
    expect(initialBaseDepth(0, 1)).toBe(0)
    expect(initialBaseDepth(1, 1)).toBe(0)
  })
})
