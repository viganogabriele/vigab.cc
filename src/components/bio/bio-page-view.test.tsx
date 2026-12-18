import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { BioPageView, type BioPageViewProps } from "./bio-page-view"
import styles from "./bio-page-view.module.css"

type Block = BioPageViewProps["blocks"][number]

function block(position: number, patch: Partial<Block>): Block {
  return {
    id: position + 1,
    position,
    block_type: "link",
    bento_size: "1x1",
    is_featured: false,
    title: "",
    subtitle: null,
    content: null,
    icon_key: null,
    url_id: null,
    direct_url: null,
    ...patch,
  }
}

const page: BioPageViewProps["page"] = {
  display_name: "A & B",
  lang: "it",
  bio: "Hello\n<em>My bio</em>",
  badge_text: null,
  layout_mode: "list",
  theme_preset: "warm-editorial",
  avatar_url: null,
  avatar_alt: "",
  accent_color: null,
}

const blocks = [
  block(5, { block_type: "section", title: "Second section" }),
  block(2, { title: "Intro card", url_id: 3, short_code: "welcome" }),
  block(7, { title: "Unsafe destination", direct_url: "javascript:alert(1)" }),
  block(1, {
    block_type: "social",
    title: "Email me",
    direct_url: "mailto:hi@example.com",
    icon_key: "mail",
  }),
  block(3, { block_type: "section", title: "First section" }),
  block(0, {
    block_type: "social",
    title: "My socials",
    url_id: 1,
    short_code: "social",
  }),
  block(4, {
    title: "Featured",
    direct_url: "https://example.com/",
    bento_size: "2x2",
    icon_key: "constructor",
  }),
  block(6, {
    block_type: "text",
    title: "Text card",
    content: "First line\nSecond line",
    is_featured: true,
  }),
  block(8, {
    block_type: "social",
    title: "Unsafe social",
    direct_url: "data:,unsafe",
  }),
]

describe.each(["list", "bento"] as const)("BioPageView %s", (layout_mode) => {
  it("renders the profile, social bar and sections in their configured order", () => {
    const html = renderToStaticMarkup(
      <BioPageView page={{ ...page, layout_mode }} blocks={blocks} />
    )
    expect(html).toContain(`data-layout="${layout_mode}"`)
    expect(html).toContain('data-bio-theme="warm-editorial" lang="it"')
    expect(html).toContain("A &amp; B")
    expect(html).toContain("Hello\n&lt;em&gt;My bio&lt;/em&gt;")

    const [profile, rest] = html.split("</header>")
    expect(profile).toMatch(
      /href="\/social\?src=bio".*My socials.*href="mailto:hi@example.com".*Email me/s
    )
    expect(rest).not.toContain("Email me")
    expect(rest).not.toContain("My socials")
    expect(rest).toContain('href="/welcome?src=bio"')
    expect(rest).toContain('href="https://example.com/"')

    const grids = rest.split(`class="${styles.cards}"`)
    expect(grids).toHaveLength(4)
    expect(grids[1]).toMatch(/Intro card.*<h2>First section<\/h2>/s)
    expect(grids[2]).toMatch(/Featured.*<h2>Second section<\/h2>/s)
    expect(grids[3]).toContain("First line\nSecond line")
    expect(rest).toContain('data-size="2x2" data-rich="true"')
    expect(rest).toContain('data-size="1x1" data-rich="true"')

    expect(html).not.toContain("Unsafe")
    expect(html).not.toContain("javascript:")
    expect(html).not.toContain("data:,unsafe")
    expect(html.match(/<svg\b/g)).toHaveLength(1)
  })
})

it("renders an allowlisted avatar through Next Image", () => {
  const html = renderToStaticMarkup(
    <BioPageView
      page={{
        ...page,
        avatar_url: "/bio-assets/avatar.png",
        avatar_alt: "Profile portrait",
      }}
      blocks={[]}
    />
  )
  expect(html).toContain('alt="Profile portrait"')
  expect(html).toContain("/_next/image?url=%2Fbio-assets%2Favatar.png")
})
