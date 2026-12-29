import { describe, expect, it } from "vitest"
import { parseCsv, toCsv, unescapeFormula } from "./csv"
import { accessChanges, accessDraft } from "./link-access-draft"
import { parseLinksCsv } from "./links-csv"
import { parseWhen } from "./parse-when"
import { entries } from "./widget-data"

describe("parsers and utility regressions", () => {
  it("parses natural time connectors and does not misread month names as weekdays", () => {
    const now = new Date(2026, 4, 10, 9, 0, 0, 0) // Sun May 10, 2026
    const tomorrowAt = parseWhen("tomorrow at 18:00", { now })
    expect(tomorrowAt?.getDate()).toBe(11)
    expect(tomorrowAt?.getHours()).toBe(18)

    const domaniAlle = parseWhen("domani alle 18:30", { now })
    expect(domaniAlle?.getDate()).toBe(11)
    expect(domaniAlle?.getHours()).toBe(18)
    expect(domaniAlle?.getMinutes()).toBe(30)

    const dateOre = parseWhen("26/12 ore 18:00", { now })
    expect(dateOre?.getMonth()).toBe(11)
    expect(dateOre?.getDate()).toBe(26)
    expect(dateOre?.getHours()).toBe(18)

    expect(parseWhen("march 5", { now })).toBeNull()
    expect(parseWhen("month 10", { now })).toBeNull()
    expect(parseWhen("marzo", { now })).toBeNull()
    expect(parseWhen("sunny", { now })).toBeNull()
    expect(parseWhen("tonight at", { now })).toBeNull()

    const sett = parseWhen("10 sett. 2027", { now })
    expect(sett?.getFullYear()).toBe(2027)
    expect(sett?.getMonth()).toBe(8)
    expect(sett?.getDate()).toBe(10)

    const genn = parseWhen("5 genn 2027", { now })
    expect(genn?.getMonth()).toBe(0)
    expect(genn?.getDate()).toBe(5)

    const giov = parseWhen("giov 18:00", { now })
    expect(giov?.getDay()).toBe(4)
    expect(giov?.getHours()).toBe(18)

    const wedn = parseWhen("wedn 9:00", { now })
    expect(wedn?.getDay()).toBe(3)
    expect(wedn?.getHours()).toBe(9)

    const weds = parseWhen("weds 18:00", { now })
    expect(weds?.getDay()).toBe(3)
    expect(weds?.getHours()).toBe(18)

    const trailingNumeric = parseWhen("26/12,", { now })
    expect(trailingNumeric?.getMonth()).toBe(11)
    expect(trailingNumeric?.getDate()).toBe(26)

    const trailingWritten = parseWhen("26 dec 2026,", { now })
    expect(trailingWritten?.getFullYear()).toBe(2026)
    expect(trailingWritten?.getMonth()).toBe(11)
    expect(trailingWritten?.getDate()).toBe(26)

    const trailingWord = parseWhen("tomorrow,", { now })
    expect(trailingWord?.getDate()).toBe(11)

    const trailingTonight = parseWhen("tonight,", { now })
    expect(trailingTonight?.getHours()).toBe(23)
    expect(trailingTonight?.getMinutes()).toBe(59)
  })

  it("handles CSV formula newline escaping, bare CR rows, password whitespace, widget entries and maxClicks trim", () => {
    const csv = toCsv(["a"], [["\n=1+1"]])
    expect(csv).toContain("'\n=1+1")
    expect(unescapeFormula("'\n=1+1")).toBe("\n=1+1")
    expect(parseCsv("a,b\r1,2\r3,4")).toHaveLength(3)

    const imported = parseLinksCsv(
      "url,password\nhttps://example.com,  secret12  "
    )
    expect("input" in imported[0] && imported[0].input.password).toBe(
      "  secret12  "
    )

    const blankPassword = parseLinksCsv(
      "url,password\nhttps://example.com,        \nhttps://example.com/2,   "
    )
    expect("input" in blankPassword[0] && blankPassword[0].input.password).toBe(
      undefined
    )
    expect("input" in blankPassword[1] && blankPassword[1].input.password).toBe(
      undefined
    )

    const blankProtected = parseLinksCsv(
      "url,password,has_password\nhttps://example.com,        ,true"
    )
    expect("error" in blankProtected[0] && blankProtected[0].error).toContain(
      "This link had a password"
    )

    expect(entries("hello\na=b")).toEqual([
      { label: "hello", value: "" },
      { label: "a", value: "b" },
    ])

    expect(accessChanges({ ...accessDraft(), maxClicks: "   " })).toEqual({})
  })
})
