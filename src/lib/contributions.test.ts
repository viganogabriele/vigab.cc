import { expect, it } from "vitest"
import { calendar } from "./contributions"
import { streaks } from "./streaks"

it("rejects missing and malformed calendars", () => {
  for (const data of [null, {}, { data: { user: null } }])
    expect(() => calendar(data)).toThrow()
})
it.each([366, 367, 371])("accepts a calendar of %i days", (length) => {
  const days = Array.from({ length }, (_, i) => ({
    date: new Date(Date.UTC(2025, 11, 21 + i)).toISOString().slice(0, 10),
    contributionCount: 1,
  }))
  const weeks = []
  for (let i = 0; i < length; i += 7)
    weeks.push({ contributionDays: days.slice(i, i + 7) })
  const answer = {
    data: {
      user: {
        contributionsCollection: { contributionCalendar: { weeks } },
      },
    },
  }
  expect(calendar(answer)).toHaveLength(length)
  weeks.splice(3, 1)
  expect(() => calendar(answer)).toThrow()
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
