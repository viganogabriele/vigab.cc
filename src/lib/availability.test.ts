import { describe, expect, it } from "vitest"
import {
  always,
  availabilityProblem,
  describeAvailability,
  extend,
  formatDistance,
  PRESETS,
  turnOff,
} from "./availability"
import { parseTime, parseWhen } from "./parse-when"

// Tuesday 22 December 2026, 15:00 on the local clock of whoever runs this.
const now = new Date(2026, 11, 22, 15, 0)
const local = (d: number, h = 0, m = 0, month = 11, year = 2026) =>
  new Date(year, month, d, h, m)

describe("quick choices", () => {
  it("counts from now, or from a start still ahead", () => {
    expect(PRESETS.hour.apply(always, now).until).toEqual(local(22, 16))
    expect(PRESETS.week.apply(always, now).until).toEqual(local(29, 15))
    const later = { from: local(24, 10), until: null }
    expect(PRESETS.hour.apply(later, now).until).toEqual(local(24, 11))
    expect(PRESETS.tonight.apply(later, now).until).toEqual(local(24, 23, 59))
    // A start that has passed no longer matters.
    const past = { from: local(1), until: null }
    expect(PRESETS.hour.apply(past, now).until).toEqual(local(22, 16))
  })

  it("never ends in the past at the last minute of the day", () => {
    expect(PRESETS.tonight.apply(always, local(22, 23, 59)).until).toEqual(
      local(23, 23, 59)
    )
  })

  it("takes the coming weekend, or the one already running", () => {
    const weekend = { from: local(26), until: local(27, 23, 59) }
    for (const day of [local(22, 15), local(26, 9), local(27, 9)])
      expect(PRESETS.weekend.apply(always, day)).toEqual(weekend)
  })
})

describe("changing a saved window", () => {
  it("extends from the end, or from now once it is over", () => {
    const running = { from: null, until: local(24, 12) }
    expect(extend(running, 7, now).until).toEqual(local(31, 12))
    const over = { from: null, until: local(1, 12) }
    expect(extend(over, 1, now).until).toEqual(local(23, 15))
  })

  it("turns off now, also before the start", () => {
    expect(turnOff({ from: local(1), until: null }, now)).toEqual({
      from: local(1),
      until: now,
    })
    const off = turnOff({ from: local(25), until: null }, now)
    expect(off).toEqual({ from: null, until: now })
    expect(describeAvailability(off, now).state).toBe("expired")
  })

  it("refuses an end before the start", () => {
    expect(availabilityProblem({ from: local(25), until: local(24) })).toMatch(
      /after/
    )
    expect(availabilityProblem({ from: local(24), until: null })).toBeNull()
  })
})

describe("the sentence", () => {
  const title = (from: Date | null, until: Date | null) =>
    describeAvailability({ from, until }, now).title
  it("says what visitors get now and until when", () => {
    expect(title(null, null)).toBe("Always online")
    expect(title(null, local(22, 23, 59))).toBe("Online until today, 23:59")
    expect(title(null, local(25, 23, 59))).toBe(
      "Online until Fri 25 Dec, 23:59"
    )
    expect(title(local(23, 9), null)).toBe("Online from tomorrow, 09:00")
    expect(title(null, local(21, 9))).toBe("Offline since yesterday, 09:00")
    expect(title(null, local(3, 10, 0, 0, 2028))).toBe(
      "Online until 3 Jan 2028, 10:00"
    )
  })
  it("uses the words of a card for a card", () => {
    expect(describeAvailability(always, now, "block").title).toBe(
      "Always visible"
    )
  })
  it("rounds the time left like a person would", () => {
    expect(formatDistance(7 * 86_400_000 - 4000)).toBe("7 days")
    expect(formatDistance(3 * 86_400_000 + 9 * 3_600_000)).toBe("3 days")
    expect(formatDistance(30 * 3_600_000)).toBe("30 hours")
    expect(formatDistance(60_000)).toBe("1 minute")
    expect(formatDistance(20_000)).toBe("less than a minute")
  })
})

describe("typed dates", () => {
  const parse = (text: string, options = {}) =>
    parseWhen(text, { now, ...options })
  it.each([
    ["3 days", local(25, 15)],
    ["2 weeks", local(5, 15, 0, 0, 2027)],
    ["1h 30m", local(22, 16, 30)],
    ["+90 min", local(22, 16, 30)],
    ["1.5 hours", local(22, 16, 30)],
    ["2 ore", local(22, 17)],
    ["18:30", local(22, 18, 30)],
    ["9.15", local(23, 9, 15)],
    ["6pm", local(22, 18)],
    ["tomorrow 9:00", local(23, 9)],
    ["tonight", local(22, 23, 59)],
    ["fri 18:00", local(25, 18)],
    ["Tuesday 9:00", local(29, 9)],
    ["26/12", local(26)],
    ["26/12 18:00", local(26, 18)],
    ["3/1", local(3, 0, 0, 0, 2027)],
    ["26 Dec 2026, 23:59", local(26, 23, 59)],
    ["2027-02-01T10:00", local(1, 10, 0, 1, 2027)],
  ])("reads %s", (text, date) => {
    expect(parse(text)).toEqual(date)
  })
  it.each([
    "",
    "3",
    "soon",
    "31/02",
    "25:00",
    "3 days ago",
    "12/13",
    "10 cats",
  ])("refuses %j", (text) => {
    expect(parse(text)).toBeNull()
  })
  it("uses the default time, and counts durations from the start", () => {
    expect(parse("26/12", { defaultTime: "23:59" })).toEqual(local(26, 23, 59))
    expect(parse("2 days", { base: local(24, 8) })).toEqual(local(26, 8))
  })
  it("reads times", () => {
    expect(parseTime("7")).toEqual([7, 0])
    expect(parseTime("12am")).toEqual([0, 0])
    expect(parseTime("24:00")).toBeNull()
  })
})
