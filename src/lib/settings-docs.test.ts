import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const read = (path: string) => readFileSync(path, "utf8")
const names = (text: string, pattern: RegExp) =>
  new Set([...text.matchAll(pattern)].map(([, name]) => name))

// The settings are read from the source: importing `env.ts` would check the
// variables of whoever runs the tests.
const source = read("src/env.ts")
const settings = names(source, /^ {4}([A-Z][A-Z0-9_]+):/gm)
const secrets = names(source, /(?:readSecret|secret)\("([A-Z][A-Z0-9_]+)"\)/g)

const docs = read("docs/configuration.md")
const rows = docs.split("\n").filter((line) => line.startsWith("| `"))
const documented = names(rows.join("\n"), /^\| `([A-Z][A-Z0-9_]+)`/gm)

/** Not settings of the program: other files read them. */
const COMPOSE = ["VERSION", "LISTEN", "COMPOSE_PROFILES"]

describe("the documentation of the settings", () => {
  it("has a row for every setting, and no other", () => {
    expect(settings.size).toBeGreaterThan(30)
    expect([...documented].sort()).toEqual([...settings, ...COMPOSE].sort())
  })

  it("marks the settings that can come from a file", () => {
    for (const name of secrets) {
      expect(docs, name).toContain(`\`${name}\` 📄`)
    }
    const marked = names(docs, /`([A-Z][A-Z0-9_]+)` 📄/g)
    expect([...marked].sort()).toEqual([...secrets].sort())
  })

  it("has an example file with only settings that exist", () => {
    const example = names(read(".env.example"), /^#? ?([A-Z][A-Z0-9_]+)=/gm)
    expect(example.size).toBeGreaterThan(10)
    for (const name of example) expect([...documented]).toContain(name)
  })
})
