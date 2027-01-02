import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { bioBlockLookSchema, bioStyleSchema } from "@/lib/validations"
import { BioPageView, type BioPageViewProps } from "./bio-page-view"
import styles from "./bio-page-view.module.css"
import { bentoRows } from "./bio-presentation"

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
    image_url: null,
    image_alt: null,
    color: null,
    look: null,
    event_at: null,
    period: null,
    extra: null,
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
  avatar_cutout_url: null,
  avatar_alt: "",
  vcard: null,
  accent_color: null,
  style: bioStyleSchema.parse({}),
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
      /href="\/social\?src=bio"[\s\S]*My socials[\s\S]*href="mailto:hi@example.com"[\s\S]*Email me/
    )
    expect(rest).not.toContain("Email me")
    expect(rest).not.toContain("My socials")
    expect(rest).toContain('href="/welcome?src=bio"')
    expect(rest).toContain('href="https://example.com/"')

    const grids = rest.split(`class="${styles.cards}"`)
    expect(grids).toHaveLength(4)
    expect(grids[1]).toMatch(/Intro card[\s\S]*<h2>First section<\/h2>/)
    expect(grids[2]).toMatch(/Featured[\s\S]*<h2>Second section<\/h2>/)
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

it("shows the big photo, or the big name when there is none", () => {
  const render = (avatar_url: string | null) =>
    renderToStaticMarkup(
      <BioPageView
        page={{ ...page, theme_preset: "ambient", avatar_url }}
        blocks={[]}
      />
    )
  const photo = render("/bio-assets/avatar.png")
  expect(photo).toContain('data-header="hero"')
  expect(photo).toContain('data-background="photo"')
  expect(photo).toContain(`class="${styles.hero}"`)
  const name = render(null)
  expect(name).toContain('data-header="poster"')
  expect(name).toContain('data-background="mesh"')
  expect(name).not.toContain("<img")
})

it("draws the shape behind a portrait only without its background", () => {
  const render = (style: object, photo: string | null = "/bio-assets/a.png") =>
    renderToStaticMarkup(
      <BioPageView
        page={{
          ...page,
          avatar_url: photo,
          avatar_cutout_url: "/bio-assets/b.png",
          style: bioStyleSchema.parse({ header: "portrait", ...style }),
        }}
        blocks={[]}
      />
    )
  const cutout = render({
    photo: "cutout",
    portrait_back: "arch",
    portrait_color: "#ff0000",
  })
  expect(cutout).toContain(`class="${styles.portrait}"`)
  expect(cutout).toContain('data-portrait="large"')
  expect(cutout).toContain('data-portrait-back="arch"')
  expect(cutout).toContain("--portrait:#ff0000")
  expect(cutout).toContain("&amp;q=90")
  const full = render({ portrait_size: "medium" })
  expect(full).toContain('data-portrait="medium"')
  expect(full).not.toContain("data-portrait-back")
  expect(full).not.toContain("--portrait:")
  expect(render({ portrait_size: "small" })).toContain('data-portrait="small"')
  // The big name carries a page without a photo.
  expect(render({}, null)).toContain('data-header="poster"')
})

it("measures the longest part of a name, up to a hyphen", () => {
  const render = (display_name: string) =>
    renderToStaticMarkup(
      <BioPageView page={{ ...page, display_name }} blocks={[]} />
    )
  expect(render("Ada Smith-Jones")).toContain("--longest-word:6")
  expect(render(" ")).toContain("--longest-word:1")
})

it("identifies repository links and keeps tracked project destinations", () => {
  const html = renderToStaticMarkup(
    <BioPageView
      page={{ ...page, layout_mode: "bento" }}
      blocks={[
        block(0, {
          direct_url: "https://github.com/example/demo",
          title: "Source",
        }),
        block(1, {
          icon_key: "project",
          url_id: 42,
          short_code: "demo",
          title: "Demo",
        }),
      ]}
    />
  )
  expect(html).toContain('data-kind="repository"')
  expect(html).toContain("example/demo")
  expect(html).toContain("Progetto")
  expect(html).toContain('href="/demo?src=bio"')
})

it("recognizes nested GitLab projects and excludes site and project navigation", () => {
  const html = renderToStaticMarkup(
    <BioPageView
      page={page}
      blocks={[
        "github.com/topics/typescript",
        "github.com/orgs/example",
        "gitlab.com/team/sub/project/-/issues",
        "gitlab.com/team/sub/project/?ref=home",
      ].map((path, i) =>
        block(i, {
          title: "Link",
          direct_url: `https://${path}`,
          is_featured: i === 3,
        })
      )}
    />
  )
  expect(html.match(/data-kind="repository"/g)).toHaveLength(1)
  expect(html).toContain(`class="${styles.metaLabel}">team/sub/project</span>`)
  expect(html).toContain('role="img" aria-label="In evidenza"')
})

it("shows an experience with its period, and links it only when asked", () => {
  const job = block(0, {
    block_type: "experience",
    title: "Engineer",
    subtitle: "ACME",
    period: "2024 – now",
    content: "Rockets",
  })
  const plain = renderToStaticMarkup(<BioPageView page={page} blocks={[job]} />)
  for (const text of ["Engineer", "ACME", "2024 – now", "Rockets"])
    expect(plain).toContain(text)
  expect(plain).not.toContain("<a ")
  expect(
    renderToStaticMarkup(
      <BioPageView
        page={page}
        blocks={[{ ...job, direct_url: "https://acme.test" }]}
      />
    )
  ).toContain('href="https://acme.test"')
})

it("renders image and copy cards, colors and icon-only socials", () => {
  const html = renderToStaticMarkup(
    <BioPageView
      page={{ ...page, style: { ...page.style, socials: "icons" } }}
      blocks={[
        block(0, {
          block_type: "image",
          image_url: "/bio-assets/cover.webp",
          image_alt: "Cover",
          direct_url: "https://example.com/",
        }),
        block(1, { block_type: "image", image_url: "https://evil.test/a.png" }),
        block(2, { block_type: "copy", title: "Discord", content: "me#1" }),
        block(3, { block_type: "copy", title: "Empty copy" }),
        block(4, { block_type: "text", title: "Tinted", color: "#ff8800" }),
        block(5, {
          block_type: "social",
          title: "GitHub",
          icon_key: "github",
          direct_url: "https://github.com/example",
        }),
      ]}
    />
  )
  expect(html).toContain('alt="Cover"')
  expect(html).toContain('href="https://example.com/"')
  expect(html).not.toContain("evil.test")
  expect(html).toMatch(
    /<button[^>]*>[\s\S]*Discord[\s\S]*Copia<\/span><\/button>/
  )
  expect(html).not.toContain("Empty copy")
  expect(html).toContain("--card-fill:#ff8800;--card-on-fill:#000000")
  expect(html).toContain('data-icon-only="true"')
  expect(html).toContain(`class="${styles.hidden}">GitHub</span>`)
})

describe("blocks with content of other sites", () => {
  const render = (blocks: Block[], live?: BioPageViewProps["live"]) =>
    renderToStaticMarkup(
      <BioPageView page={{ ...page, lang: "en" }} blocks={blocks} live={live} />
    )

  it("loads nothing from the provider before the click", () => {
    const html = render([
      block(0, {
        block_type: "embed",
        title: "My talk",
        direct_url: "https://youtu.be/dQw4w9WgXcQ",
      }),
    ])
    expect(html).toContain("My talk")
    expect(html).toContain("<button")
    expect(html).not.toContain("youtube-nocookie")
    expect(html).not.toContain("<iframe")
  })

  it("shows the newest entry, and hides a feed that did not answer", () => {
    const feed = block(0, {
      block_type: "feed",
      title: "Blog",
      direct_url: "https://a.it/feed",
    })
    const item = { title: "Post", url: "https://a.it/1", published: null }
    expect(render([feed], { 1: { items: [item] } })).toContain(
      'href="https://a.it/1"'
    )
    expect(render([feed], {})).not.toContain("Blog")
    // The editor has no data and shows the label.
    expect(render([feed])).toContain("Blog")
  })

  it.each([
    ["en", "Jan 2, 2026"],
    ["en_US", "Jan 2, 2026"],
    ["x", "Jan 2, 2026"],
    ["it-", "2 gen 2026"],
  ])("dates the newest entry of a page stored in %s", (lang, date) => {
    const html = renderToStaticMarkup(
      <BioPageView
        page={{ ...page, lang, other_lang: "a&b" }}
        blocks={[block(0, { block_type: "feed", title: "Blog" })]}
        live={{
          1: {
            items: [
              {
                title: "Post",
                url: "https://a.it/1",
                published: "2026-01-02T10:00:00.000Z",
              },
            ],
          },
        }}
      />
    )
    expect(html).toContain(date)
  })

  it("adds stars and language to a repository", () => {
    const repository = { stars: 12_300, language: "Rust" }
    const html = render([block(0, { direct_url: "https://github.com/a/b" })], {
      1: { repository },
    })
    expect(html).toContain("12K, Rust")
  })
})

it("splits the name in two tones and frames the photo of a portfolio", () => {
  const render = (display_name: string, avatar_url: string | null) =>
    renderToStaticMarkup(
      <BioPageView
        page={{ ...page, theme_preset: "gabriele", display_name, avatar_url }}
        blocks={[]}
      />
    )
  const html = render("Ada Lovelace King", "/bio-assets/avatar.png")
  expect(html).toContain('data-header="frame"')
  expect(html).toMatch(/<h1[^>]*>Ada <span>Lovelace King<\/span><\/h1>/)
  expect(html).toContain("avatar.png")
  // One word has nothing to split, and no photo leaves no empty frame.
  const short = render("Ada", null)
  expect(short).toMatch(/<h1[^>]*>Ada<\/h1>/)
  expect(short).not.toContain("<img")
})

it("gives the icons of clear cards a gradient of their own page", () => {
  const html = renderToStaticMarkup(
    <>
      <BioPageView
        page={{ ...page, theme_preset: "polinetwork" }}
        blocks={[]}
      />
      <BioPageView
        page={{ ...page, theme_preset: "polinetwork" }}
        blocks={[]}
      />
    </>
  )
  const ids = [...html.matchAll(/<linearGradient id="([^"]+)"/g)].map(
    (m) => m[1]
  )
  expect(new Set(ids).size).toBe(2)
  for (const id of ids) expect(html).toContain(`--icon-ink:url(#${id})`)
})

it.each([
  ["prism", "cubes", styles.cube],
  ["vinyl", "records", styles.backdropRecord],
  ["helix", "coil", styles.coil],
  ["tide", "waves", styles.waves],
  ["eclipse", "corona", styles.corona],
  ["spectrum", "equalizer", styles.equalizer],
] as const)(
  "keeps the %s scene when motion is disabled",
  (theme_preset, background, scene) => {
    const html = renderToStaticMarkup(
      <BioPageView
        page={{
          ...page,
          theme_preset,
          style: { ...page.style, motion: false },
        }}
        blocks={[]}
      />
    )
    expect(html).toContain(`data-background="${background}"`)
    expect(html).toContain('data-motion="false"')
    expect(html).toContain(`class="${scene}"`)
    if (background === "records") {
      expect(html.split(`class="${scene}"`)).toHaveLength(3)
      expect(html).not.toContain(`class="${styles.record}"`)
    }
  }
)

it("gives one card a style of its own, and the others the one of the page", () => {
  const html = renderToStaticMarkup(
    <BioPageView
      page={{ ...page, style: bioStyleSchema.parse({ cards: "ticket" }) }}
      blocks={[
        block(0, { title: "Same", direct_url: "https://example.com/" }),
        block(1, {
          title: "Own",
          direct_url: "https://example.com/",
          look: bioBlockLookSchema.parse({ cards: "clear", corners: "sharp" }),
        }),
      ]}
    />
  )
  const [, same, own] = html.split(`class="${styles.card}"`)
  expect(same).toContain('data-cards="ticket"')
  expect(same).not.toContain("data-own")
  expect(own).toContain('data-cards="clear" data-own="true"')
  expect(own).toContain('data-corners="sharp"')
  // The ink of clear glass is drawn also when only one card needs it.
  expect(html).toContain(`class="${styles.ink}"`)
})

describe("the picture of a card", () => {
  const render = (
    patch: Partial<Block>,
    layout_mode: "bento" | "list" = "bento"
  ) =>
    renderToStaticMarkup(
      <BioPageView
        page={{ ...page, layout_mode }}
        blocks={[
          block(0, {
            block_type: "embed",
            title: "Talk",
            direct_url: "https://youtu.be/dQw4w9WgXcQ",
            image_url: "/bio-assets/u-cover.webp",
            ...patch,
          }),
        ]}
      />
    )
  const look = (object: "screen" | "cube") =>
    bioBlockLookSchema.parse({ object })

  it("fills a card of the grid and is small in a list", () => {
    expect(render({})).toContain('data-kind="image"')
    expect(render({}, "list")).toContain(`class="${styles.thumbnail}"`)
  })

  it("goes on something in 3D, from our own server", () => {
    const html = render({ look: look("screen") })
    expect(html).toContain('data-shape="screen"')
    expect(html).toContain("u-cover.webp")
    expect(html).toContain(`class="${styles.play}"`)
    expect(html).not.toMatch(/ytimg|youtube-nocookie/)
  })

  it("shows the icon when there is none", () => {
    const html = render({ image_url: null, look: look("cube") })
    expect(html).toContain('data-shape="cube"')
    expect(html).not.toContain("<img")
  })

  it("is left out when it comes from another site", () => {
    expect(render({ image_url: "https://i.ytimg.com/a.jpg" })).not.toContain(
      "ytimg"
    )
  })
})

describe("a card that phones show differently", () => {
  const render = (look: Record<string, unknown>, bento_size = "2x1") =>
    renderToStaticMarkup(
      <BioPageView
        page={page}
        blocks={[
          block(0, {
            title: "Work",
            direct_url: "https://example.com/",
            bento_size: bento_size as Block["bento_size"],
            look: bioBlockLookSchema.parse(look),
          }),
        ]}
      />
    )
  const cards = (html: string) => html.split(`class="${styles.card}"`).slice(1)

  it("is drawn once for each kind of screen", () => {
    const [desktop, phone] = cards(
      render({ phone: { size: "2x0", cards: "neon" } }, "4x1")
    )
    expect(desktop).toContain('data-screen="desktop tablet"')
    expect(desktop).toContain('data-size="4x1"')
    expect(phone).toContain('data-screen="phone"')
    expect(phone).toContain('data-size="2x0"')
    expect(phone).toContain('data-cards="neon"')
  })

  it("is drawn once when phones would show the same", () => {
    const drawn = cards(render({ phone: { size: "2x1" } }))
    expect(drawn).toHaveLength(1)
    expect(drawn[0]).not.toContain("data-screen")
  })

  it("can be different on tablets, or only there", () => {
    const [desktop, tablet] = cards(render({ tablet: { size: "2x2" } }, "4x1"))
    expect(desktop).toContain('data-screen="desktop phone"')
    expect(tablet).toContain('data-screen="tablet"')
    expect(tablet).toContain('data-size="2x2"')

    const screens = (look: Record<string, unknown>) =>
      cards(render(look)).map(
        (html) => html.match(/data-screen="([^"]+)"/)?.[1]
      )
    expect(screens({ tablet: { show: "off" } })).toEqual(["desktop phone"])
    expect(screens({ show: "phone", tablet: { show: "on" } })).toEqual([
      "tablet phone",
    ])
    expect(screens({ show: "desktop" })).toEqual(["desktop tablet"])
    expect(screens({ phone_image: "/bio-assets/u-a.jpg" })).toEqual([
      "desktop tablet",
      "phone",
    ])
  })

  it("can be kept to one kind of screen", () => {
    const drawn = cards(render({ show: "phone", effect: "float" }))
    expect(drawn).toHaveLength(1)
    expect(drawn[0]).toContain('data-screen="phone"')
    expect(drawn[0]).toContain('data-effect="float"')
  })

  it("has no room for a thing in 3D when thin", () => {
    const [desktop, phone] = cards(
      render({ object: "coin", phone: { size: "2x0" } })
    )
    expect(desktop).toContain('data-shape="coin"')
    expect(phone).not.toContain("data-shape")
  })
})

it("shows the language button unless the device alone should decide", () => {
  const render = (language: "switch" | "auto") =>
    renderToStaticMarkup(
      <BioPageView
        page={{
          ...page,
          other_lang: "en",
          style: bioStyleSchema.parse({ language }),
        }}
        blocks={[]}
      />
    )
  expect(render("switch")).toContain('href="?lang=en"')
  expect(render("auto")).not.toContain('href="?lang=en"')
})

describe("rows of the desktop grid", () => {
  const card = (bento_size: Block["bento_size"], look?: object) => ({
    bento_size,
    look: look ? bioBlockLookSchema.parse(look) : null,
  })

  it("counts them as the browser places the cards", () => {
    expect(bentoRows([])).toBe(0)
    expect(bentoRows([card("2x1"), card("1x1"), card("1x1")])).toBe(1)
    // The full card starts a row of its own and leaves a hole behind.
    expect(bentoRows([card("1x1"), card("4x1"), card("1x1")])).toBe(3)
    // Small cards go beside a tall one, also in its second row.
    expect(
      bentoRows([card("2x2"), card("2x1"), card("1x1"), card("1x1")])
    ).toBe(2)
  })

  it("leaves out what only phones show", () => {
    expect(bentoRows([card("4x1"), card("4x1", { show: "phone" })])).toBe(1)
    expect(bentoRows([card("2x1", { phone: { size: "2x2" } })])).toBe(1)
  })

  it("tells the stylesheet, which shares the height among them", () => {
    const html = renderToStaticMarkup(
      <BioPageView
        page={{ ...page, layout_mode: "bento" }}
        blocks={[
          block(0, {
            title: "a",
            bento_size: "4x1",
            direct_url: "https://a.it",
          }),
          block(1, { block_type: "section", title: "More" }),
          block(2, { title: "b", direct_url: "https://b.it" }),
        ]}
      />
    )
    expect(html).toContain('data-tall="true"')
    expect(html).toContain("--rows:2;--headings:1")
  })
})
it("validates alternate pictures", () => {
  expect(
    bioBlockLookSchema.safeParse({
      object: "document",
      phone_image: "/bio-assets/u-test.jpg",
    }).success
  ).toBe(true)
  expect(
    bioBlockLookSchema.safeParse({ object: "stack", third: "javascript:bad" })
      .success
  ).toBe(false)
})

describe("widgets", () => {
  const card = (patch: Partial<Block>, live?: BioPageViewProps["live"]) =>
    renderToStaticMarkup(
      <BioPageView
        page={{ ...page, layout_mode: "bento" }}
        blocks={[block(0, patch)]}
        live={live}
      />
    )
  const object = { object: "cube" } as const

  it("centers the object of a card only when there is one", () => {
    const link = { direct_url: "https://example.com/" }
    const look = (value: object) => bioBlockLookSchema.parse(value)
    expect(
      card({ ...link, look: look({ ...object, centered: true }) })
    ).toContain('data-centered="true"')
    expect(card({ ...link, look: look(object) })).not.toContain("data-centered")
    expect(card({ ...link, look: look({ centered: true }) })).not.toContain(
      "data-centered"
    )
  })

  it("keeps the color of the brand for objects without a picture", () => {
    const link = {
      direct_url: "https://example.com/",
      look: bioBlockLookSchema.parse(object),
    }
    expect(card(link)).not.toContain("data-pictured")
    expect(card({ ...link, image_url: "/bio-assets/a.png" })).toContain(
      'data-pictured="true"'
    )
  })

  it("draws the city like the words of the other cards", () => {
    const html = card({
      block_type: "location",
      bento_size: "2x2",
      title: "Milan",
      subtitle: "45.5,9.2",
      content: "Europe/Rome",
    })
    expect(html).toContain(`<div class="${styles.cardTitle}">Milan</div>`)
    expect(html).toContain("<canvas")
    // The line of the time is there before the browser knows it.
    expect(html).toContain(`<p class="${styles.cardSubtitle}">\u00a0</p>`)
  })

  it.each([
    ["4x1", "flat", "0 0 52.85 6.85"],
    ["2x1", "skyline", "0 -0.78 60 7.78"],
    ["2x2", "flat", "0 0 26.85 14.85"],
    ["1x2", "flat", "0 0 17.85 22.85"],
  ] as const)(
    "draws the whole year of contributions in a %s %s card",
    (bento_size, subtitle, viewBox) => {
      // From a Sunday, as GitHub does.
      const contributions = Array.from({ length: 367 }, (_, i) => ({
        date: new Date(Date.UTC(2025, 11, 21 + i)).toISOString().slice(0, 10),
        contributionCount: i % 5,
      }))
      const html = card(
        { block_type: "contributions", bento_size, title: "octo", subtitle },
        { 1: { contributions } }
      )
      expect(html).toContain(`viewBox="${viewBox}"`)
      expect(html.match(/<g transform/g)).toHaveLength(367)
      expect(html).toContain("<title>2025-12-22: 1</title>")
      expect(html).toContain("nell’ultimo anno")
      // Visitors can switch to the other view, whichever comes first.
      expect(html).toContain(
        `role="switch" aria-checked="${subtitle === "skyline"}"`
      )
    }
  )
})

it("marks the cards as the part the editor can move things in", () => {
  const html = renderToStaticMarkup(<BioPageView page={page} blocks={blocks} />)
  const [, cards = ""] = html.split(
    `class="${styles.sections}" data-part="cards"`
  )
  expect(cards).toContain('data-block-id="3"')
})

it("offers only the chosen ways to share, in their order", () => {
  const names = (style: Partial<typeof page.style>) => {
    const html = renderToStaticMarkup(
      <BioPageView
        page={{
          ...page,
          style: bioStyleSchema.parse({ share: true, ...style }),
        }}
        blocks={[]}
      />
    )
    const list = html.split(`class="${styles.shareApps}"`)[1] ?? ""
    return [...list.matchAll(/ title="([^"]+)"/g)].map((match) => match[1])
  }
  expect(names({})).toEqual(["Telegram", "LinkedIn", "Email"])
  expect(names({ share_apps: ["x", "whatsapp"] })).toEqual(["X", "WhatsApp"])
  expect(names({ share_apps: [] })).toEqual([])
  expect(bioStyleSchema.safeParse({ share_apps: ["x", "x"] }).success).toBe(
    false
  )
})

describe("cards to play with", () => {
  const item = (image_url: string | null, title = "") => ({
    title,
    text: "",
    detail: "",
    image_url,
    url: null,
  })
  const draw = (...cards: Block[]) =>
    renderToStaticMarkup(<BioPageView page={page} blocks={cards} />)
  const picture = "/bio-assets/avatar.png"

  it("fills the ring of a carousel, and reads each picture once", () => {
    const html = draw(
      block(0, {
        block_type: "carousel",
        extra: { items: [item(picture, "One"), item(picture, "Two")] },
      })
    )
    expect(html).toContain("--count:6")
    expect(html.match(/<li aria-hidden="true" style="--place/g)).toHaveLength(4)
  })

  it("compares only when both pictures are there", () => {
    const compare = (...items: ReturnType<typeof item>[]) =>
      draw(block(0, { block_type: "compare", extra: { items } }))
    expect(compare(item(picture))).not.toContain('type="range"')
    const html = compare(item(picture), item(picture))
    expect(html).toContain('type="range"')
    expect(html).toContain("Prima")
  })

  it("keeps the words under the foil readable for a screen reader", () => {
    const html = draw(block(0, { block_type: "scratch", content: "Secret" }))
    expect(html).toContain(">Secret</div>")
    expect(html).toContain('aria-label="Scopri senza grattare"')
  })

  it("reads each phrase of a running text once", () => {
    const html = draw(
      block(0, { block_type: "marquee", content: "First\nSecond" })
    )
    expect(html.match(/<li>First/g)?.length).toBe(2)
    expect(html).toContain('<ul aria-hidden="true">')
  })
})

it('marks direct external social links with rel="me" on the root page only', () => {
  const socialBlocks = [
    block(0, {
      block_type: "social",
      title: "Mastodon",
      direct_url: "https://mastodon.social/@ada",
      icon_key: "mastodon",
    }),
    block(1, {
      block_type: "social",
      title: "Short social",
      url_id: 2,
      short_code: "gh",
      icon_key: "github",
    }),
    block(2, {
      block_type: "social",
      title: "Own site",
      direct_url: "https://vigab.cc/about",
    }),
    block(3, {
      block_type: "social",
      title: "Email",
      direct_url: "mailto:ada@vigab.cc",
      icon_key: "mail",
    }),
  ]

  const rootHtml = renderToStaticMarkup(
    <BioPageView page={page} domain="vigab.cc" blocks={socialBlocks} />
  )
  expect(rootHtml).toContain('href="https://mastodon.social/@ada" rel="me"')
  expect(rootHtml).not.toContain('href="/gh?src=bio" rel="me"')
  expect(rootHtml).not.toContain('href="https://vigab.cc/about" rel="me"')
  expect(rootHtml).not.toContain('href="mailto:ada@vigab.cc" rel="me"')

  const subHtml = renderToStaticMarkup(
    <BioPageView
      page={{ ...page, slug: "projects" }}
      domain="vigab.cc"
      blocks={socialBlocks}
    />
  )
  expect(subHtml).not.toContain('rel="me"')
})

describe("profile actions", () => {
  const vcard = {
    email: "ada@example.com",
    phone: "",
    organization: "",
    title: "",
    linkedin: "",
    github: "",
    note: "",
  }

  it("can show Save contact as an icon next to the social links", () => {
    const html = renderToStaticMarkup(
      <BioPageView
        page={{
          ...page,
          slug: null,
          lang: "en",
          vcard,
          style: bioStyleSchema.parse({ contact_button: "icon" }),
        }}
        blocks={[]}
      />
    )
    expect(html).toMatch(
      /<li><a[^>]+href="\/contact\.vcf" aria-label="Save contact"[^>]+data-icon-only="true"/
    )
    expect(html).not.toContain("Save contact</a>")
  })

  it("shows icons on Save contact and on the All my links button of other pages", () => {
    const itHtml = renderToStaticMarkup(
      <BioPageView
        page={{
          ...page,
          slug: "meet",
          lang: "it",
          vcard,
          style: bioStyleSchema.parse({ home_link: true }),
        }}
        blocks={[]}
      />
    )
    expect(itHtml).toMatch(
      /href="\/contact\.vcf\?page=meet"><svg[^>]+aria-hidden="true"[^>]*>.*<\/svg>Salva contatto<\/a>/
    )
    expect(itHtml).toMatch(
      /href="\/"><svg[^>]+aria-hidden="true"[^>]*>.*<\/svg>Tutti i miei link<\/a>/
    )

    const enHtml = renderToStaticMarkup(
      <BioPageView
        page={{
          ...page,
          slug: "meet",
          lang: "en",
          vcard,
          style: bioStyleSchema.parse({ home_link: true }),
        }}
        blocks={[]}
      />
    )
    expect(enHtml).toMatch(
      /href="\/contact\.vcf\?page=meet"><svg[^>]+aria-hidden="true"[^>]*>.*<\/svg>Save contact<\/a>/
    )
    expect(enHtml).toMatch(
      /href="\/"><svg[^>]+aria-hidden="true"[^>]*>.*<\/svg>All my links<\/a>/
    )
  })

  it("leaves the home link out on the main page and when turned off", () => {
    const mainHtml = renderToStaticMarkup(
      <BioPageView
        page={{
          ...page,
          slug: null,
          style: bioStyleSchema.parse({ home_link: true }),
        }}
        blocks={[]}
      />
    )
    expect(mainHtml).not.toContain('href="/"')

    const offHtml = renderToStaticMarkup(
      <BioPageView
        page={{ ...page, slug: "meet", style: bioStyleSchema.parse({}) }}
        blocks={[]}
      />
    )
    expect(offHtml).not.toContain('href="/"')
  })
})
