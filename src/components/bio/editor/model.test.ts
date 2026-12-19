import { expect, it } from "vitest"
import { bioPagePutSchema } from "@/lib/bio-contract"
import { blockBody, emptyBlock, linkedIds, pageBody, reorder } from "./model"

it("moves blocks without mutating the source and deduplicates URL ids", () => {
  const blocks = [7, 4, 7, null].map((url_id, id) => ({
    ...emptyBlock,
    id,
    url_id,
  }))
  expect(linkedIds(blocks)).toEqual([4, 7])
  expect(reorder(blocks, 0, 2).map((b) => b.id)).toEqual([1, 2, 0, 3])
  expect(reorder(blocks, 0, -1)).toBe(blocks)
  expect(blocks[0].id).toBe(0)
})
it("omits opaque targets and explicitly clears a replaced target", () => {
  const patch = blockBody({ ...emptyBlock, opaque: true })
  expect(patch).not.toHaveProperty("url_id")
  expect(patch).not.toHaveProperty("direct_url")
  expect(
    blockBody({ ...emptyBlock, direct_url: "https://example.org" })
  ).toMatchObject({ url_id: null, direct_url: "https://example.org" })
})
it("sends a complete replacement and requires an avatar description unless decorative", () => {
  const page = { display_name: "Name", id: 2, avatar_url: "/bio-assets/me.png" }
  expect(() => pageBody(page, false)).toThrow(/avatar/)
  expect(bioPagePutSchema.parse(pageBody(page, true)).avatar_alt).toBe("")
})
