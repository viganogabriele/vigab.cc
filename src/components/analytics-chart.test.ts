import { expect, it } from "vitest"
import { firstDay } from "./analytics-chart"

const at = (day: string) => new Date(`${day}T00:00:00Z`)
const point = (day: string) => ({ bucketStart: at(day), clicks: 1, unique: 1 })

it("does not take the start of a month for the first day of a link", () => {
  const created = new Date("2026-09-30T10:00:00Z")
  const monthly = [point("2026-09-01"), point("2026-10-01")]
  expect(firstDay({ daily: [], monthly }, created)).toEqual(created)
  // Clicks of a link that was merged into this one.
  expect(firstDay({ daily: [point("2026-09-12")], monthly }, created)).toEqual(
    at("2026-09-12")
  )
  expect(
    firstDay({ daily: [], monthly: [point("2026-06-01")] }, created)
  ).toEqual(at("2026-06-01"))
})
