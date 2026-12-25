import { createRequire } from "node:module"
import { expect, it, vi } from "vitest"
import * as esm from "zod"

const cjs: typeof esm = createRequire(import.meta.url)("zod")

// `patches/zod@3.25.76.patch`: remove both with the update to Zod 4.6.6 or later.
it.each([
  ["import", esm],
  ["require", cjs],
])(
  "refuses an array that is too long before reading it (%s)",
  async (_, { z }) => {
    const read = vi.fn(() => false)
    const item = z.unknown().refine(read)
    for (const schema of [z.array(item).max(2), z.array(item).length(2)]) {
      for (const { error } of [
        schema.safeParse([1, 2, 3]),
        await schema.safeParseAsync([1, 2, 3]),
      ])
        expect(error?.issues.map(({ code }) => code)).toEqual(["too_big"])
    }
    expect(read).not.toHaveBeenCalled()

    expect(z.array(z.number()).max(2).parse([1, 2])).toEqual([1, 2])
    expect(z.array(z.number()).length(2).safeParse([1]).success).toBe(false)
    expect(z.array(z.number()).min(2).safeParse([1]).success).toBe(false)
  }
)
