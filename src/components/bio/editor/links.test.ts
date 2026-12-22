import { describe, expect, it } from "vitest"
import type { UrlRecord } from "@/lib/schemas"
import { blockStatus, linkWindow } from "./links"
import { type Block, emptyBlock } from "./model"

const now = new Date("2026-06-10T12:00:00Z")
const at = (hours: number) => new Date(+now + hours * 3_600_000)
const block = (patch: Partial<Block> = {}): Block => ({
  ...emptyBlock,
  key: "a",
  url_id: 1,
  short_code: "talk",
  ...patch,
})
const link = (patch: Partial<UrlRecord> = {}) =>
  ({
    id: 1,
    short_code: "talk",
    active_from: null,
    expires_at: null,
    fallback_url: null,
    max_clicks: null,
    limited_clicks: 0,
    ...patch,
  }) as UrlRecord

describe("status of a block", () => {
  it("says nothing when there is nothing to know", () => {
    expect(blockStatus(block(), undefined, now)).toBeNull()
    expect(blockStatus(block(), link(), now)).toBeNull()
  })

  it("puts what the block itself says before its link", () => {
    const offline = link({ expires_at: at(-1) })
    const status = (patch: Partial<Block>) =>
      blockStatus(block(patch), offline, now)
    expect(status({ is_active: false })?.label).toBe("Hidden")
    expect(status({ ends_at: at(-2) })?.state).toBe("expired")
    expect(status({ starts_at: at(48) })).toMatchObject({
      state: "scheduled",
      problem: "/talk ends before this card appears.",
    })
  })

  it("warns about links that do not open", () => {
    const problem = (url: UrlRecord, patch?: Partial<Block>) =>
      blockStatus(block(patch), url, now)?.problem
    expect(problem(link({ expires_at: at(-1) }))).toMatch(/do not see/)
    expect(
      problem(link({ expires_at: at(-1) }), { block_type: "image" })
    ).toMatch(/does not open/)
    expect(
      problem(link({ expires_at: at(-1), fallback_url: "https://a.b" }))
    ).toMatch(/fallback/)
    expect(problem(link({ max_clicks: 2, limited_clicks: 2 }))).toMatch(
      /no clicks left/
    )
  })

  it("shows what ends soon, first the block and then its link", () => {
    const url = link({ expires_at: at(72) })
    expect(blockStatus(block(), url, now)?.label).toBe("Link: 3 days left")
    expect(blockStatus(block({ ends_at: at(48) }), url, now)?.label).toBe(
      "2 days left"
    )
  })
})

it("gives the preview the same rule as the page", () => {
  const until = at(-1)
  const links = new Map([[1, link({ expires_at: until })]])
  expect(linkWindow(block(), links)).toEqual({ from: null, until })
  expect(linkWindow(block({ block_type: "image" }), links)).toBeNull()
  expect(
    linkWindow(
      block(),
      new Map([[1, link({ expires_at: until, fallback_url: "https://a.b" })]])
    )
  ).toBeNull()
  expect(linkWindow(block({ url_id: null }), links)).toBeNull()
})
