import { expect, it } from "vitest"
import { calendar, streaks } from "./contributions"

it("rejects missing and malformed calendars", () => {
  for (const data of [null, {}, { data: { user: null } }])
    expect(() => calendar(data)).toThrow()
})
it("allows today's contributions to arrive", () => {
  expect(
    streaks(
      [1, 1, 0, 2, 0].map((contributionCount) => ({
        date: "",
        contributionCount,
      }))
    )
  ).toEqual({ total: 4, current: 1, longest: 2 })
})
