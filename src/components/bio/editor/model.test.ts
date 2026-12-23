import { describe, expect, it } from "vitest"
import { bioDocumentPutSchema } from "@/lib/bio-contract"
import {
  applyCover,
  type Block,
  blockBody,
  blockProblem,
  type Doc,
  describeLink,
  documentBody,
  emptyBlock,
  emptyItem,
  hasOwnStyle,
  historyReducer,
  looksLikeLink,
  moveBlock,
  movedWith,
  newBlock,
  normalizeDestination,
  pageBody,
  place,
  reorder,
  resize,
  serviceHref,
  services,
  sizeOn,
  startHistory,
  withLook,
  withPresence,
  withScreen,
} from "./model"

const block = (key: string, patch: Partial<Block> = {}): Block => ({
  ...emptyBlock,
  key,
  ...patch,
})
const doc = (...blocks: Block[]): Doc => ({
  page: pageBody({ display_name: "Name" }),
  blocks,
})

it("ignores a delayed cover after changing the link or picture", () => {
  const original = block("a", { direct_url: "https://a.test" })
  for (const patch of [
    { direct_url: "https://b.test" },
    { image_url: "/manual.webp" },
    { block_type: "social" as const },
    { url_id: 2 },
  ]) {
    const changed = doc({ ...original, ...patch })
    expect(applyCover(changed, original, "/cover.webp")).toBe(changed)
  }
  const edited = { ...original, title: "New" }
  expect(applyCover(doc(edited), original, "/cover.webp").blocks).toEqual([
    { ...edited, image_url: "/cover.webp" },
  ])
})

it("opens a page whose stored language is not one", () => {
  const translation = { lang: "a&b", bio: "Hi", newer: 1 }
  expect(
    pageBody({ display_name: "Name", lang: "en_US", translation, newer: 1 })
  ).toMatchObject({ lang: "en_US", translation: { lang: "a&b", bio: "Hi" } })
})

it("moves blocks without mutating the source", () => {
  const blocks = [7, 4, 7, null].map((url_id, id) =>
    block(String(id), { id, url_id })
  )
  expect(reorder(blocks, 0, 2).map((b) => b.id)).toEqual([1, 2, 0, 3])
  expect(reorder(blocks, 0, -1)).toBe(blocks)
  expect(blocks[0].id).toBe(0)
})

it("moves a block to another one past the icons between them", () => {
  const blocks = [
    block("a"),
    block("icon", { block_type: "social" }),
    block("b"),
    block("c"),
  ]
  const keys = (from: string, to: string) =>
    moveBlock(blocks, from, to)
      .filter((b) => b.block_type !== "social")
      .map((b) => b.key)
  expect(keys("a", "b")).toEqual(["b", "a", "c"])
  expect(keys("c", "a")).toEqual(["c", "a", "b"])
  expect(moveBlock(blocks, "a", "gone")).toBe(blocks)
})

it("tells links from words typed to search", () => {
  for (const text of [
    "example.com",
    "https://localhost:3000",
    "me@example.com",
    "+39 333 1234567",
    "youtube.com/@me",
  ])
    expect(looksLikeLink(text), text).toBe(true)
  for (const text of ["", "insta", "copy text", "v1.2", "https://"])
    expect(looksLikeLink(text), text).toBe(false)
})

it.each([
  ["Instagram", "@name", "https://instagram.com/name"],
  ["Instagram", "instagram.com/name", "https://instagram.com/name"],
  ["YouTube", "https://youtube.com/@name", "https://youtube.com/@name"],
  ["Bluesky", "name.bsky.social", "https://bsky.app/profile/name.bsky.social"],
  ["WhatsApp", "+39 333 123 4567", "https://wa.me/393331234567"],
  ["Phone", "+39 (333) 123-4567", "tel:+393331234567"],
  ["Cal.com", "name/30min", "https://cal.com/name/30min"],
  ["Email", "me@example.com", "mailto:me@example.com"],
  ["Email", "me", null],
  ["GitHub", "  ", null],
])("builds the %s link for %s", (label, typed, href) => {
  const service = services.find((item) => item.label === label)
  expect(service && serviceHref(service, typed)).toBe(href)
})

it("omits opaque targets and explicitly clears a replaced target", () => {
  const patch = blockBody(block("a", { opaque: true }))
  expect(patch).not.toHaveProperty("url_id")
  expect(patch).not.toHaveProperty("direct_url")
  expect(
    blockBody(block("a", { direct_url: "https://example.org" }))
  ).toMatchObject({ url_id: null, direct_url: "https://example.org" })
})

it("preserves an unchanged legacy icon and includes intentional changes", () => {
  const saved = block("a", { id: 1, icon_key: "unknown" })
  expect(blockBody({ ...saved, title: "Edited" }, saved)).not.toHaveProperty(
    "icon_key"
  )
  expect(blockBody({ ...saved, icon_key: null }, saved)).toHaveProperty(
    "icon_key",
    null
  )
})

it("builds a valid document and re-adds blocks the server no longer has", () => {
  const kept = block("a", { id: 1, block_type: "text" })
  const gone = block("b", { id: 2, block_type: "text" })
  const body = documentBody(doc(gone, kept), doc(kept), null)
  expect(bioDocumentPutSchema.parse(body).blocks.map((b) => b.id)).toEqual([
    null,
    1,
  ])
})

it.each([
  ["example.com/a", "https://example.com/a"],
  [" me@example.com ", "mailto:me@example.com"],
  ["+39 333 1234567", "tel:+393331234567"],
  ["http://example.com", "http://example.com"],
  ["  ", null],
])("reads %s as a destination", (raw, href) => {
  expect(normalizeDestination(raw)).toBe(href)
})

it("recognizes pasted links by host only", () => {
  expect(describeLink("https://www.instagram.com/me/")).toEqual({
    title: "Instagram",
    subtitle: "@me",
    icon_key: "instagram",
  })
  expect(describeLink("https://github.com/me/tool").icon_key).toBe("repository")
  expect(describeLink("https://notgithub.com/me/tool")).toMatchObject({
    title: "notgithub.com",
    icon_key: "globe",
  })
  expect(describeLink("mailto:a@b.it?subject=x").subtitle).toBe("a@b.it")
})

it("explains what a block is missing", () => {
  expect(blockProblem(block("a"))).toMatch(/destination/)
  expect(blockProblem(block("a", { opaque: true }))).toBeNull()
  expect(
    blockProblem(block("a", { direct_url: "javascript:alert(1)" }))
  ).toMatch(/web, email/)
  expect(blockProblem(block("a", { block_type: "image" }))).toMatch(/image/)
  expect(
    blockProblem(
      block("a", {
        block_type: "text",
        starts_at: "2026-02-01T00:00:00Z",
        ends_at: "2026-01-01T00:00:00Z",
      })
    )
  ).toMatch(/end/)
})

it("groups typing into one undo step and keeps saved ids across undo", () => {
  const rename = (title: string, at: number) => ({
    type: "change" as const,
    tag: "title",
    at,
    doc: (d: Doc) => ({ ...d, blocks: [{ ...d.blocks[0], title }] }),
  })
  let state = startHistory(doc(block("a")))
  state = historyReducer(state, rename("H", 0))
  state = historyReducer(state, rename("Hi", 300))
  state = historyReducer(state, rename("Hi you", 5000))
  expect(state.past).toHaveLength(2)

  state = historyReducer(state, { type: "saved", ids: new Map([["a", 9]]) })
  state = historyReducer(state, { type: "undo" })
  expect(state.present.blocks[0]).toMatchObject({ id: 9, title: "Hi" })
  state = historyReducer(state, { type: "undo" })
  expect(state.present.blocks[0]).toMatchObject({ id: 9, title: "" })
  state = historyReducer(state, { type: "redo" })
  expect(state.present.blocks[0].title).toBe("Hi")
})

it("forgets the look of a card once nothing in it is different", () => {
  const card = block("a")
  const look = withLook(card, { cards: "pop" })
  expect(look).toMatchObject({
    cards: "pop",
    corners: "auto",
    object: "auto",
  })
  expect(hasOwnStyle({ ...card, look })).toBe(true)
  expect(withLook({ ...card, look }, { cards: "auto" })).toBeNull()
  // Something in 3D is not a style of the card.
  expect(
    hasOwnStyle({ ...card, look: withLook(card, { object: "cube" }) })
  ).toBe(false)
})

it("forgets the look of phones once nothing differs", () => {
  const block = newBlock({})
  const look = withScreen(block, "phone", { size: "2x0" })
  expect(look).toMatchObject({ object: "auto", phone: { size: "2x0" } })
  expect(withScreen({ ...block, look }, "phone", { size: "auto" })).toBeNull()
  expect(withLook(block, { show: "phone" })).toMatchObject({ show: "phone" })
  expect(withLook(block, { show: "all" })).toBeNull()
})

it("puts a card on one kind of screen or takes it away", () => {
  const card = newBlock({})
  const off = { ...card, look: withPresence(card, "tablet", false) }
  expect(off.look).toMatchObject({ show: "all", tablet: { show: "off" } })
  expect(withPresence(off, "tablet", true)).toBeNull()
  const phone = { ...card, look: withPresence(card, "desktop", false) }
  expect(phone.look).toMatchObject({ show: "phone", tablet: null })
  expect(withPresence(phone, "tablet", true)).toMatchObject({
    show: "phone",
    tablet: { show: "on" },
  })
})

describe("moving and resizing on the page", () => {
  const card = (key: string, patch: Partial<Block> = {}): Block => ({
    ...newBlock(patch),
    key,
  })
  const section = (key: string) => card(key, { block_type: "section" })
  const keys = (blocks: Block[]) => blocks.map(({ key }) => key).join("")

  it("puts a card beside the one that was chosen", () => {
    const blocks = [card("a"), card("b"), card("c")]
    expect(keys(place(blocks, ["a"], { side: "after", of: "b" }))).toBe("bac")
    expect(keys(place(blocks, ["c"], { side: "before", of: "a" }))).toBe("cab")
    expect(place(blocks, ["a"], { side: "before", of: "a" })).toBe(blocks)
    expect(place(blocks, ["a"], { side: "before", of: "gone" })).toBe(blocks)
  })

  it("moves a heading with all that is under it, but not the icons", () => {
    const blocks = [
      card("a"),
      section("S"),
      card("b", { is_active: false }),
      card("i", { block_type: "social" }),
      card("c"),
      section("T"),
      card("d"),
    ]
    expect(movedWith(blocks, "a")).toEqual(["a"])
    expect(movedWith(blocks, "S")).toEqual(["S", "b", "c"])
    expect(movedWith(blocks, "T")).toEqual(["T", "d"])
    const spot = { side: "before", of: "S" } as const
    expect(keys(place(blocks, ["T", "d"], spot))).toBe("aTdSbic")
  })

  it("resizes only the screen that is shown, unless it is the large one", () => {
    const a = card("a", { bento_size: "2x1" })
    const phone = resize(a, "phone", "1x1")
    expect(phone.bento_size).toBe("2x1")
    expect(sizeOn(phone, "phone")).toBe("1x1")
    expect(sizeOn(phone, "tablet")).toBe("2x1")
    // The same size as large screens means following them again.
    expect(resize(phone, "phone", "2x1").look).toBeNull()
    expect(sizeOn(resize(phone, "desktop", "4x1"), "tablet")).toBe("4x1")
    expect(sizeOn(resize(phone, "desktop", "4x1"), "phone")).toBe("1x1")
  })
})

it("says what the cards to play with still miss", () => {
  const picture = { ...emptyItem, image_url: "/bio-assets/avatar.png" }
  const compare = (...items: (typeof picture)[]) =>
    blockProblem(block("a", { block_type: "compare", extra: { items } }))
  expect(compare(picture)).toMatch(/two pictures/)
  expect(compare(picture, picture)).toBeNull()
  expect(blockProblem(block("a", { block_type: "carousel" }))).toBe(
    "Add a picture."
  )
  expect(blockProblem(block("a", { block_type: "scratch" }))).toMatch(/foil/)
  expect(
    blockProblem(block("a", { block_type: "marquee", content: "Ciao" }))
  ).toBeNull()
})
