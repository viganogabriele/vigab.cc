import { beforeEach, describe, expect, it, vi } from "vitest"

const { record } = vi.hoisted(() => ({ record: vi.fn() }))
vi.mock("next/server", () => ({ after: (task: () => unknown) => task() }))
vi.mock("@/lib/analytics-service", () => ({
  analyticsService: { recordBioViewSafely: record },
}))

import { POST } from "./route"

const send = (query = "", headers: Record<string, string> = {}, id = "7") =>
  POST(
    new Request(`https://links.example.com/bio-views/${id}${query}`, {
      method: "POST",
      headers: {
        "user-agent": "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0",
        ...headers,
      },
    }),
    { params: Promise.resolve({ id }) }
  )

describe("view beacon of a bio page", () => {
  beforeEach(() => record.mockClear())

  it("counts the view with the version of the page as its source", async () => {
    expect((await send("?via=stage")).status).toBe(204)
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ pageId: 7, source: "stage" })
    )
  })

  it("leaves out who asked not to be counted, other sites and wrong ids", async () => {
    await send("", { cookie: "a=b; vgb_ignore=1" })
    await send("", { "sec-fetch-site": "cross-site" })
    await send("", {}, "x")
    expect(record).not.toHaveBeenCalled()
  })
})
